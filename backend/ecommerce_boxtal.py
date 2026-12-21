"""Livraison des commandes en ligne avec Boxtal (API v3.1, compte du commerçant).

Le commerçant crée lui-même son compte Boxtal, active le paiement différé et une
application API v3, puis colle sa clé d'accès et sa clé secrète dans Stockman.
Stockman ne supporte rien : les étiquettes sont payées par le commerçant sur son
compte Boxtal. Le client paie à la boutique les frais de livraison fixés par le
commerçant (grilles par mode et par tranche de poids, seuil de franco éventuel),
calculés côté serveur au moment de la commande, jamais d'après un prix envoyé
par le navigateur.

Création d'étiquette (POST /v3.1/shipping-order) : le payload suit le schéma
réel de l'API Boxtal, shippingOfferCode + labelType + shipment {externalId,
fromAddress, toAddress, packages, pickupPointCode}. Une première version
envoyait une structure inventée (offerCode, sender, recipient, parcel) que
Boxtal refusait en validation en sandbox le 18/12/2026, commande
WEB-20261218-EEDF0 : ne pas y revenir. Les réponses réelles sont enveloppées
sous ``content`` (expédition, documents et suivi) et les webhooks sous
``payload`` (``documents``, ``trackings``, ``shippingOrderId``,
``shipmentExternalId``) : cette lecture est obligatoire partout. Si Boxtal
répond en succès sans numéro lisible, ou si la réponse est perdue après
l'envoi, l'étiquette passe en état incertain et toute nouvelle création est
bloquée pour ne pas acheter deux étiquettes. Aucun appel réel n'est fait dans
les tests : l'API est injectable.
"""

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import math
import os
import re
import secrets
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Mapping, Optional, Tuple

logger = logging.getLogger(__name__)

PRODUCTION_URL = "https://api.boxtal.com"
SANDBOX_URL = "https://api.boxtal.build"
API_PREFIX = "/v3.1"
ENVIRONMENTS = ("production", "sandbox")
SIGNUP_URL = "https://www.boxtal.com/"
DEVELOPER_URL = "https://developer.boxtal.com/"
LABEL_TYPES = ("PDF_A4", "PDF_10x15")
MODES = ("relay", "home")
MAX_EVENTS = 50
# Refus passagers de Boxtal : la demande est à reprendre telle quelle.
TRANSIENT_STATUSES = (429, 502, 503)
CANCEL_PENDING, CANCEL_DONE, CANCEL_REFUSED = "pending", "done", "refused"
LABEL_CREATING = "creating_label"
LABEL_UNCERTAIN = "label_uncertain"
# Refus certains : Boxtal a répondu et n'a pas créé d'étiquette, un nouvel
# essai est possible. Toute autre erreur après l'envoi peut cacher une
# étiquette déjà achetée : elle passe en état incertain, jamais en attente.
DEFINITE_CREATE_REFUSAL_STATUSES = (400, 401, 403, 404, 409, 413, 422, 429)
WEBHOOK_EVENTS = ("DOCUMENT_CREATED", "TRACKING_CHANGED")
# Offre de retour à domicile par défaut si le commerçant n'a activé aucune offre domicile.
DEFAULT_RETURN_OFFER = "POFR-ColissimoAccess"

# Catalogue des offres Boxtal pertinentes pour une expédition France vers la France
# (adresse client française uniquement) : relais et domicile, sans les offres
# internationales, outre-mer, import, collecte chez l'expéditeur, palette ni bulk,
# qui demanderaient d'autres flux. La recherche de points relais se fait par
# offre (GET /v3.2/parcel-point-by-shipping-offer, operationType=ARRIVAL) :
# Boxtal renvoie les points qui acceptent l'offre choisie. Ne pas revenir à
# une recherche par réseau avec le préfixe transporteur (MONR, CHRP...) :
# les réseaux Boxtal se nomment MONR_NETWORK, CHRP_SHOP_ONLY_NETWORK,
# POFR_NETWORK, SOGP_NETWORK, COPR_NETWORK, et un réseau inconnu renvoie une
# liste vide sans erreur (constaté en sandbox le 18/12/2026 : « aucun point
# relais trouvé » partout, y compris Paris et Lyon). Le champ network ci-dessous
# ne sert plus qu'à identifier le transporteur de l'offre.
# DEFAULT_PLATFORM_OFFER_CODES : les 7 offres de la v1, activées par défaut dans
# l'admin. Les autres offres ne sont choisissables par le commerçant que si le
# superadmin les active dans l'admin Stockman (politique plateforme ci-dessous).
# speed : classement qualitatif de rapidité déduit du service (express, standard,
# économique), pour trier et présenter les options en vitrine. Ce n'est ni un délai
# chiffré ni un engagement du transporteur.
OFFERS_CATALOG: Tuple[Dict[str, Any], ...] = (
    # Point relais
    {"code": "MONR-CpourToi", "label": "Mondial Relay — point relais", "carrier": "Mondial Relay", "mode": "relay", "network": "MONR", "speed": "standard"},
    {"code": "CHRP-ChronoRelais", "label": "Chronopost — Chrono Relais", "carrier": "Chronopost", "mode": "relay", "network": "CHRP", "speed": "express"},
    {"code": "CHRP-Chrono2ShopDirect", "label": "Chronopost — Chrono 2Shop Direct", "carrier": "Chronopost", "mode": "relay", "network": "CHRP", "speed": "standard"},
    {"code": "CHRP-ChronoShoptoShop", "label": "Chronopost — Shop2Shop", "carrier": "Chronopost", "mode": "relay", "network": "CHRP", "speed": "economy"},
    {"code": "POFR-ColissimoPickupStation", "label": "Colissimo — point de retrait", "carrier": "Colissimo", "mode": "relay", "network": "POFR", "speed": "standard"},
    {"code": "SOGP-RelaisColis", "label": "Relais Colis — point relais", "carrier": "Relais Colis", "mode": "relay", "network": "SOGP", "speed": "standard"},
    {"code": "COPR-CoprRelaisRelaisNat", "label": "Colis Privé — point relais", "carrier": "Colis Privé", "mode": "relay", "network": "COPR", "speed": "standard"},
    {"code": "UPSE-StandardAP", "label": "UPS — Standard Access Point", "carrier": "UPS", "mode": "relay", "network": "UPSE", "speed": "standard"},
    {"code": "UPSE-EconomyAccessPoint", "label": "UPS — Economy Access Point", "carrier": "UPS", "mode": "relay", "network": "UPSE", "speed": "economy"},
    # Domicile
    {"code": "LPFR-LettreSuivieNational", "label": "La Poste — Lettre Suivie", "carrier": "La Poste", "mode": "home", "network": None, "speed": "economy"},
    {"code": "LPFR-LettreSuivieSU", "label": "La Poste — Lettre Suivie service universel", "carrier": "La Poste", "mode": "home", "network": None, "speed": "economy"},
    {"code": "POFR-ColissimoAccess", "label": "Colissimo — à domicile", "carrier": "Colissimo", "mode": "home", "network": None, "speed": "standard"},
    {"code": "POFR-ColissimoExpert", "label": "Colissimo — à domicile avec signature", "carrier": "Colissimo", "mode": "home", "network": None, "speed": "standard"},
    {"code": "CHRP-Chrono13", "label": "Chronopost — Chrono 13", "carrier": "Chronopost", "mode": "home", "network": None, "speed": "express"},
    {"code": "CHRP-Chrono13Samedi", "label": "Chronopost — Chrono 13 Samedi", "carrier": "Chronopost", "mode": "home", "network": None, "speed": "express"},
    {"code": "CHRP-Chrono18", "label": "Chronopost — Chrono 18", "carrier": "Chronopost", "mode": "home", "network": None, "speed": "express"},
    {"code": "CHRP-Chrono18BAL", "label": "Chronopost — Chrono 18 boîte aux lettres", "carrier": "Chronopost", "mode": "home", "network": None, "speed": "express"},
    {"code": "CHRP-Chrono2ShopDirectRetour", "label": "Chronopost — dépôt relais, livraison domicile", "carrier": "Chronopost", "mode": "home", "network": None, "speed": "standard"},
    {"code": "MONR-DomicileFrance", "label": "Mondial Relay — à domicile", "carrier": "Mondial Relay", "mode": "home", "network": None, "speed": "standard"},
    {"code": "COPR-CoprRelaisDomicileNat", "label": "Colis Privé — à domicile", "carrier": "Colis Privé", "mode": "home", "network": None, "speed": "standard"},
    {"code": "COPR-CoprRelaisSignatureNat", "label": "Colis Privé — à domicile avec signature", "carrier": "Colis Privé", "mode": "home", "network": None, "speed": "standard"},
    {"code": "UPSE-Standard", "label": "UPS — Standard", "carrier": "UPS", "mode": "home", "network": None, "speed": "standard"},
    {"code": "UPSE-ExpressSaver", "label": "UPS — Express Saver", "carrier": "UPS", "mode": "home", "network": None, "speed": "express"},
    {"code": "UPSE-Express", "label": "UPS — Express", "carrier": "UPS", "mode": "home", "network": None, "speed": "express"},
    {"code": "UPSE-Expedited", "label": "UPS — Expedited", "carrier": "UPS", "mode": "home", "network": None, "speed": "express"},
    {"code": "UPSE-ExpressPlus", "label": "UPS — Express Plus", "carrier": "UPS", "mode": "home", "network": None, "speed": "express"},
    {"code": "DHLE-DomesticExpress", "label": "DHL — Domestic Express", "carrier": "DHL", "mode": "home", "network": None, "speed": "express"},
    {"code": "FEDX-DomesticExpress", "label": "FedEx — Priority (domestique)", "carrier": "FedEx", "mode": "home", "network": None, "speed": "express"},
    {"code": "TNTE-ExpressNational", "label": "TNT — Express National 13 h", "carrier": "TNT", "mode": "home", "network": None, "speed": "express"},
    {"code": "TNTE-ExpressNational18H", "label": "TNT — Express National 18 h", "carrier": "TNT", "mode": "home", "network": None, "speed": "express"},
    {"code": "TNTE-ExpressNationalPremium12H", "label": "TNT — National Premium 12 h", "carrier": "TNT", "mode": "home", "network": None, "speed": "express"},
    {"code": "TNTE-ExpressNationalPremium10H", "label": "TNT — National Premium 10 h", "carrier": "TNT", "mode": "home", "network": None, "speed": "express"},
)
DEFAULT_PLATFORM_OFFER_CODES = frozenset({
    "MONR-CpourToi", "CHRP-ChronoRelais", "POFR-ColissimoPickupStation",
    "SOGP-RelaisColis", "POFR-ColissimoAccess", "CHRP-Chrono18",
    "MONR-DomicileFrance",
})
OFFERS_BY_CODE = {offer["code"]: offer for offer in OFFERS_CATALOG}

# Tarifs Boxtal de référence affichés au commerçant à côté de chaque offre et de
# ses grilles de frais client, pour qu'il voie si ses frais couvrent le coût
# estimé de l'étiquette. Prix HT France vers France, grille publique Boxtal
# relevée en novembre 2026 (confirmée le 13/12/2026), à réviser début janvier
# 2027 (hausses annoncées). Indicatifs seulement : le prix réel prélevé sur le
# compte Boxtal du commerçant peut différer (options, dimensions, surcharges,
# contrat). Une offre absente de cette table n'a pas de grille publique par
# tranche de poids : l'écran affiche « tarif Boxtal non public », jamais un
# prix inventé. En particulier CHRP-ChronoRelais (express Chrono Relais 13) et
# CHRP-Chrono18 n'ont aucun tarif Boxtal public : ne pas leur attribuer les
# tarifs éco Shop2Shop. SOGP-RelaisColis était « indisponible actuellement »
# sur boxtal.com au 18/12/2026, sans tarif public. COPR-CoprRelaisRelaisNat
# n'est connu que partiellement (bornes 0,25 kg et 1 kg relevées le
# 13/12/2026, tranches intermédiaires inconnues) : seules ces bornes sont
# affichées, sans interpolation, et l'avertissement le signale comme partiel.
# MONR-DomicileFrance vient de la grille officielle Boxtal 2026 (blog du
# 19/12/2025, mise à jour du 05/01/2026) : HT à confirmer, affiché comme HT
# indicatif.
# Sources : boxtal.com/fr/fr/tarifs-expedition,
# boxtal.com/fr/fr/blog/2025/12/offres-transporteurs-ce-qui-change-en-2026,
# ecommerce.fr/livraison-logistique/boxtal-ou-packlink,
# ecommerce.fr/livraison-logistique/colissimo-pro,
# ecommerce.fr/livraison-logistique/mondial-relay-pro,
# lobstter.com/blogs/nos-partenaires-shopify/boxtal-expedition-multi-transporteurs-shopify.
REFERENCE_RATES_META: Dict[str, Any] = {
    "currency": "EUR",
    "tax": "HT",
    "indicative": True,
    "route": "FR-FR",
    "as_of": "2026-11",
    "review_by": "2027-01",
    "official_url": "https://www.boxtal.com/fr/fr/tarifs-expedition",
    "official_grid_pdf_url": "https://resource.boxtal.com/documents/tarifs/tarifs-boxtal.pdf",
    "sources": [
        "https://www.boxtal.com/fr/fr/tarifs-expedition",
        "https://www.boxtal.com/fr/fr/blog/2025/12/offres-transporteurs-ce-qui-change-en-2026",
        "https://ecommerce.fr/livraison-logistique/boxtal-ou-packlink",
        "https://ecommerce.fr/livraison-logistique/colissimo-pro",
        "https://ecommerce.fr/livraison-logistique/mondial-relay-pro",
        "https://lobstter.com/blogs/nos-partenaires-shopify/boxtal-expedition-multi-transporteurs-shopify",
    ],
}
# code d'offre -> (tranches [(poids max kg, prix HT)], tarif partiel ?)
_REFERENCE_RATES: Dict[str, Tuple[Tuple[Tuple[float, float], ...], bool]] = {
    "MONR-CpourToi": (((0.25, 3.04), (0.5, 3.14), (1, 3.51), (2, 4.90)), False),
    "CHRP-Chrono2ShopDirect": (((0.25, 2.99), (0.5, 3.10), (1, 3.66), (2, 4.63)), False),
    "CHRP-ChronoShoptoShop": (((0.25, 2.99), (0.5, 3.10), (1, 3.66), (2, 4.63)), False),
    "POFR-ColissimoPickupStation": (((0.25, 4.82), (0.5, 5.00), (1, 5.11), (2, 6.16), (5, 8.95)), False),
    "COPR-CoprRelaisRelaisNat": (((0.25, 3.70), (1, 4.26)), True),
    "POFR-ColissimoAccess": (((0.25, 6.87), (0.5, 7.73), (1, 8.62), (2, 10.49), (5, 12.54)), False),
    "POFR-ColissimoExpert": (((0.25, 7.92), (0.5, 8.79), (1, 9.67), (2, 11.53), (5, 13.58)), False),
    "MONR-DomicileFrance": ((
        (0.25, 5.10), (0.5, 5.55), (1, 6.33), (1.5, 7.26), (3, 8.54),
        (4, 10.25), (6, 11.11), (8, 13.67), (15, 17.09), (20, 28.21),
    ), False),
}


def reference_rates(code: str) -> Optional[List[Dict[str, float]]]:
    """Tranches publiques du coût Boxtal HT de l'offre, ou None si non public."""
    entry = _REFERENCE_RATES.get(code)
    if entry is None:
        return None
    return [{"max_weight_kg": weight, "price_ht": price} for weight, price in entry[0]]


def reference_rates_partial(code: str) -> bool:
    entry = _REFERENCE_RATES.get(code)
    return bool(entry and entry[1])

SENDER_FIELDS = ("first_name", "last_name", "company", "email", "phone", "street", "number", "postal_code", "city", "country")
ADDRESS_FIELDS = ("first_name", "last_name", "street", "number", "postal_code", "city", "country", "phone", "email")
PARCEL_FIELDS = ("weight_kg", "length_cm", "width_cm", "height_cm", "content_category")
# Aucun colis inventé : sans saisie du commerçant, chaque mesure vaut None.
# Le prix client utilise le poids réel du panier quand les produits sont
# pesés ; le « colis habituel » saisi ne sert que de repli explicite.
DEFAULT_PARCEL = {"weight_kg": None, "length_cm": None, "width_cm": None, "height_cm": None, "content_category": None}

NOT_ELIGIBLE = "La livraison Boxtal est proposée aux commerces de France, avec des prix en euros (EUR)."


def _http_client(**kwargs: Any) -> Any:
    # Dépendance du serveur, chargée seulement pour un véritable appel réseau.
    import httpx

    return httpx.AsyncClient(**kwargs)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def platform_enabled() -> bool:
    """Interrupteur serveur Boxtal ; fermé par défaut."""
    return os.environ.get("BOXTAL_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"}


def eligible(account: Mapping[str, Any]) -> bool:
    """France et devise euro, sans préjuger de la configuration du commerçant."""
    return (
        str(account.get("country_code") or "").upper() == "FR"
        and str(account.get("currency") or "").upper() == "EUR"
    )


# --- Mode pilote sandbox -------------------------------------------------------
# Interrupteur global fermé, la boutique test du superadmin peut quand même
# connecter Boxtal en sandbox uniquement, pour valider point relais, étiquette,
# suivi et webhook sans ouvrir Boxtal aux commerçants ni créer d'étiquette
# réelle. L'éligibilité pilote vient du rôle superadmin de l'acteur au moment de
# la connexion (marque `sandbox_pilot` alors stockée dans les réglages de la
# boutique, pour que vitrine et checkout la reconnaissent sans session), ou
# d'une liste blanche serveur BOXTAL_SANDBOX_PILOT_ACCOUNT_IDS (account_id ou
# owner_user_id, séparés par des virgules), ou de la marque pilote posée depuis
# l'admin sur la fiche du compte boutique (sandbox_pilot_allowed) : la boutique
# test est connectée avec son compte propriétaire, pas avec le compte
# superadmin, l'acteur seul ne suffit donc pas à la reconnaître. Les clés de
# production sont
# refusées tant que l'interrupteur global est fermé, pilote compris.


def sandbox_pilot_whitelisted(account: Mapping[str, Any]) -> bool:
    raw = os.environ.get("BOXTAL_SANDBOX_PILOT_ACCOUNT_IDS", "")
    allowed = {value.strip() for value in raw.split(",") if value.strip()}
    if not allowed:
        return False
    return str(account.get("account_id") or "") in allowed or str(account.get("owner_user_id") or "") in allowed


def sandbox_pilot_allowed(account: Mapping[str, Any]) -> bool:
    """Boutique autorisée pilote sandbox depuis l'admin (fiche du compte)."""
    raw = account.get("ecommerce_boxtal")
    settings = raw if isinstance(raw, Mapping) else {}
    return settings.get("sandbox_pilot_allowed") is True


def sandbox_pilot_marked(account: Mapping[str, Any]) -> bool:
    """Boutique déjà connectée en pilote sandbox (marque posée à la connexion)."""
    raw = account.get("ecommerce_boxtal")
    settings = raw if isinstance(raw, Mapping) else {}
    return settings.get("sandbox_pilot") is True and settings.get("environment") == "sandbox"


def sandbox_pilot(account: Mapping[str, Any], actor_role: Optional[str] = None) -> bool:
    """Ce compte peut utiliser Boxtal en sandbox malgré l'interrupteur fermé."""
    return bool(
        eligible(account)
        and (actor_role == "superadmin" or sandbox_pilot_whitelisted(account)
             or sandbox_pilot_allowed(account) or sandbox_pilot_marked(account))
    )


def available(account: Mapping[str, Any], actor_role: Optional[str] = None) -> bool:
    """Boxtal peut être proposé à ce compte : éligible et plateforme ouverte,
    ou boutique pilote sandbox (sandbox uniquement, voir ci-dessus)."""
    return eligible(account) and (platform_enabled() or sandbox_pilot(account, actor_role))


class BoxtalError(Exception):
    """Refus présentable au commerçant ou au client : statut HTTP, code stable, message en français."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def _detail(data: Any) -> Optional[str]:
    """Messages d'erreur Boxtal, quels que soient l'enveloppe et les noms de champs.

    Boxtal renvoie ses refus de validation sous forme d'erreurs détaillées
    (code, champ, message), par exemple
    [{"code": "RequestValidationException", "field": "shipment.pickupPointCode",
    "message": "..."}]. Sans cette lecture tolérante, le commerçant ne voyait
    que « Boxtal a refusé cette demande » et le journal ne gardait aucune cause.
    Tous les messages trouvés sont joints (trois au maximum), avec leur champ.
    """
    found: List[str] = []

    def collect(value: Any) -> None:
        if len(found) >= 3:
            return
        if isinstance(value, list):
            for item in value:
                collect(item)
            return
        if isinstance(value, str):
            text = value.strip()
            if text and text not in found:
                found.append(text)
            return
        if not isinstance(value, Mapping):
            return
        message = ""
        for key in ("message", "detail", "title", "description"):
            raw = value.get(key)
            if isinstance(raw, str) and raw.strip():
                message = raw.strip()
                break
        if message:
            field = str(
                value.get("field") or value.get("path") or value.get("property") or ""
            ).strip()
            entry = f"{field} : {message}" if field else message
            if entry not in found:
                found.append(entry)
        for key in ("errors", "violations", "errorDetails", "details", "messages", "error", "data", "result", "content", "payload"):
            nested = value.get(key)
            if isinstance(nested, (Mapping, list)):
                collect(nested)
            elif key == "error" and isinstance(nested, str):
                collect(nested)

    collect(data)
    return " ; ".join(found) if found else None


def _error_code(data: Any) -> Optional[str]:
    """Code technique du refus Boxtal, pour le journal serveur uniquement."""
    if isinstance(data, list):
        for item in data:
            found = _error_code(item)
            if found:
                return found
        return None
    if not isinstance(data, Mapping):
        return None
    code = str(data.get("code") or data.get("errorCode") or "").strip()
    if code:
        return code
    for key in ("errors", "violations", "errorDetails", "details", "error", "content", "payload"):
        found = _error_code(data.get(key))
        if found:
            return found
    return None


def _refusal(status: int, detail: Optional[str], code: Optional[str] = None) -> BoxtalError:
    if code == "ShippingOrderNotFoundException" or "ShippingOrderNotFound" in (detail or ""):
        # Boxtal renvoie ce cas en 422, pas en 404 : le normaliser pour que
        # PDF, suivi et annulation le traitent comme une expédition introuvable,
        # jamais comme une annulation confirmée.
        return BoxtalError(404, "boxtal_not_found", detail or "Cette expédition est introuvable chez Boxtal.")
    if status in (401, 403):
        return BoxtalError(401, "boxtal_disconnected", "Boxtal refuse ces clés. Vérifiez la clé d'accès et la clé secrète de votre application API v3, puis reconnectez Boxtal.")
    if status == 404:
        return BoxtalError(404, "boxtal_not_found", detail or "Cette expédition est introuvable chez Boxtal.")
    if status == 429:
        return BoxtalError(429, "boxtal_busy", "Boxtal reçoit trop de demandes. Réessayez dans une minute.")
    if status in (400, 409, 413, 422):
        if detail:
            return BoxtalError(status, "boxtal_refused", f"Boxtal a refusé cette demande : {detail}")
        # Aucun détail lisible dans la réponse : donner au moins le statut et le
        # code technique, jamais le seul message générique.
        precision = f"statut {status}" + (f", code {code}" if code else "")
        return BoxtalError(
            status, "boxtal_refused",
            f"Boxtal a refusé cette demande ({precision}), sans détail lisible. "
            "Vérifiez l'adresse d'expédition, l'adresse du client, le point relais "
            "et le colis, puis réessayez.",
        )
    return BoxtalError(502, "boxtal_error", "Boxtal n'a pas pu traiter la demande. Réessayez dans quelques minutes.")


class BoxtalApi:
    """Appels à l'API v3.1 de Boxtal, en authentification Basic avec les clés du commerçant."""

    def __init__(self, *, client_factory: Callable[..., Any] = _http_client, timeout: float = 20.0):
        self.client_factory = client_factory
        self.timeout = timeout

    @staticmethod
    def base_url(environment: str) -> str:
        return SANDBOX_URL if environment == "sandbox" else PRODUCTION_URL

    async def _call(self, method: str, path: str, *, access_key: str, secret_key: str,
                    environment: str = "production", body: Optional[Dict[str, Any]] = None,
                    params: Optional[Dict[str, Any]] = None) -> Any:
        auth = base64.b64encode(f"{access_key}:{secret_key}".encode("utf-8")).decode("ascii")
        headers = {"Authorization": f"Basic {auth}", "Accept": "application/json"}
        # La plupart des appels sont en v3.1 ; un chemin déjà versionné
        # (recherche de points relais en v3.2) est utilisé tel quel.
        full_path = path if re.match(r"^/v\d+\.\d+/", path) else API_PREFIX + path
        try:
            async with self.client_factory(base_url=self.base_url(environment), timeout=self.timeout) as client:
                response = await client.request(method, full_path, json=body, params=params, headers=headers)
        except Exception as exc:
            logger.warning("Boxtal API unreachable for %s %s: %s", method, path, type(exc).__name__)
            raise BoxtalError(503, "boxtal_unreachable", "Boxtal ne répond pas pour le moment. Réessayez dans quelques minutes.") from exc
        try:
            data = response.json() if response.content else {}
        except ValueError:
            data = {}
        if response.status_code < 300:
            return data
        # Journaliser la cause exacte du refus (statut, code et détail Boxtal,
        # noms des paramètres envoyés), jamais les clés ni le corps complet :
        # sans cela, un refus sandbox est impossible à diagnostiquer.
        logger.warning(
            "Boxtal API refused %s %s (%s): status=%s code=%s detail=%s params=%s",
            method, path, environment, response.status_code,
            _error_code(data), _detail(data),
            sorted((params or {}).keys()),
        )
        logger.warning(
            "Boxtal API refusal body shape: %s",
            sorted(data.keys()) if isinstance(data, Mapping)
            else f"list[{len(data)}]" if isinstance(data, list) else type(data).__name__,
        )
        raise _refusal(response.status_code, _detail(data), _error_code(data))

    async def content_categories(self, access_key: str, secret_key: str, environment: str) -> Any:
        return await self._call("GET", "/content-category", access_key=access_key, secret_key=secret_key, environment=environment)

    async def register_webhook(self, access_key: str, secret_key: str, environment: str,
                               url: str, secret: str, events: List[str]) -> Any:
        # Point d'enregistrement à confirmer en sandbox ; l'appel est best-effort.
        return await self._call("POST", "/webhook", access_key=access_key, secret_key=secret_key,
                                environment=environment, body={"url": url, "secret": secret, "events": events})

    async def create_shipping_order(self, access_key: str, secret_key: str, environment: str, payload: Dict[str, Any]) -> Any:
        return await self._call("POST", "/shipping-order", access_key=access_key, secret_key=secret_key,
                                environment=environment, body=payload)

    async def shipping_order(self, access_key: str, secret_key: str, environment: str, boxtal_order_id: str) -> Any:
        return await self._call("GET", f"/shipping-order/{boxtal_order_id}", access_key=access_key,
                                secret_key=secret_key, environment=environment)

    async def cancel_shipping_order(self, access_key: str, secret_key: str, environment: str, boxtal_order_id: str) -> Any:
        return await self._call("DELETE", f"/shipping-order/{boxtal_order_id}", access_key=access_key,
                                secret_key=secret_key, environment=environment)

    async def shipping_document(self, access_key: str, secret_key: str, environment: str,
                                boxtal_order_id: str, label_type: Optional[str] = None) -> Any:
        params = {"labelType": label_type} if label_type else None
        return await self._call("GET", f"/shipping-order/{boxtal_order_id}/shipping-document",
                                access_key=access_key, secret_key=secret_key, environment=environment, params=params)

    async def tracking(self, access_key: str, secret_key: str, environment: str, boxtal_order_id: str) -> Any:
        return await self._call("GET", f"/shipping-order/{boxtal_order_id}/tracking",
                                access_key=access_key, secret_key=secret_key, environment=environment)

    async def parcel_points(self, access_key: str, secret_key: str, environment: str, params: Dict[str, Any]) -> Any:
        # Recherche par offre en v3.2 : les points renvoyés acceptent l'offre
        # choisie par le client (operationType=ARRIVAL, retrait par le destinataire).
        return await self._call("GET", "/v3.2/parcel-point-by-shipping-offer", access_key=access_key,
                                secret_key=secret_key, environment=environment, params=params)


class SecretBox:
    """Chiffrement des clés Boxtal au repos, avec un sel propre à Boxtal."""

    def __init__(self, secret: str):
        if not secret:
            raise BoxtalError(503, "boxtal_crypto", "Le chiffrement des connexions Boxtal n'est pas configuré sur le serveur.")
        from cryptography.fernet import Fernet

        self._fernet = Fernet(base64.urlsafe_b64encode(hashlib.sha256(b"stockman:boxtal:" + secret.encode("utf-8")).digest()))

    def seal(self, value: str) -> str:
        return self._fernet.encrypt(value.encode("utf-8")).decode("ascii")

    def open(self, token: str) -> str:
        return self._fernet.decrypt(token.encode("ascii")).decode("utf-8")


# --- Lecture tolérante des réponses Boxtal -------------------------------------


def _as_dict(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _dig(data: Any, keys: Tuple[str, ...]) -> Any:
    """Première valeur non vide parmi les noms possibles, en descendant dans les sous-objets usuels.

    Les réponses réelles de Boxtal sont enveloppées sous ``content`` (objet
    pour une expédition, liste pour les documents et le suivi). Les webhooks
    utilisent ``payload``, avec ``documents`` et ``trackings``. Ces enveloppes
    doivent donc être traversées partout, pas seulement pour les points relais.
    """
    if isinstance(data, list):
        for item in data:
            found = _dig(item, keys)
            if found is not None:
                return found
        return None
    if not isinstance(data, Mapping):
        return None
    for key in keys:
        value = data.get(key)
        if value is not None and value != "":
            return value
    for wrapper in (
        "content", "payload", "data", "result", "shippingOrder", "shipment",
        "order", "document", "documents", "trackings", "tracking", "packages",
    ):
        nested = data.get(wrapper)
        if isinstance(nested, (Mapping, list)):
            found = _dig(nested, keys)
            if found is not None:
                return found
    return None


def _text(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _amount(value: Any) -> Optional[float]:
    if isinstance(value, Mapping):
        value = _dig(value, ("amount", "value", "total", "price"))
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return round(number, 2) if math.isfinite(number) else None


def _list_from(data: Any, keys: Tuple[str, ...]) -> List[Any]:
    if isinstance(data, list):
        return data
    if isinstance(data, Mapping):
        for key in keys:
            if isinstance(data.get(key), list):
                return data[key]
        for wrapper in ("content", "payload", "data", "result"):
            nested = data.get(wrapper)
            if isinstance(nested, list):
                return nested
            if isinstance(nested, Mapping):
                found = _list_from(nested, keys)
                if found:
                    return found
    return []


def _response_shape(data: Any) -> str:
    """Forme d'une réponse Boxtal pour le journal, sans aucune valeur.

    Permet de diagnostiquer une réponse de succès illisible sans journaliser
    d'adresse, de clé, d'identifiant client ou de contenu de document.
    """
    if isinstance(data, list):
        return f"list[{len(data)}]"
    if not isinstance(data, Mapping):
        return type(data).__name__
    parts = []
    for key in sorted(str(key) for key in data.keys()):
        value = data.get(key)
        if isinstance(value, Mapping):
            parts.append(f"{key}{{{','.join(sorted(str(item) for item in value.keys()))}}}")
        elif isinstance(value, list):
            parts.append(f"{key}[{len(value)}]")
        else:
            parts.append(key)
    return ",".join(parts)


def _shipping_candidates(data: Any) -> List[Mapping[str, Any]]:
    """Objets susceptibles de porter l'expédition, du plus précis au plus général."""
    candidates: List[Mapping[str, Any]] = []

    def add(value: Any) -> None:
        if isinstance(value, Mapping) and all(value is not item for item in candidates):
            candidates.append(value)

    if isinstance(data, Mapping):
        for key in ("content", "payload", "data", "result", "shippingOrder", "shipment", "order"):
            add(data.get(key))
        add(data)
        for candidate in list(candidates):
            add(candidate.get("shipment"))
    return candidates


def _first_text(data: Any, keys: Tuple[str, ...]) -> Optional[str]:
    for candidate in _shipping_candidates(data):
        for key in keys:
            value = _text(candidate.get(key))
            if value:
                return value
    return _text(_dig(data, keys))


def _label_price(data: Any) -> Optional[float]:
    """Prix réel du transport, jamais la valeur déclarée du colis.

    La forme réelle est ``content.deliveryPriceExclTax.value``. Les anciens
    noms restent acceptés, mais uniquement sur l'objet d'expédition : descendre
    dans ``packages`` confondrait le prix avec ``packages[].value``.
    """
    for candidate in _shipping_candidates(data):
        for key in (
            "deliveryPriceExclTax", "deliveryPrice", "shippingPriceExclTax",
            "shippingPrice", "totalPriceExclTax", "totalPrice", "price",
            "amount", "cost", "total",
        ):
            if key in candidate:
                amount = _amount(candidate.get(key))
                if amount is not None:
                    return amount
    return None


def _tracking_status(data: Any) -> Optional[str]:
    status = _first_text(data, ("status", "state", "shipmentStatus", "trackingStatus"))
    if status:
        return status
    # Suivi réel : content[] -> history[], le dernier événement fait foi.
    histories: List[Any] = []
    for item in _list_from(data, ("trackings", "tracking", "content")):
        if isinstance(item, Mapping):
            history = item.get("history")
            if isinstance(history, list):
                histories.extend(history)
    if isinstance(data, Mapping) and isinstance(data.get("history"), list):
        histories.extend(data["history"])
    for event in reversed(histories):
        if isinstance(event, Mapping):
            status = _text(_dig(event, ("status", "state", "label", "description")))
            if status:
                return status
    return None


def parse_document(data: Any, label_type: Optional[str] = None) -> Optional[str]:
    """URL de l'étiquette dans ``content[]`` ou ``payload.documents[]``.

    Quand plusieurs documents sont renvoyés, l'étiquette et le format demandé
    passent avant les autres documents.
    """
    documents = [
        item for item in _list_from(data, ("documents", "document", "content"))
        if isinstance(item, Mapping)
    ]
    if not documents:
        return _text(_dig(data, ("labelUrl", "label_url", "documentUrl", "document_url", "url", "href")))

    def score(document: Mapping[str, Any]) -> Tuple[int, int, int]:
        kind = str(document.get("type") or document.get("documentType") or "").upper()
        document_format = str(document.get("format") or document.get("labelType") or "").upper()
        url = str(document.get("url") or document.get("href") or "")
        return (
            2 if "LABEL" in kind else 1 if not kind else 0,
            2 if label_type and document_format == label_type.upper() else 1 if "PDF" in document_format or url.lower().endswith(".pdf") else 0,
            1 if url else 0,
        )

    for document in sorted(documents, key=score, reverse=True):
        url = _text(_dig(document, ("labelUrl", "label_url", "documentUrl", "document_url", "url", "href")))
        if url:
            return url
    return None


def _shipping_order_id(data: Any, external_id: Optional[str] = None) -> Optional[str]:
    """Numéro d'expédition Boxtal, jamais la référence externe du commerçant.

    La priorité est par nom de champ sur tous les objets d'expédition : un
    ``reference``/``externalId`` (par exemple WEB-…) présent dans ``content``
    ne doit pas masquer le vrai ``id`` renvoyé à côté. Les sous-objets
    ``shipment``/``packages`` sont exclus : leur identifiant n'est pas celui
    accepté par PDF, suivi et annulation.
    """
    candidates: List[Mapping[str, Any]] = []
    if isinstance(data, Mapping):
        for key in ("content", "payload", "data", "result", "shippingOrder", "order"):
            value = data.get(key)
            if isinstance(value, Mapping):
                candidates.append(value)
        candidates.append(data)
    for key in ("shippingOrderId", "shipping_order_id", "id", "orderId", "shipmentId"):
        for candidate in candidates:
            value = _text(candidate.get(key))
            if value and value != external_id:
                return value
    return None


def parse_shipping_order(data: Any) -> Dict[str, Any]:
    """Identifiant, statut, prix réel, étiquette et suivi d'une réponse Boxtal.

    Formes réelles lues : création et lecture sous ``content`` avec
    ``deliveryPriceExclTax.value`` ; documents sous ``content[]`` ou
    ``payload.documents[]`` ; suivi sous ``content[]`` ou
    ``payload.trackings[]`` avec ``trackingNumber``, ``packageTrackingUrl``
    et ``history`` ; webhooks avec ``shippingOrderId`` et
    ``shipmentExternalId``.
    """
    external_id = _first_text(
        data,
        ("shipmentExternalId", "externalId", "external_id", "externalReference"),
    )
    return {
        "boxtal_order_id": _shipping_order_id(data, external_id),
        "boxtal_status": _tracking_status(data),
        "label_price": _label_price(data),
        "label_url": parse_document(data),
        "tracking_code": _text(_dig(
            data,
            ("trackingCode", "tracking_code", "trackingNumber", "tracking_number", "parcelNumber"),
        )),
        "tracking_url": _text(_dig(
            data,
            ("packageTrackingUrl", "trackingUrl", "tracking_url", "trackingLink"),
        )),
        "external_id": external_id,
    }


def _external_reference(order: Mapping[str, Any]) -> str:
    """Référence transmise à Boxtal : le numéro visible WEB-… du commerçant,
    pour retrouver l'expédition dans Boxtal par ce numéro. Repli identifiant
    interne si le numéro est absent."""
    return str(order.get("order_number") or order.get("order_id") or "")


def _label_creation_blocked(info: Mapping[str, Any]) -> bool:
    """Vrai si une étiquette peut déjà exister chez Boxtal sans numéro connu.

    Couvre l'état incertain, une création restée en cours et l'ancien état
    produit avant ce correctif : statut remis en attente avec le message
    « Boxtal n'a pas renvoyé le numéro... » alors que Boxtal avait répondu
    en succès. Dans tous ces cas, recréer risquerait un double achat.
    """
    if info.get("boxtal_order_id"):
        return False
    if info.get("status") in (LABEL_CREATING, LABEL_UNCERTAIN):
        return True
    error = str(info.get("error") or "")
    return "n'a pas renvoyé le numéro" in error


def _create_error_is_uncertain(exc: BoxtalError) -> bool:
    """Vrai si l'erreur peut survenir après la création chez Boxtal."""
    return exc.status not in DEFINITE_CREATE_REFUSAL_STATUSES


def _status_kind(raw: Optional[str]) -> Optional[str]:
    """Statut Stockman déduit d'un statut Boxtal libre : delivered, cancelled, in_transit ou None."""
    text = (raw or "").strip().lower()
    if not text:
        return None
    if "delivered" in text or text in ("livré", "livree", "livraison effectuée", "remis au destinataire"):
        return "delivered"
    if "cancel" in text or "annul" in text:
        return "cancelled"
    if any(word in text for word in ("available_for_pickup", "available for pickup", "ready_for_pickup", "awaiting_pickup", "disponible en point relais", "pret a retirer", "prêt à retirer")):
        return "available_pickup"
    if any(word in text for word in ("transit", "shipped", "expédi", "expedi", "out_for", "en cours", "picked", "collected", "deposited", "dépos")):
        return "in_transit"
    return None


def verify_signature(secret: str, header: Optional[str], raw: bytes) -> bool:
    """Signature HMAC-SHA256 du corps brut. L'encodage n'étant pas documenté, on accepte
    l'hexadécimal (minuscules ou majuscules), le base64 et le préfixe « sha256= »."""
    if not secret or not header:
        return False
    candidate = header.strip()
    if candidate.lower().startswith("sha256="):
        candidate = candidate[7:].strip()
    digest = hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).digest()
    accepted = {
        digest.hex(),
        digest.hex().upper(),
        base64.b64encode(digest).decode("ascii"),
        base64.urlsafe_b64encode(digest).decode("ascii"),
    }
    return any(hmac.compare_digest(candidate, expected) for expected in accepted)


# --- Validation des réglages ----------------------------------------------------


def _clean_text(value: Any, limit: int = 160) -> str:
    return str(value or "").strip()[:limit]


def _number(value: Any) -> Optional[float]:
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def clean_sender(raw: Any) -> Dict[str, Any]:
    data = _as_dict(raw)
    sender = {field: _clean_text(data.get(field), 200) for field in SENDER_FIELDS}
    sender["country"] = (sender["country"] or "FR").upper()[:2]
    sender["email"] = sender["email"].lower()
    return sender


def sender_complete(sender: Mapping[str, Any]) -> bool:
    required = ("first_name", "last_name", "email", "phone", "street", "number", "postal_code", "city", "country")
    if any(not str(sender.get(field) or "").strip() for field in required):
        return False
    if sender.get("country") != "FR" or not re.fullmatch(r"\d{5}", str(sender.get("postal_code") or "")):
        return False
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", str(sender.get("email") or "")):
        return False
    return len(re.sub(r"\D", "", str(sender.get("phone") or ""))) >= 8


def clean_parcel(raw: Any) -> Dict[str, Any]:
    data = _as_dict(raw)
    parcel: Dict[str, Any] = {}
    for field in ("weight_kg", "length_cm", "width_cm", "height_cm"):
        value = _number(data.get(field))
        parcel[field] = round(value, 3) if value is not None and value > 0 else None
    parcel["content_category"] = _clean_text(data.get("content_category"), 80) or None
    return parcel


def parcel_complete(parcel: Mapping[str, Any]) -> bool:
    weight = _number(parcel.get("weight_kg"))
    if weight is None or not 0 < weight <= 200:
        return False
    for field in ("length_cm", "width_cm", "height_cm"):
        value = _number(parcel.get(field))
        if value is None or not 0 < value <= 300:
            return False
    return bool(str(parcel.get("content_category") or "").strip())


def clean_grids(raw: Any) -> Dict[str, List[Dict[str, float]]]:
    data = _as_dict(raw)
    grids: Dict[str, List[Dict[str, float]]] = {}
    for mode in MODES:
        rows = data.get(mode)
        cleaned: List[Dict[str, float]] = []
        if isinstance(rows, list):
            for row in rows:
                if not isinstance(row, Mapping):
                    raise BoxtalError(422, "boxtal_grid", "Chaque tranche de la grille doit indiquer un poids maximal et un prix.")
                max_weight, price = _number(row.get("max_weight_kg")), _number(row.get("price"))
                if max_weight is None or price is None or max_weight <= 0 or max_weight > 200 or price < 0:
                    raise BoxtalError(422, "boxtal_grid", "Chaque tranche doit avoir un poids maximal positif et un prix positif ou nul.")
                cleaned.append({"max_weight_kg": round(max_weight, 3), "price": round(price, 2)})
        weights = [row["max_weight_kg"] for row in cleaned]
        if weights != sorted(weights) or len(set(weights)) != len(weights):
            raise BoxtalError(422, "boxtal_grid", "Les tranches de poids doivent être triées par poids croissant, sans doublon.")
        grids[mode] = cleaned
    return grids


def grid_fee(grid: List[Dict[str, float]], weight_kg: float) -> Optional[float]:
    """Prix de la première tranche couvrant le poids. Au-delà de la dernière
    tranche, aucun prix n'est deviné : None, l'offre n'est pas proposée."""
    if not grid or weight_kg is None or weight_kg <= 0:
        return None
    for row in grid:
        if weight_kg <= row["max_weight_kg"]:
            return row["price"]
    return None


def effective_weight(parcel: Mapping[str, Any], cart_weight_kg: Any) -> tuple:
    """Poids qui fait foi : panier réel si tous les produits sont pesés,
    sinon colis habituel saisi par le commerçant, sinon (None, None)."""
    cart = _number(cart_weight_kg)
    if cart is not None and 0 < cart <= 200:
        return round(cart, 3), "panier"
    usual = _number(parcel.get("weight_kg"))
    if usual is not None and 0 < usual <= 200:
        return round(usual, 3), "colis_habituel"
    return None, None


def clean_offers(raw: Any) -> List[str]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise BoxtalError(422, "boxtal_offers", "Choisissez les offres de livraison dans la liste proposée.")
    offers: List[str] = []
    for code in raw:
        code = str(code or "").strip()
        if code not in OFFERS_BY_CODE:
            raise BoxtalError(422, "boxtal_offers", f"Offre de livraison inconnue : {code}.")
        if code not in offers:
            offers.append(code)
    return offers


def address_label(delivery: Optional[Mapping[str, Any]]) -> Optional[str]:
    """Adresse en texte, pour les écrans qui n'affichent que customer_address."""
    if not delivery:
        return None
    address = _as_dict(delivery.get("address"))
    name = " ".join(part for part in (address.get("first_name"), address.get("last_name")) if part)
    point = _as_dict(delivery.get("parcel_point"))
    if delivery.get("mode") == "relay" and point:
        place = ", ".join(str(part) for part in (point.get("name"), point.get("street"), point.get("postal_code"), point.get("city")) if part)
        return f"Point relais : {place}" + (f" — {name}" if name else "")
    line = " ".join(str(part) for part in (address.get("number"), address.get("street")) if part)
    town = " ".join(str(part) for part in (address.get("postal_code"), address.get("city")) if part)
    parts = [part for part in (name, line, town) if part]
    return ", ".join(parts) or None


class EcommerceBoxtalService:
    def __init__(
        self,
        db,
        *,
        web_base_url: str,
        api: Optional[BoxtalApi] = None,
        box_factory: Optional[Callable[[], SecretBox]] = None,
        clock: Optional[Callable[[], datetime]] = None,
        on_delivered: Optional[Callable[[Mapping[str, Any]], Any]] = None,
        on_incident: Optional[Callable[[Mapping[str, Any], str], Any]] = None,
        on_tracking: Optional[Callable[[Mapping[str, Any], Mapping[str, Any]], Any]] = None,
    ):
        self.db = db
        self.accounts = db.business_accounts
        self.orders = db.ecommerce_orders
        self.api = api or BoxtalApi()
        self.web_base_url = web_base_url.rstrip("/")
        # Clé propre aux connexions Boxtal ; sans elle, celle du serveur.
        self._box_factory = box_factory or (lambda: SecretBox(os.environ.get("BOXTAL_ENCRYPTION_KEY") or os.environ.get("JWT_SECRET", "")))
        self.clock = clock or _now
        self.on_delivered = on_delivered
        self.on_incident = on_incident
        self.on_tracking = on_tracking

    # --- État et réglages ---------------------------------------------------------

    @staticmethod
    def settings(account: Mapping[str, Any]) -> Dict[str, Any]:
        raw = account.get("ecommerce_boxtal")
        return raw if isinstance(raw, dict) else {}

    @classmethod
    def connection(cls, account: Mapping[str, Any]) -> Dict[str, Any]:
        link = cls.settings(account)
        return link if link.get("access_key") and link.get("secret_key") else {}

    def is_connected(self, account: Mapping[str, Any]) -> bool:
        return bool(self.connection(account))

    def _view_settings(self, account: Mapping[str, Any]) -> Dict[str, Any]:
        """Réglages non secrets, normalisés, tels que le commerçant les voit."""
        raw = self.settings(account)
        try:
            grids = clean_grids(raw.get("grids"))
        except BoxtalError:
            grids = {"relay": [], "home": []}
        try:
            offers = clean_offers(raw.get("offers"))
        except BoxtalError:
            offers = []
        threshold = _number(raw.get("free_shipping_threshold"))
        return {
            "enabled": raw.get("enabled") is True,
            "sender": clean_sender(raw.get("sender")),
            "parcel": clean_parcel(raw.get("parcel")),
            "offers": offers,
            "grids": grids,
            "free_shipping_threshold": round(threshold, 2) if threshold is not None and threshold >= 0 else None,
            "label_type": raw.get("label_type") if raw.get("label_type") in LABEL_TYPES else "PDF_A4",
        }


    # --- Politique plateforme des offres (admin Stockman) -----------------------
    # Réglée par le superadmin dans l'admin, stockée dans app_settings (clé
    # « global », comme les moyens Stripe) sous boxtal.platform_offers. Une offre
    # coupée ici est verrouillée chez tous les commerçants et absente de toutes
    # les vitrines, même si un commerçant l'avait choisie ; son choix est conservé
    # et ressert si l'offre est réactivée. Par défaut, seules les 7 offres v1
    # sont activées : les autres attendent l'activation admin.

    async def _platform_offers_settings(self) -> Dict[str, Any]:
        doc = await self.db.app_settings.find_one({"key": "global"}, {"_id": 0, "boxtal": 1}) or {}
        settings = doc.get("boxtal")
        return dict(settings) if isinstance(settings, Mapping) else {}

    @staticmethod
    def _policy_from_settings(settings: Mapping[str, Any]) -> Dict[str, bool]:
        raw = settings.get("platform_offers")
        raw = raw if isinstance(raw, Mapping) else {}
        return {
            offer["code"]: raw[offer["code"]] if isinstance(raw.get(offer["code"]), bool)
            else offer["code"] in DEFAULT_PLATFORM_OFFER_CODES
            for offer in OFFERS_CATALOG
        }

    @classmethod
    def default_platform_policy(cls) -> Dict[str, bool]:
        return cls._policy_from_settings({})

    async def platform_offers_policy(self) -> Dict[str, bool]:
        """Politique plateforme complète : chaque offre du catalogue, défaut v1."""
        return self._policy_from_settings(await self._platform_offers_settings())

    def _platform_offers_admin_view(self, settings: Mapping[str, Any]) -> Dict[str, Any]:
        policy = self._policy_from_settings(settings)
        updated_at = settings.get("updated_at")
        return {
            "offers": [
                {
                    "code": offer["code"],
                    "label": offer["label"],
                    "carrier": offer["carrier"],
                    "mode": offer["mode"],
                    "enabled": policy[offer["code"]],
                    "default_enabled": offer["code"] in DEFAULT_PLATFORM_OFFER_CODES,
                }
                for offer in OFFERS_CATALOG
            ],
            "platform_offers": policy,
            "updated_at": updated_at.isoformat() if isinstance(updated_at, datetime) else updated_at,
            "updated_by": settings.get("updated_by"),
        }

    async def platform_offers_admin_view(self) -> Dict[str, Any]:
        return self._platform_offers_admin_view(await self._platform_offers_settings())

    async def set_platform_offer(self, code: str, enabled: bool, actor: Any) -> Dict[str, Any]:
        offer_code = str(code or "").strip()
        if offer_code not in OFFERS_BY_CODE:
            raise BoxtalError(422, "boxtal_offer_unknown", "Cette offre Boxtal n'est pas connue de Stockman.")
        settings = await self._platform_offers_settings()
        policy = self._policy_from_settings(settings)
        desired = bool(enabled)
        if policy[offer_code] == desired:
            return self._platform_offers_admin_view(settings)
        if not desired and sum(policy.values()) <= 1:
            raise BoxtalError(
                409, "last_platform_boxtal_offer",
                "Gardez au moins une offre Boxtal activée sur la plateforme, sinon plus "
                "aucune boutique ne pourra proposer la livraison Boxtal.",
            )
        actor_id = str(getattr(actor, "user_id", actor) or "").strip() or None
        await self.db.app_settings.update_one(
            {"key": "global"},
            {"$set": {
                f"boxtal.platform_offers.{offer_code}": desired,
                "boxtal.updated_at": self.clock(),
                "boxtal.updated_by": actor_id,
            }},
            upsert=True,
        )
        return await self.platform_offers_admin_view()

    def effective_offers(self, account: Mapping[str, Any],
                         policy: Optional[Mapping[str, bool]] = None) -> List[str]:
        """Offres choisies par le commerçant et activées par la plateforme.
        Sans politique fournie, les défauts v1 s'appliquent (appels synchrones)."""
        resolved = policy if policy is not None else self.default_platform_policy()
        return [code for code in self._view_settings(account)["offers"] if resolved.get(code) is True]

    def missing(self, account: Mapping[str, Any],
                policy: Optional[Mapping[str, bool]] = None) -> List[str]:
        view = self._view_settings(account)
        missing: List[str] = []
        if not self.is_connected(account):
            missing.append("connection")
        if not sender_complete(view["sender"]):
            missing.append("sender")
        if not parcel_complete(view["parcel"]):
            missing.append("parcel")
        effective = self.effective_offers(account, policy)
        if not effective:
            missing.append("offers")
        modes = {OFFERS_BY_CODE[code]["mode"] for code in effective}
        if any(not view["grids"][mode] for mode in modes):
            missing.append("grids")
        return missing

    def setup_complete(self, account: Mapping[str, Any],
                       policy: Optional[Mapping[str, bool]] = None) -> bool:
        return not self.missing(account, policy)

    def offered(self, account: Mapping[str, Any],
                policy: Optional[Mapping[str, bool]] = None) -> bool:
        """La boutique propose la livraison Boxtal à ses clients. En pilote
        sandbox (interrupteur fermé), seule la boutique marquée pilote et
        connectée en sandbox propose Boxtal, sur sa vitrine de test."""
        return bool(
            available(account)
            and self.is_connected(account)
            and self.settings(account).get("enabled") is True
            and self.setup_complete(account, policy)
        )

    def status(self, account: Mapping[str, Any],
               policy: Optional[Mapping[str, bool]] = None,
               actor_role: Optional[str] = None) -> Dict[str, Any]:
        raw = self.settings(account)
        view = self._view_settings(account)
        resolved = policy if policy is not None else self.default_platform_policy()
        missing = self.missing(account, resolved)
        setup = not missing
        pilot = sandbox_pilot(account, actor_role)
        if not eligible(account):
            reason = "country_currency_not_eligible"
        elif not platform_enabled() and not pilot:
            reason = "platform_disabled"
        elif not self.is_connected(account):
            reason = "not_connected"
        elif not setup:
            reason = "setup_incomplete"
        elif not view["enabled"]:
            reason = "disabled_by_merchant"
        else:
            reason = "active"
        return {
            "available": available(account, actor_role),
            "eligible": eligible(account),
            "platform_enabled": platform_enabled(),
            # Pilote sandbox : connexion possible en sandbox uniquement malgré
            # l'interrupteur global fermé (boutique test du superadmin).
            "sandbox_pilot": bool(pilot and not platform_enabled()),
            "connected": self.is_connected(account),
            "enabled": view["enabled"],
            "environment": raw.get("environment") if raw.get("environment") in ENVIRONMENTS else None,
            "key_hint": raw.get("key_hint") if self.is_connected(account) else None,
            "reason_code": reason,
            "sender": view["sender"],
            "parcel": view["parcel"],
            "offers_catalog": [
                {
                    **offer,
                    "platform_enabled": resolved.get(offer["code"]) is True,
                    # Coût Boxtal HT de référence par tranche de poids, ou
                    # None explicite quand aucun tarif public n'existe.
                    "reference_rates": reference_rates(offer["code"]),
                    "reference_rates_partial": reference_rates_partial(offer["code"]),
                }
                for offer in OFFERS_CATALOG
            ],
            "reference_rates_meta": dict(REFERENCE_RATES_META),
            "offers": view["offers"],
            "effective_offers": self.effective_offers(account, resolved),
            "grids": view["grids"],
            "free_shipping_threshold": view["free_shipping_threshold"],
            "label_type": view["label_type"],
            "signup_url": os.environ.get("BOXTAL_SIGNUP_URL") or SIGNUP_URL,
            "developer_url": os.environ.get("BOXTAL_DEVELOPER_URL") or DEVELOPER_URL,
            "setup_complete": setup,
            "missing": missing,
            "webhook_registered": bool(raw.get("webhook_registered")) if self.is_connected(account) else False,
            "connected_at": raw.get("connected_at") if self.is_connected(account) else None,
        }

    def _credentials(self, account: Mapping[str, Any]) -> Tuple[str, str, str]:
        link = self.connection(account)
        if not link:
            raise BoxtalError(409, "boxtal_not_connected", "Connectez d'abord Boxtal dans Paramètres > Site e-commerce.")
        if not platform_enabled() and not sandbox_pilot_marked(account):
            # Interrupteur global fermé : aucun appel Boxtal, sauf la boutique
            # pilote connectée en sandbox. Des clés de production connectées
            # avant la fermeture ne servent donc plus tant qu'il est fermé.
            raise BoxtalError(503, "boxtal_disabled", "La livraison Boxtal n'est pas encore ouverte sur Stockman.")
        try:
            box = self._box_factory()
            return box.open(link["access_key"]), box.open(link["secret_key"]), link.get("environment") or "production"
        except BoxtalError:
            raise
        except Exception:
            raise BoxtalError(409, "boxtal_not_connected", "La connexion à Boxtal doit être refaite. Reconnectez Boxtal dans Paramètres > Site e-commerce.")

    def _require_available(self, account: Mapping[str, Any], environment: str,
                           actor_role: Optional[str] = None) -> bool:
        """Vrai si la connexion se fait en pilote sandbox. Interrupteur global
        fermé, seul le pilote sandbox passe, et uniquement en sandbox : les
        clés de production sont refusées avant tout appel à Boxtal."""
        if not eligible(account):
            raise BoxtalError(403, "boxtal_country", NOT_ELIGIBLE)
        if platform_enabled():
            return False
        if not sandbox_pilot(account, actor_role):
            raise BoxtalError(503, "boxtal_disabled", "La livraison Boxtal n'est pas encore ouverte sur Stockman.")
        if environment != "sandbox":
            raise BoxtalError(
                403, "boxtal_sandbox_pilot_only",
                "Mode pilote : la connexion Boxtal est possible en test (sandbox) uniquement. "
                "Choisissez « Test (sandbox) » et collez les clés de votre application sandbox.",
            )
        return True

    async def _fresh(self, account: Mapping[str, Any]) -> Dict[str, Any]:
        fresh = await self.accounts.find_one({"account_id": account.get("account_id")}, {"_id": 0})
        return fresh or dict(account)

    async def connect(self, account: Mapping[str, Any], access_key: str, secret_key: str, environment: str,
                      actor_role: Optional[str] = None) -> Dict[str, Any]:
        pilot = self._require_available(account, environment, actor_role)
        access_key, secret_key = (access_key or "").strip(), (secret_key or "").strip()
        if environment not in ENVIRONMENTS:
            raise BoxtalError(422, "boxtal_environment", "Choisissez l'environnement de production ou la sandbox Boxtal.")
        if not access_key or not secret_key:
            raise BoxtalError(422, "boxtal_keys", "Collez la clé d'accès et la clé secrète de votre application API v3 Boxtal.")
        # La connexion est testée avant tout enregistrement : des clés refusées ne sont pas gardées.
        await self.api.content_categories(access_key, secret_key, environment)
        previous = self.settings(account)
        hook_id = previous.get("hook_id") or secrets.token_urlsafe(18)
        webhook_secret = secrets.token_urlsafe(32)
        box = self._box_factory()
        stored = {
            **previous,
            "access_key": box.seal(access_key),
            "secret_key": box.seal(secret_key),
            "key_hint": access_key[-4:],
            "environment": environment,
            "hook_id": hook_id,
            "webhook_secret": box.seal(webhook_secret),
            "webhook_registered": False,
            "connected_at": self.clock(),
            # Marque pilote : posée seulement lors d'une connexion sandbox
            # autorisée interrupteur fermé ; effacée à la déconnexion.
            "sandbox_pilot": pilot,
        }
        await self.accounts.update_one({"account_id": account["account_id"]}, {"$set": {"ecommerce_boxtal": stored}})
        # Enregistrement des webhooks best-effort : un échec ne bloque pas la connexion,
        # le suivi reste possible par « Actualiser » et l'état est affiché au commerçant.
        try:
            await self.api.register_webhook(
                access_key, secret_key, environment,
                f"{self.web_base_url}/api/public/ecommerce/boxtal/events/{hook_id}",
                webhook_secret, list(WEBHOOK_EVENTS),
            )
            await self.accounts.update_one(
                {"account_id": account["account_id"]},
                {"$set": {"ecommerce_boxtal.webhook_registered": True}},
            )
        except Exception as exc:
            logger.info("Boxtal webhook registration failed for %s: %s", account.get("account_id"), type(exc).__name__)
        return self.status(await self._fresh(account), await self.platform_offers_policy(), actor_role)

    async def update_settings(self, account: Mapping[str, Any], data: Mapping[str, Any],
                              actor_role: Optional[str] = None) -> Dict[str, Any]:
        # Préparable même interrupteur fermé ; l'offre aux clients attend l'ouverture.
        if not eligible(account):
            raise BoxtalError(403, "boxtal_country", NOT_ELIGIBLE)
        enabled = data.get("enabled") is True
        sender = clean_sender(data.get("sender"))
        parcel = clean_parcel(data.get("parcel"))
        offers = clean_offers(data.get("offers"))
        grids = clean_grids(data.get("grids"))
        threshold_raw = data.get("free_shipping_threshold")
        threshold = None
        if threshold_raw is not None:
            threshold = _number(threshold_raw)
            if threshold is None or threshold < 0:
                raise BoxtalError(422, "boxtal_threshold", "Le seuil de livraison offerte doit être un montant positif ou nul, ou rester vide.")
            threshold = round(threshold, 2)
        label_type = data.get("label_type") or "PDF_A4"
        if label_type not in LABEL_TYPES:
            raise BoxtalError(422, "boxtal_label_type", "Choisissez le format d'étiquette A4 ou 10 × 15 cm.")
        if parcel.get("weight_kg") is not None and not 0 < parcel["weight_kg"] <= 200:
            raise BoxtalError(422, "boxtal_parcel", "Indiquez le poids habituel du colis, entre 0,01 et 200 kg.")
        for field in ("length_cm", "width_cm", "height_cm"):
            if parcel[field] is not None and not 0 < parcel[field] <= 300:
                raise BoxtalError(422, "boxtal_parcel", "Indiquez les dimensions habituelles du colis, en centimètres.")
        policy = await self.platform_offers_policy()
        previously = set(self._view_settings(account)["offers"])
        newly_locked = [code for code in offers if code not in previously and policy.get(code) is not True]
        if newly_locked:
            labels = ", ".join(OFFERS_BY_CODE[code]["label"] for code in newly_locked)
            raise BoxtalError(
                422, "boxtal_offer_platform_disabled",
                f"Ces offres ne sont pas activées par Stockman et ne peuvent pas être choisies : {labels}.",
            )
        effective = [code for code in offers if policy.get(code) is True]
        if enabled:
            if not self.is_connected(account):
                raise BoxtalError(409, "boxtal_not_connected", "Connectez d'abord Boxtal avant d'activer la livraison Boxtal.")
            if not effective:
                raise BoxtalError(422, "boxtal_offers", "Choisissez au moins une offre de livraison activée par Stockman avant d'activer Boxtal.")
            if not sender_complete(sender):
                raise BoxtalError(422, "boxtal_sender", "Complétez l'adresse d'expédition (nom, e-mail, téléphone, numéro et rue, code postal, ville) avant d'activer Boxtal.")
            if not parcel_complete(parcel):
                raise BoxtalError(422, "boxtal_parcel", "Indiquez le colis habituel et sa catégorie de contenu avant d'activer Boxtal.")
            modes = {OFFERS_BY_CODE[code]["mode"] for code in effective}
            if any(not grids[mode] for mode in modes):
                raise BoxtalError(422, "boxtal_grid", "Renseignez la grille de prix de chaque mode de livraison choisi avant d'activer Boxtal.")
        stored = {
            **self.settings(account),
            "enabled": enabled,
            "sender": sender,
            "parcel": parcel,
            "offers": offers,
            "grids": grids,
            "free_shipping_threshold": threshold,
            "label_type": label_type,
        }
        await self.accounts.update_one({"account_id": account["account_id"]}, {"$set": {"ecommerce_boxtal": stored}})
        return self.status(await self._fresh(account), await self.platform_offers_policy(), actor_role)

    async def disconnect(self, account: Mapping[str, Any],
                         actor_role: Optional[str] = None) -> Dict[str, Any]:
        """Efface les clés et le secret webhook ; les réglages non secrets sont conservés."""
        stored = dict(self.settings(account))
        for field in ("access_key", "secret_key", "key_hint", "environment", "webhook_secret", "connected_at", "sandbox_pilot"):
            stored.pop(field, None)
        stored["webhook_registered"] = False
        stored["enabled"] = False
        await self.accounts.update_one({"account_id": account["account_id"]}, {"$set": {"ecommerce_boxtal": stored}})
        return self.status(await self._fresh(account), await self.platform_offers_policy(), actor_role)

    async def content_categories(self, account: Mapping[str, Any]) -> Dict[str, Any]:
        access_key, secret_key, environment = self._credentials(account)
        data = await self.api.content_categories(access_key, secret_key, environment)
        categories = []
        for item in _list_from(data, ("contentCategories", "categories", "content")):
            if isinstance(item, Mapping):
                code = _text(_dig(item, ("code", "id", "value")))
                label = _text(_dig(item, ("label", "name", "description"))) or code
            else:
                code = label = _text(item)
            if code:
                categories.append({"code": code, "label": label or code})
        return {"categories": categories}

    # --- Vitrine -------------------------------------------------------------------

    def public_options(self, account: Mapping[str, Any],
                       policy: Optional[Mapping[str, bool]] = None,
                       weight_kg: Any = None) -> Dict[str, Any]:
        view = self._view_settings(account)
        if not self.offered(account, policy):
            return {"available": False, "options": [], "free_shipping_threshold": view["free_shipping_threshold"]}
        weight, weight_source = effective_weight(view["parcel"], weight_kg)
        if weight is None:
            return {"available": False, "options": [], "weight_kg": None, "weight_source": None,
                    "free_shipping_threshold": view["free_shipping_threshold"]}
        options = []
        for code in self.effective_offers(account, policy):
            offer = OFFERS_BY_CODE[code]
            fee = grid_fee(view["grids"][offer["mode"]], weight)
            if fee is None:
                continue
            options.append({"offer_code": code, "label": offer["label"], "carrier": offer.get("carrier"), "mode": offer["mode"], "speed": offer.get("speed"), "fee": fee})
        return {"available": bool(options), "options": options, "weight_kg": weight,
                "weight_source": weight_source,
                "free_shipping_threshold": view["free_shipping_threshold"]}

    async def parcel_points(self, account: Mapping[str, Any], offer_code: str, postal_code: str,
                            city: str, street: Optional[str] = None) -> Dict[str, Any]:
        policy = await self.platform_offers_policy()
        if not self.offered(account, policy):
            raise BoxtalError(409, "boxtal_unavailable", "La livraison en point relais n'est pas disponible pour cette boutique.")
        offer = OFFERS_BY_CODE.get((offer_code or "").strip())
        view = self._view_settings(account)
        if not offer or offer["mode"] != "relay" or offer["code"] not in self.effective_offers(account, policy):
            raise BoxtalError(422, "boxtal_offer", "Cette offre en point relais n'est pas proposée par la boutique.")
        postal_code = re.sub(r"\s+", "", postal_code or "")
        if not re.fullmatch(r"\d{5}", postal_code):
            raise BoxtalError(422, "boxtal_postal_code", "Indiquez un code postal français à 5 chiffres pour chercher un point relais.")
        access_key, secret_key, environment = self._credentials(account)
        # Paramètres exacts de GET /v3.2/parcel-point-by-shipping-offer :
        # l'offre choisie, le sens ARRIVAL (retrait par le destinataire), le
        # code postal, la ville et le pays, obligatoire. La rue, quand elle
        # est renseignée avec son numéro, sert à trier les points autour de
        # l'adresse du client.
        params: Dict[str, Any] = {
            "shippingOfferCode": offer["code"],
            "operationType": "ARRIVAL",
            "postalCode": postal_code,
            "countryIsoCode": "FR",
        }
        if city and city.strip():
            params["city"] = _clean_text(city, 120)
        if street and street.strip():
            params["street"] = _clean_text(street, 200)
        data = await self.api.parcel_points(access_key, secret_key, environment, params)
        raw_items = _list_from(data, ("parcelPoints", "points", "content", "results"))
        points = []
        for item in raw_items[:20]:
            if not isinstance(item, Mapping):
                continue
            # Forme réelle de la réponse Boxtal : chaque élément de content
            # porte le point sous parcelPoint, et son adresse sous
            # parcelPoint.location (street contient déjà le numéro). Les
            # anciens noms plats restent acceptés en repli.
            point = _as_dict(item.get("parcelPoint")) or item
            location = _as_dict(point.get("location")) or _as_dict(point.get("address")) or _as_dict(item.get("address"))
            code = _text(_dig(point, ("code", "id", "parcelPointCode", "pickupPointCode")))
            if not code:
                continue
            street_text = _text(_dig(location, ("street", "line1", "address"))) or _text(_dig(point, ("street", "addressLine"))) or ""
            number = _text(_dig(location, ("number", "houseNumber"))) or ""
            if number and not street_text.startswith(number):
                street_text = " ".join(part for part in (number, street_text) if part)
            points.append({
                "code": code,
                "name": _text(_dig(point, ("name", "label"))) or "",
                "street": " ".join(street_text.split()),
                "postal_code": _text(_dig(location, ("postalCode", "zipCode"))) or _text(_dig(point, ("postalCode", "zipCode"))) or postal_code,
                "city": _text(_dig(location, ("city",))) or _text(_dig(point, ("city",))) or _clean_text(city, 120),
            })
        if not points:
            # Liste vide : journaliser de quoi diagnostiquer (offre,
            # environnement, nombre d'éléments bruts reçus), sans l'adresse
            # du client ni les clés du commerçant.
            logger.warning(
                "Boxtal parcel point search returned no usable point: offer=%s environment=%s raw_items=%s",
                offer["code"], environment, len(raw_items),
            )
        return {"points": points}

    # --- Commande --------------------------------------------------------------------

    def checkout_delivery(self, account: Mapping[str, Any], choice: Mapping[str, Any], items_total: float,
                          policy: Optional[Mapping[str, bool]] = None,
                          weight_kg: Any = None) -> Dict[str, Any]:
        """Choix du client validé côté serveur : offre choisie par le commerçant et
        activée par la plateforme, adresse structurée, frais de grille ou franco."""
        if not self.offered(account, policy):
            raise BoxtalError(409, "boxtal_unavailable", "La livraison Boxtal n'est pas disponible pour cette boutique.")
        view = self._view_settings(account)
        offer = OFFERS_BY_CODE.get(str(choice.get("offer_code") or "").strip())
        if not offer or offer["code"] not in self.effective_offers(account, policy):
            raise BoxtalError(422, "boxtal_offer", "Cette offre de livraison n'est pas proposée par la boutique. Rechargez la page, puis choisissez une autre livraison.")
        mode = offer["mode"]
        raw_address = _as_dict(choice.get("address"))
        address = {field: _clean_text(raw_address.get(field), 200) for field in ADDRESS_FIELDS}
        address["country"] = (address["country"] or "FR").upper()[:2]
        address["email"] = address["email"].lower()
        point = None
        if mode == "relay":
            raw_point = _as_dict(choice.get("parcel_point"))
            point = {
                "code": _clean_text(raw_point.get("code"), 80),
                "name": _clean_text(raw_point.get("name"), 200),
                "street": _clean_text(raw_point.get("street"), 200),
                "postal_code": re.sub(r"\s+", "", _clean_text(raw_point.get("postal_code"), 10)),
                "city": _clean_text(raw_point.get("city"), 120),
            }
            if not point["code"]:
                raise BoxtalError(422, "boxtal_parcel_point", "Choisissez un point relais avant d'envoyer la commande.")
            address["postal_code"] = address["postal_code"] or point["postal_code"]
            address["city"] = address["city"] or point["city"]
            if not address["first_name"] or not address["last_name"] or not address["phone"]:
                raise BoxtalError(422, "boxtal_address", "Indiquez votre nom et votre numéro de téléphone pour le retrait en point relais.")
        else:
            required = ("first_name", "last_name", "street", "number", "postal_code", "city", "phone")
            if any(not address[field] for field in required) or address["country"] != "FR" \
                    or not re.fullmatch(r"\d{5}", re.sub(r"\s+", "", address["postal_code"])):
                raise BoxtalError(422, "boxtal_address", "Indiquez une adresse de livraison complète en France : nom, numéro et rue, code postal, ville et téléphone.")
            address["postal_code"] = re.sub(r"\s+", "", address["postal_code"])
        weight, weight_source = effective_weight(view["parcel"], weight_kg)
        if weight is None:
            raise BoxtalError(422, "boxtal_weight",
                              "Le poids de cette commande est inconnu : la boutique doit peser ses "
                              "produits ou indiquer son colis habituel avant de proposer Boxtal.")
        fee = grid_fee(view["grids"][mode], weight)
        if fee is None:
            raise BoxtalError(422, "boxtal_weight",
                              "Cette commande est plus lourde que la grille de livraison de la "
                              "boutique : contactez la boutique pour organiser la livraison.")
        threshold = view["free_shipping_threshold"]
        if threshold is not None and items_total >= threshold:
            fee = 0.0
        return {
            "provider": "boxtal",
            "mode": mode,
            "offer_code": offer["code"],
            "offer_label": offer["label"],
            "fee": round(fee, 2),
            "weight_kg": weight,
            "weight_source": weight_source,
            "address": address,
            "parcel_point": point,
            "status": "pending",
            "events": [],
            "version": 1,
            "boxtal_order_id": None,
            "label_url": None,
            "tracking_code": None,
            "tracking_url": None,
            "error": None,
        }

    # --- Expédition --------------------------------------------------------------------

    async def _save_delivery(self, order: Mapping[str, Any], delivery: Dict[str, Any], *, expect: Any = False) -> Optional[Dict[str, Any]]:
        version = delivery.get("version")
        delivery = {**delivery, "updated_at": self.clock(), "version": (version if isinstance(version, int) else 0) + 1}
        query: Dict[str, Any] = {"order_id": order["order_id"]}
        if expect is not False:
            query["delivery.version"] = expect if expect is not None else {"$exists": False}
        result = await self.orders.update_one(query, {"$set": {"delivery": delivery, "updated_at": self.clock()}})
        saved = delivery if expect is False or result.matched_count else None
        if saved and delivery.get("status") == LABEL_UNCERTAIN and self.on_incident:
            try:
                outcome = self.on_incident(order, str(delivery.get("error") or "Étiquette Boxtal incertaine."))
                if outcome is not None and hasattr(outcome, "__await__"):
                    await outcome
            except Exception:
                pass
        return saved

    @staticmethod
    def _phone_international(phone: Any) -> str:
        """Téléphone au format international attendu par Boxtal (+33...)."""
        text = re.sub(r"[\s.\-()]", "", str(phone or ""))
        if text.startswith("0033"):
            return "+33" + text[4:]
        if re.fullmatch(r"0\d{9}", text):
            return "+33" + text[1:]
        return text

    @classmethod
    def _address_payload(cls, address: Mapping[str, Any], address_type: str) -> Dict[str, Any]:
        """Adresse au schéma Boxtal : type, contact et location séparés."""
        contact: Dict[str, Any] = {
            "firstName": address.get("first_name") or "",
            "lastName": address.get("last_name") or "",
            "email": address.get("email") or "",
            "phone": cls._phone_international(address.get("phone")),
        }
        if address.get("company"):
            contact["company"] = address["company"]
        return {
            "type": address_type,
            "contact": contact,
            "location": {
                "street": address.get("street") or "",
                "number": str(address.get("number") or ""),
                "postalCode": address.get("postal_code") or "",
                "city": address.get("city") or "",
                "countryIsoCode": (address.get("country") or "FR").upper(),
            },
        }

    def _parcel_payload(self, account: Mapping[str, Any], overrides: Optional[Mapping[str, Any]],
                        declared_value: float = 0.0,
                        content_description: Optional[str] = None) -> Dict[str, Any]:
        """Colis au schéma Boxtal : dimensions entières en cm, poids en kg,
        valeur déclarée en euros et catégorie de contenu (id + description)."""
        parcel = self._view_settings(account)["parcel"]
        data = _as_dict(overrides)
        values: Dict[str, float] = {}
        for field in ("weight_kg", "length_cm", "width_cm", "height_cm"):
            value = _number(data.get(field))
            if data.get(field) is not None and (value is None or value <= 0):
                raise BoxtalError(422, "boxtal_parcel", "Indiquez un poids et des dimensions de colis positifs.")
            values[field] = value if value is not None else parcel[field]
            if values[field] is None:
                raise BoxtalError(409, "boxtal_setup",
                                  "Indiquez le poids et les dimensions du colis dans les réglages "
                                  "Boxtal avant de créer l'étiquette : aucun colis n'est deviné.")
        if values["weight_kg"] > 200 or any(values[field] > 300 for field in ("length_cm", "width_cm", "height_cm")):
            raise BoxtalError(422, "boxtal_parcel", "Ce colis dépasse les limites acceptées : 200 kg et 300 cm par côté au maximum.")
        category = str(parcel.get("content_category") or "").strip()
        package: Dict[str, Any] = {
            "type": "PARCEL",
            "value": {"value": round(max(declared_value, 0.0), 2), "currency": "EUR"},
            "weight": values["weight_kg"],
            "length": max(1, round(values["length_cm"])),
            "width": max(1, round(values["width_cm"])),
            "height": max(1, round(values["height_cm"])),
            "_used": values,
        }
        if category:
            package["content"] = {
                "id": category,
                "description": (content_description or category).strip()[:160],
            }
        return package

    @staticmethod
    def _declared_value(order: Mapping[str, Any]) -> float:
        """Valeur déclarée du colis : total des produits, hors frais de livraison."""
        total = _number(order.get("total_amount"))
        if total is not None and total > 0:
            return total
        due = _number(order.get("amount_due"))
        fee = _number(order.get("delivery_fee")) or 0.0
        if due is not None and due - fee > 0:
            return round(due - fee, 2)
        return 0.0

    async def _content_description(self, account: Mapping[str, Any]) -> Optional[str]:
        """Libellé de la catégorie de contenu choisie, relu chez Boxtal.
        Best-effort : en cas d'échec, l'identifiant de catégorie sert de description."""
        category = str(self._view_settings(account)["parcel"].get("content_category") or "").strip()
        if not category:
            return None
        try:
            categories = await self.content_categories(account)
        except Exception:
            return None
        for item in categories.get("categories", []):
            if item.get("code") == category and item.get("label"):
                return str(item["label"])
        return None

    def _shipping_payload(self, *, external_id: str, offer_code: Optional[str], label_type: str,
                          sender: Mapping[str, Any], sender_type: str,
                          recipient: Mapping[str, Any], recipient_type: str,
                          package: Dict[str, Any],
                          pickup_point_code: Optional[str] = None) -> Dict[str, Any]:
        """Payload POST /v3.1/shipping-order au schéma réel de Boxtal."""
        shipment: Dict[str, Any] = {
            "externalId": external_id,
            "fromAddress": self._address_payload(sender, sender_type),
            "toAddress": self._address_payload(recipient, recipient_type),
            "packages": [package],
        }
        if pickup_point_code:
            # Point relais de retrait du destinataire, code du réseau de l'offre.
            shipment["pickupPointCode"] = pickup_point_code
        return {
            "shippingOfferCode": offer_code,
            "labelType": label_type,
            "shipment": shipment,
        }

    def _credentials_for(self, account: Mapping[str, Any], info: Mapping[str, Any]) -> Tuple[str, str, str]:
        """Clés actuelles, mais environnement figé à la création de l'expédition.

        Une expédition sandbox relue sur l'hôte production (ou l'inverse) est
        introuvable chez Boxtal : PDF, suivi et annulation doivent rester sur
        l'environnement où l'étiquette a été créée, même si la connexion de
        la boutique a changé depuis.
        """
        access_key, secret_key, environment = self._credentials(account)
        stored = info.get("boxtal_environment")
        return access_key, secret_key, stored if stored in ENVIRONMENTS else environment

    async def _verify_created(self, access_key: str, secret_key: str, environment: str,
                              boxtal_order_id: str) -> bool:
        """Relit l'expédition créée : un numéro illisible ou d'un autre
        environnement ne doit jamais être annoncé comme une étiquette prête.
        La sandbox peut être lente à propager, d'où trois lectures."""
        for delay in (0.0, 0.5, 1.5):
            if delay:
                await asyncio.sleep(delay)
            try:
                await self.api.shipping_order(access_key, secret_key, environment, boxtal_order_id)
                return True
            except BoxtalError as exc:
                logger.warning(
                    "Boxtal created order unreadable %s (%s): %s",
                    boxtal_order_id, environment, exc.code)
                if exc.code != "boxtal_not_found":
                    return False
        return False

    async def _try_label(self, account: Mapping[str, Any], boxtal_order_id: str,
                         info: Optional[Mapping[str, Any]] = None) -> Optional[str]:
        try:
            access_key, secret_key, environment = self._credentials_for(account, info or {})
            data = await self.api.shipping_document(
                access_key, secret_key, environment, boxtal_order_id,
                self._view_settings(account)["label_type"],
            )
            return parse_document(data, self._view_settings(account)["label_type"])
        except Exception as exc:
            logger.info("Boxtal label not ready for %s: %s", boxtal_order_id, type(exc).__name__)
            return None

    async def _notify_customer_tracking(self, order: Mapping[str, Any], delivery: Mapping[str, Any]) -> Dict[str, Any]:
        """Prévient le client par e-mail dès que le suivi est connu, puis aux
        étapes utiles seulement. La clé est réservée avant l'envoi pour éviter
        les doublons entre création, actualisation et webhook ; si l'envoi
        échoue, elle est retirée pour qu'un prochain événement réessaie."""
        current = dict(delivery)
        if not self.on_tracking or current.get("provider") != "boxtal":
            return current
        status = str(current.get("status") or "")
        if status not in ("label_created", "in_transit", "available_pickup", "delivered", "cancelled"):
            return current
        tracking_code = _text(current.get("tracking_code"))
        tracking_url = _text(current.get("tracking_url"))
        if status != "cancelled" and not tracking_code and not tracking_url:
            return current
        notified = [str(item) for item in (current.get("customer_tracking_notified_keys") or []) if item]
        key = ":".join((str(current.get("boxtal_order_id") or ""), status, tracking_code or ""))
        if key in notified:
            return current
        claimed = await self._save_delivery(
            order,
            {**current, "customer_tracking_notified_keys": (notified + [key])[-20:]},
            expect=current.get("version"),
        )
        if claimed is None:
            return current
        try:
            outcome = self.on_tracking({**order, "delivery": claimed}, claimed)
            if outcome is not None and hasattr(outcome, "__await__"):
                outcome = await outcome
            if outcome is False:
                raise RuntimeError("customer tracking email not sent")
        except Exception as exc:
            logger.warning("Boxtal customer tracking email failed for order %s: %s", order.get("order_id"), type(exc).__name__)
            remaining = [item for item in claimed.get("customer_tracking_notified_keys") or [] if item != key]
            return await self._save_delivery(order, {**claimed, "customer_tracking_notified_keys": remaining}) or claimed
        return claimed

    async def ship(self, account: Mapping[str, Any], order: Mapping[str, Any],
                   overrides: Optional[Mapping[str, Any]] = None) -> Dict[str, Any]:
        """Crée l'étiquette Boxtal sur le compte du commerçant. Idempotent : une étiquette
        déjà créée est renvoyée telle quelle, sans second achat."""
        delivery = dict(order.get("delivery") or {})
        if delivery.get("provider") != "boxtal":
            raise BoxtalError(409, "boxtal_not_chosen", "Le client n'a pas choisi la livraison Boxtal pour cette commande.")
        if delivery.get("boxtal_order_id") and delivery.get("status") != "cancelled":
            return await self._notify_customer_tracking(order, delivery)
        if _label_creation_blocked(delivery) or (
            not delivery.get("boxtal_order_id")
            and delivery.get("status") not in (None, "pending", "cancelled")
        ):
            raise BoxtalError(
                409, "boxtal_label_uncertain",
                "Une étiquette Boxtal peut déjà avoir été créée pour cette commande, "
                "mais son numéro est inconnu. La création est bloquée pour ne pas "
                "acheter deux étiquettes : vérifiez cette expédition dans votre compte Boxtal.",
            )
        if order.get("status") not in ("confirmed", "preparing", "ready"):
            raise BoxtalError(409, "order_not_ready", "Confirmez d'abord la commande, puis créez l'étiquette Boxtal.")
        view = self._view_settings(account)
        if not sender_complete(view["sender"]) or not parcel_complete(view["parcel"]):
            raise BoxtalError(409, "boxtal_setup", "Complétez l'adresse d'expédition et le colis habituel dans les réglages Boxtal avant d'expédier.")
        ship_overrides = dict(overrides or {})
        if ship_overrides.get("weight_kg") is None and _number(delivery.get("weight_kg")):
            ship_overrides["weight_kg"] = delivery["weight_kg"]
        parcel = self._parcel_payload(
            account, ship_overrides,
            declared_value=self._declared_value(order),
            content_description=await self._content_description(account),
        )
        used = parcel.pop("_used")
        # Clés vérifiées avant la réservation : un refus de connexion ne doit
        # pas être confondu avec une réponse Boxtal perdue après création.
        access_key, secret_key, environment = self._credentials(account)
        # Réservation de la création : deux gestes simultanés ne doivent pas acheter deux étiquettes.
        claim = {**delivery, "status": LABEL_CREATING, "error": None}
        if delivery.get("status") == "cancelled":
            # Recréation après annulation : l'ancien numéro ne doit pas être
            # confondu avec la nouvelle étiquette si la réponse est perdue.
            claim.update({
                "boxtal_order_id": None, "boxtal_status": None,
                "boxtal_environment": None, "boxtal_external_id": None,
                "label_url": None, "label_price": None,
                "tracking_code": None, "tracking_url": None,
                "cancel_state": None, "cancel_error": None,
            })
        claimed = await self._save_delivery(order, claim, expect=delivery.get("version"))
        if claimed is None:
            fresh = await self.orders.find_one({"order_id": order["order_id"]}, {"_id": 0}) or {}
            fresh_delivery = dict(fresh.get("delivery") or {})
            if fresh_delivery.get("boxtal_order_id"):
                return await self._notify_customer_tracking(fresh, fresh_delivery)
            raise BoxtalError(409, "boxtal_ship_in_progress", "La création de l'étiquette est déjà en cours. Actualisez la commande dans quelques instants.")
        point = _as_dict(delivery.get("parcel_point"))
        payload = self._shipping_payload(
            external_id=_external_reference(order),
            offer_code=delivery.get("offer_code"),
            label_type=view["label_type"],
            sender=view["sender"], sender_type="BUSINESS",
            recipient=_as_dict(delivery.get("address")), recipient_type="RESIDENTIAL",
            package=parcel,
            pickup_point_code=point.get("code") if delivery.get("mode") == "relay" else None,
        )
        try:
            data = await self.api.create_shipping_order(access_key, secret_key, environment, payload)
        except BoxtalError as exc:
            if _create_error_is_uncertain(exc):
                # Réponse perdue ou erreur serveur après l'envoi : l'étiquette
                # peut déjà être achetée. Bloquer toute nouvelle création.
                logger.warning(
                    "Boxtal label creation uncertain for order %s: status=%s code=%s",
                    order.get("order_id"), exc.status, exc.code,
                )
                await self._save_delivery(order, {
                    **claimed, "status": LABEL_UNCERTAIN, "parcel": used,
                    "label_uncertain_at": self.clock(),
                    "error": "La réponse de Boxtal a été perdue : une étiquette peut déjà "
                             "avoir été créée. La création est bloquée pour ne pas acheter "
                             "deux étiquettes ; vérifiez cette expédition dans votre compte Boxtal.",
                })
            else:
                await self._save_delivery(order, {**claimed, "status": "pending", "error": exc.message})
            raise
        parsed = parse_shipping_order(data)
        if not parsed["boxtal_order_id"]:
            error = BoxtalError(
                502, "boxtal_label_uncertain",
                "Boxtal n'a pas renvoyé le numéro d'expédition. Une étiquette peut déjà "
                "avoir été créée : la création est bloquée pour ne pas acheter deux "
                "étiquettes ; vérifiez cette expédition dans votre compte Boxtal.",
            )
            logger.warning(
                "Boxtal label creation succeeded without readable id for order %s: shape=%s",
                order.get("order_id"), _response_shape(data),
            )
            await self._save_delivery(order, {
                **claimed, "status": LABEL_UNCERTAIN, "parcel": used,
                "label_uncertain_at": self.clock(), "error": error.message,
            })
            raise error
        verified = await self._verify_created(
            access_key, secret_key, environment, parsed["boxtal_order_id"])
        delivery = {
            **claimed,
            "boxtal_order_id": parsed["boxtal_order_id"],
            "boxtal_environment": environment,
            "boxtal_external_id": parsed["external_id"] or _external_reference(order),
            "boxtal_status": parsed["boxtal_status"],
            "label_price": parsed["label_price"],
            "label_url": parsed["label_url"],
            "tracking_code": parsed["tracking_code"] or claimed.get("tracking_code"),
            "tracking_url": parsed["tracking_url"] or claimed.get("tracking_url"),
            "parcel": used,
            "status": (_status_kind(parsed["boxtal_status"]) or "label_created") if verified else LABEL_UNCERTAIN,
            "shipped_at": claimed.get("shipped_at") or self.clock(),
            "cancel_state": None,
            "cancel_error": None,
            "label_uncertain_at": None if verified else self.clock(),
            "error": None if verified else (
                "Boxtal a accepté la création, mais l'expédition reste introuvable "
                "à la relecture. Ne créez pas une deuxième étiquette : actualisez "
                "le suivi ou vérifiez cette expédition dans votre compte Boxtal."
            ),
        }
        if verified and not delivery["label_url"]:
            delivery["label_url"] = await self._try_label(
                account, parsed["boxtal_order_id"], delivery)
        saved = await self._save_delivery(order, delivery)
        return await self._notify_customer_tracking(order, saved or delivery)

    async def label(self, account: Mapping[str, Any], order: Mapping[str, Any]) -> Dict[str, Any]:
        delivery = dict(order.get("delivery") or {})
        if delivery.get("provider") != "boxtal":
            raise BoxtalError(409, "boxtal_not_chosen", "Le client n'a pas choisi la livraison Boxtal pour cette commande.")
        if delivery.get("label_url"):
            return {"label_url": delivery["label_url"]}
        if not delivery.get("boxtal_order_id"):
            if _label_creation_blocked(delivery):
                raise BoxtalError(
                    409, "boxtal_label_uncertain",
                    "Une étiquette Boxtal peut déjà avoir été créée, mais son numéro est "
                    "inconnu. Vérifiez cette expédition dans votre compte Boxtal ; ne créez "
                    "pas une deuxième étiquette.",
                )
            raise BoxtalError(409, "boxtal_no_label", "Créez d'abord l'étiquette Boxtal de cette commande.")
        access_key, secret_key, environment = self._credentials_for(account, delivery)
        try:
            data = await self.api.shipping_document(
                access_key, secret_key, environment, delivery["boxtal_order_id"],
                self._view_settings(account)["label_type"],
            )
        except BoxtalError as exc:
            if exc.status == 404:
                return {"label_url": None}
            raise
        url = parse_document(data, self._view_settings(account)["label_type"])
        if url:
            await self._save_delivery(order, {**delivery, "label_url": url})
        return {"label_url": url}

    def _apply_remote(self, delivery: Dict[str, Any], data: Any) -> Dict[str, Any]:
        parsed = parse_shipping_order(data)
        merged = dict(delivery)
        if parsed["boxtal_order_id"] and not merged.get("boxtal_order_id"):
            # Réconciliation d'une étiquette incertaine par un webhook ou une
            # relecture : le numéro retrouvé débloque le suivi, sans recréation.
            merged["boxtal_order_id"] = parsed["boxtal_order_id"]
            if merged.get("status") in (LABEL_CREATING, LABEL_UNCERTAIN):
                merged["status"] = "label_created"
            merged["label_uncertain_at"] = None
            if _label_creation_blocked(delivery):
                merged["error"] = None
        if parsed["boxtal_status"]:
            merged["boxtal_status"] = parsed["boxtal_status"]
            kind = _status_kind(parsed["boxtal_status"])
            if kind:
                merged["status"] = kind
            if kind == "delivered":
                merged["delivered_at"] = merged.get("delivered_at") or self.clock()
            if kind == "cancelled" and merged.get("cancel_state"):
                merged.update({"cancel_state": CANCEL_DONE, "cancel_error": None})
        if parsed["tracking_code"]:
            merged["tracking_code"] = parsed["tracking_code"]
        if parsed["tracking_url"]:
            merged["tracking_url"] = parsed["tracking_url"]
        if parsed["label_url"]:
            merged["label_url"] = parsed["label_url"]
            if merged.get("status") in (LABEL_CREATING, LABEL_UNCERTAIN):
                # Le document prouve que l'étiquette existe : ne jamais en
                # créer une deuxième, même si le numéro reste inconnu.
                merged["status"] = "label_created"
        if parsed["label_price"] is not None:
            merged["label_price"] = parsed["label_price"]
        return merged

    async def refresh(self, account: Mapping[str, Any], order: Mapping[str, Any]) -> Dict[str, Any]:
        delivery = dict(order.get("delivery") or {})
        if delivery.get("provider") != "boxtal":
            raise BoxtalError(409, "boxtal_not_chosen", "Le client n'a pas choisi la livraison Boxtal pour cette commande.")
        if not delivery.get("boxtal_order_id"):
            return delivery
        access_key, secret_key, environment = self._credentials_for(account, delivery)
        data = await self.api.shipping_order(access_key, secret_key, environment, delivery["boxtal_order_id"])
        delivery = self._apply_remote(delivery, data)
        try:
            tracking = await self.api.tracking(access_key, secret_key, environment, delivery["boxtal_order_id"])
            # Forme réelle : content[] avec trackingNumber, packageTrackingUrl
            # et history[] ; _apply_remote lit le dernier statut de l'historique.
            delivery = self._apply_remote(delivery, tracking)
        except BoxtalError as exc:
            logger.info("Boxtal tracking unavailable for %s: %s", order.get("order_id"), exc.code)
        delivery = await self._save_delivery(order, {**delivery, "error": None})
        delivery = await self._notify_customer_tracking(order, delivery)
        if delivery.get("status") == "delivered" and self.on_delivered:
            await self.on_delivered({**order, "delivery": delivery})
        return delivery

    async def cancel_shipment(self, account: Mapping[str, Any], order: Mapping[str, Any]) -> Dict[str, Any]:
        """Annule l'expédition avant dépôt. L'annulation n'est annoncée qu'une fois
        confirmée par Boxtal : un échec passager reste « en cours », un refus est affiché."""
        delivery = dict(order.get("delivery") or {})
        if delivery.get("provider") != "boxtal":
            raise BoxtalError(409, "boxtal_not_chosen", "Le client n'a pas choisi la livraison Boxtal pour cette commande.")
        if delivery.get("status") == "delivered":
            return await self._save_delivery(order, {**delivery, "cancel_state": CANCEL_REFUSED,
                "cancel_error": "Le colis est déjà livré : l'expédition ne peut plus être annulée."})
        if not delivery.get("boxtal_order_id"):
            if _label_creation_blocked(delivery):
                # Une étiquette peut exister sans numéro connu : ne pas annoncer
                # une annulation qui n'a pas eu lieu chez Boxtal.
                return await self._save_delivery(order, {**delivery,
                    "cancel_state": CANCEL_REFUSED,
                    "cancel_error": "Une étiquette Boxtal peut déjà avoir été créée sans numéro "
                                    "connu : vérifiez et annulez cette expédition dans votre compte Boxtal."})
            saved = await self._save_delivery(order, {**delivery, "status": "cancelled",
                "cancel_state": CANCEL_DONE, "cancel_error": None})
            return await self._notify_customer_tracking(order, saved or delivery)
        delivery["cancel_state"] = CANCEL_PENDING
        try:
            access_key, secret_key, environment = self._credentials_for(account, delivery)
            cancelled = await self.api.cancel_shipping_order(access_key, secret_key, environment, delivery["boxtal_order_id"])
        except BoxtalError as exc:
            logger.warning("Boxtal cancellation failed for order %s: %s", order.get("order_id"), exc.code)
            if exc.status in TRANSIENT_STATUSES or exc.code in ("boxtal_unreachable", "boxtal_not_found"):
                # Introuvable chez Boxtal : annulation non confirmée, jamais
                # annoncée comme faite ; elle reste en cours et réessayable.
                return await self._save_delivery(order, {
                    **delivery,
                    "cancel_error": exc.message if exc.code == "boxtal_not_found" else None,
                })
            return await self._save_delivery(order, {**delivery, "cancel_state": CANCEL_REFUSED, "cancel_error": exc.message})
        parsed = parse_shipping_order(cancelled)
        if parsed["boxtal_status"] and _status_kind(parsed["boxtal_status"]) != "cancelled":
            # Réponse sous content sans statut d'annulation : ne pas annoncer
            # une annulation confirmée, le suivi la confirmera.
            delivery = self._apply_remote(delivery, cancelled)
            return await self._save_delivery(order, {**delivery, "cancel_error": None})
        saved = await self._save_delivery(order, {**delivery, "status": "cancelled",
            "boxtal_status": parsed["boxtal_status"] or delivery.get("boxtal_status"),
            "cancel_state": CANCEL_DONE, "cancel_error": None, "error": None})
        return await self._notify_customer_tracking(order, saved or delivery)

    async def cancel_order(self, account: Mapping[str, Any], order: Mapping[str, Any]) -> Dict[str, Any]:
        """Commande annulée dans Stockman : son étiquette Boxtal est annulée si elle existe.
        Ne lève jamais : l'annulation de la commande ne doit pas être bloquée par Boxtal."""
        delivery = dict(order.get("delivery") or {})
        if delivery.get("provider") != "boxtal" or not delivery.get("boxtal_order_id"):
            return delivery
        if delivery.get("status") in ("cancelled", "delivered"):
            return delivery
        try:
            return await self.cancel_shipment(account, order)
        except BoxtalError as exc:
            return await self._save_delivery(order, {**delivery, "cancel_state": CANCEL_REFUSED, "cancel_error": exc.message})

    async def return_shipment(self, account: Mapping[str, Any], order: Mapping[str, Any],
                              overrides: Optional[Mapping[str, Any]] = None) -> Dict[str, Any]:
        """Étiquette de retour prépayée sur le compte Boxtal du commerçant :
        le client expédie vers l'adresse du commerçant (à domicile, même si la
        commande avait été livrée en point relais). Idempotent, avec le même
        anti-doublon que l'expédition : une réponse de succès sans numéro ou
        une réponse perdue bloque toute nouvelle création de retour."""
        delivery = dict(order.get("delivery") or {})
        if delivery.get("provider") != "boxtal":
            raise BoxtalError(409, "boxtal_not_chosen", "Le client n'a pas choisi la livraison Boxtal pour cette commande.")
        existing = _as_dict(delivery.get("return"))
        if existing.get("boxtal_order_id") and existing.get("status") != "cancelled":
            return delivery
        if _label_creation_blocked(existing) or (
            existing and not existing.get("boxtal_order_id")
            and existing.get("status") not in (None, "pending", "cancelled")
        ):
            raise BoxtalError(
                409, "boxtal_label_uncertain",
                "Une étiquette de retour Boxtal peut déjà avoir été créée pour cette "
                "commande, mais son numéro est inconnu. La création est bloquée pour ne "
                "pas acheter deux étiquettes : vérifiez cette expédition dans votre compte Boxtal.",
            )
        view = self._view_settings(account)
        if not sender_complete(view["sender"]) or not parcel_complete(view["parcel"]):
            raise BoxtalError(409, "boxtal_setup", "Complétez l'adresse d'expédition et le colis habituel dans les réglages Boxtal avant de créer un retour.")
        customer = _as_dict(delivery.get("address"))
        if not customer.get("first_name") or not customer.get("last_name"):
            raise BoxtalError(409, "boxtal_address", "L'adresse du client est incomplète pour créer une étiquette de retour.")
        offer_code = delivery.get("offer_code") if delivery.get("mode") == "home" else None
        if not offer_code:
            offer_code = next(
                (code for code in view["offers"] if OFFERS_BY_CODE[code]["mode"] == "home"),
                DEFAULT_RETURN_OFFER,
            )
        ship_overrides = dict(overrides or {})
        if ship_overrides.get("weight_kg") is None and _number(delivery.get("weight_kg")):
            ship_overrides["weight_kg"] = delivery["weight_kg"]
        parcel = self._parcel_payload(
            account, ship_overrides,
            declared_value=self._declared_value(order),
            content_description=await self._content_description(account),
        )
        used = parcel.pop("_used", None)
        access_key, secret_key, environment = self._credentials(account)
        # Réservation de la création du retour, comme pour l'expédition :
        # deux gestes simultanés ne doivent pas acheter deux retours.
        claimed = await self._save_delivery(order, {
            **delivery,
            "return": {
                **existing,
                "boxtal_order_id": None,
                "offer_code": offer_code,
                "label_url": None,
                "tracking_code": None,
                "tracking_url": None,
                "label_price": None,
                "status": LABEL_CREATING,
                "error": None,
                "parcel": used,
                "created_at": existing.get("created_at") or self.clock(),
            },
        }, expect=delivery.get("version"))
        if claimed is None:
            fresh = await self.orders.find_one({"order_id": order["order_id"]}, {"_id": 0}) or {}
            fresh_delivery = dict(fresh.get("delivery") or {})
            if _as_dict(fresh_delivery.get("return")).get("boxtal_order_id"):
                return fresh_delivery
            raise BoxtalError(409, "boxtal_ship_in_progress", "La création de l'étiquette de retour est déjà en cours. Actualisez la commande dans quelques instants.")
        payload = self._shipping_payload(
            external_id=f"{_external_reference(order)}-return",
            offer_code=offer_code,
            label_type=view["label_type"],
            sender=customer, sender_type="RESIDENTIAL",
            recipient=view["sender"], recipient_type="BUSINESS",
            package=parcel,
        )
        try:
            data = await self.api.create_shipping_order(access_key, secret_key, environment, payload)
        except BoxtalError as exc:
            return_info = dict(_as_dict(claimed.get("return")))
            if _create_error_is_uncertain(exc):
                logger.warning(
                    "Boxtal return label creation uncertain for order %s: status=%s code=%s",
                    order.get("order_id"), exc.status, exc.code,
                )
                return_info.update({
                    "status": LABEL_UNCERTAIN,
                    "label_uncertain_at": self.clock(),
                    "error": "La réponse de Boxtal a été perdue : une étiquette de retour peut "
                             "déjà avoir été créée. La création est bloquée pour ne pas acheter "
                             "deux étiquettes ; vérifiez cette expédition dans votre compte Boxtal.",
                })
            else:
                return_info.update({"status": "pending", "error": exc.message})
            await self._save_delivery(order, {**claimed, "return": return_info})
            raise
        parsed = parse_shipping_order(data)
        if not parsed["boxtal_order_id"]:
            error = BoxtalError(
                502, "boxtal_label_uncertain",
                "Boxtal n'a pas renvoyé le numéro de l'expédition de retour. Une étiquette "
                "peut déjà avoir été créée : la création est bloquée pour ne pas acheter "
                "deux étiquettes ; vérifiez cette expédition dans votre compte Boxtal.",
            )
            logger.warning(
                "Boxtal return label creation succeeded without readable id for order %s: shape=%s",
                order.get("order_id"), _response_shape(data),
            )
            return_info = dict(_as_dict(claimed.get("return")))
            return_info.update({
                "status": LABEL_UNCERTAIN,
                "label_uncertain_at": self.clock(),
                "error": error.message,
            })
            await self._save_delivery(order, {**claimed, "return": return_info})
            raise error
        verified = await self._verify_created(
            access_key, secret_key, environment, parsed["boxtal_order_id"])
        label_url = parsed["label_url"] or (
            await self._try_label(account, parsed["boxtal_order_id"],
                                  {"boxtal_environment": environment}) if verified else None)
        claimed["return"] = {
            **_as_dict(claimed.get("return")),
            "boxtal_order_id": parsed["boxtal_order_id"],
            "boxtal_status": parsed["boxtal_status"],
            "boxtal_environment": environment,
            "boxtal_external_id": parsed["external_id"] or f"{_external_reference(order)}-return",
            "offer_code": offer_code,
            "label_url": label_url,
            "tracking_code": parsed["tracking_code"],
            "tracking_url": parsed["tracking_url"],
            "label_price": parsed["label_price"],
            "status": (_status_kind(parsed["boxtal_status"]) or "label_created") if verified else LABEL_UNCERTAIN,
            "label_uncertain_at": None if verified else self.clock(),
            "error": None if verified else (
                "Boxtal a accepté la création du retour, mais l'expédition reste "
                "introuvable à la relecture. Ne créez pas une deuxième étiquette."
            ),
            "created_at": _as_dict(claimed.get("return")).get("created_at") or self.clock(),
        }
        return await self._save_delivery(order, claimed)

    # --- Événements ----------------------------------------------------------------------

    async def handle_event(self, hook_id: str, signature: Optional[str], raw: bytes) -> Dict[str, Any]:
        account = await self.accounts.find_one({"ecommerce_boxtal.hook_id": hook_id}, {"_id": 0}) if hook_id else None
        link = self.connection(account or {})
        if not link:
            raise BoxtalError(404, "boxtal_hook", "Connexion inconnue.")
        sealed_secret = link.get("webhook_secret")
        if not sealed_secret:
            # Fermé sans secret : aucun événement n'est accepté sans signature vérifiable.
            raise BoxtalError(401, "boxtal_webhook_closed", "Les événements Boxtal sont fermés pour cette boutique.")
        try:
            secret = self._box_factory().open(sealed_secret)
        except Exception:
            raise BoxtalError(401, "boxtal_signature", "Secret de connexion illisible : reconnectez Boxtal.")
        if not verify_signature(secret, signature, raw):
            raise BoxtalError(401, "boxtal_signature", "Signature invalide.")
        if not platform_enabled() and not sandbox_pilot_marked(account or {}):
            # Interrupteur global fermé : seuls les événements de la boutique
            # pilote sandbox sont traités ; les autres sont acquittés sans
            # effet pour ne pas provoquer de renvois en boucle.
            return {"handled": False}
        try:
            event = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            raise BoxtalError(400, "boxtal_event", "Événement illisible.")
        if not isinstance(event, dict):
            raise BoxtalError(400, "boxtal_event", "Événement illisible.")
        # Forme réelle des webhooks Boxtal : type + payload, avec
        # shippingOrderId, shipmentExternalId, documents[] et trackings[].
        # Les anciennes enveloppes data/content restent acceptées.
        payload = next(
            (event[key] for key in ("payload", "data", "content") if isinstance(event.get(key), dict)),
            event,
        )
        event_type = str(
            event.get("type") or event.get("eventType") or event.get("event_type")
            or payload.get("type") or payload.get("eventType") or payload.get("event_type") or ""
        ).upper()
        parsed = parse_shipping_order(payload)
        if not parsed["boxtal_order_id"]:
            parsed["boxtal_order_id"] = _text(event.get("shippingOrderId"))
        if not parsed["external_id"]:
            parsed["external_id"] = _text(event.get("shipmentExternalId") or event.get("externalId"))
        external_id = parsed["external_id"] or ""
        is_return = external_id.endswith("-return")
        order_id = external_id[:-7] if is_return else external_id
        account_id = account.get("account_id")
        order = None
        if order_id:
            # Référence visible WEB-… d'abord, identifiant interne ensuite
            # (anciennes étiquettes), toujours limité au compte du commerçant.
            order = await self.orders.find_one({"order_number": order_id, "account_id": account_id}, {"_id": 0})
            if not order:
                order = await self.orders.find_one({"order_id": order_id, "account_id": account_id}, {"_id": 0})
        if not order and parsed["boxtal_order_id"]:
            order = await self.orders.find_one(
                {"delivery.boxtal_order_id": parsed["boxtal_order_id"], "account_id": account_id}, {"_id": 0})
            if not order:
                order = await self.orders.find_one(
                    {"delivery.return.boxtal_order_id": parsed["boxtal_order_id"], "account_id": account_id}, {"_id": 0})
                is_return = bool(order)
        if not order or (order.get("delivery") or {}).get("provider") != "boxtal":
            # Une commande inconnue ne doit pas provoquer de nouvelles tentatives inutiles.
            return {"handled": False}
        event_id = _text(event.get("eventId") or event.get("event_id") or event.get("id")) or hashlib.sha256(raw).hexdigest()
        for _ in range(5):
            delivery = dict(order.get("delivery") or {})
            seen = list(delivery.get("events") or [])
            if event_id in seen:
                if not is_return:
                    await self._notify_customer_tracking(order, delivery)
                return {"handled": True, "duplicate": True}
            if is_return:
                return_info = dict(_as_dict(delivery.get("return")))
                if parsed["boxtal_order_id"] and not return_info.get("boxtal_order_id"):
                    return_info["boxtal_order_id"] = parsed["boxtal_order_id"]
                    if return_info.get("status") in (LABEL_CREATING, LABEL_UNCERTAIN):
                        return_info["status"] = "label_created"
                    return_info["label_uncertain_at"] = None
                    if _label_creation_blocked(_as_dict(delivery.get("return"))):
                        return_info["error"] = None
                if parsed["boxtal_status"]:
                    return_info["boxtal_status"] = parsed["boxtal_status"]
                if parsed["label_url"]:
                    return_info["label_url"] = parsed["label_url"]
                    if return_info.get("status") in (LABEL_CREATING, LABEL_UNCERTAIN):
                        return_info["status"] = "label_created"
                if parsed["tracking_code"]:
                    return_info["tracking_code"] = parsed["tracking_code"]
                if parsed["tracking_url"]:
                    return_info["tracking_url"] = parsed["tracking_url"]
                if parsed["label_price"] is not None:
                    return_info["label_price"] = parsed["label_price"]
                kind = _status_kind(parsed["boxtal_status"])
                if kind:
                    return_info["status"] = kind
                delivery["return"] = return_info
            else:
                if event_type == "DOCUMENT_CREATED" and parsed["label_url"]:
                    delivery["label_url"] = parsed["label_url"]
                delivery = self._apply_remote(delivery, payload)
            delivery["last_event"] = {"type": event_type or None, "at": self.clock()}
            delivery["events"] = (seen + [event_id])[-MAX_EVENTS:]
            saved = await self._save_delivery(order, delivery, expect=(order.get("delivery") or {}).get("version"))
            if saved is not None:
                break
            order = await self.orders.find_one({"order_id": order["order_id"], "account_id": account_id}, {"_id": 0})
            if not order:
                return {"handled": False}
        else:
            raise BoxtalError(503, "boxtal_event_busy", "Commande occupée : l'événement sera renvoyé.")
        if not is_return:
            saved = await self._notify_customer_tracking(order, saved)
        if not is_return and saved.get("status") == "delivered" and self.on_delivered:
            await self.on_delivered({**order, "delivery": saved})
        return {"handled": True}
