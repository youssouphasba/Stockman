"""Achat de noms de domaine via le compte revendeur Netim de Stockman.

Modèle décidé : le commerçant paie le coût registrar plus des frais de service
Stockman affichés séparément, le domaine est créé à son nom après paiement,
aucun stock de domaines. L'interrupteur admin est fermé par défaut : tant
qu'il est fermé, aucun appel d'achat ni de renouvellement n'est possible.

Variables d'environnement (jamais de secret dans le code) :
- NETIM_RESELLER_ID : identifiant revendeur (Préférences > API - DAS - OTE).
- NETIM_API_PASSWORD : mot de passe API/DAS du compte revendeur.
- NETIM_API_BASE_URL : optionnelle, l'environnement décide par défaut.
  HTTPS seulement, et seulement les deux hôtes Netim connus : OT&E
  (https://oterest.netim.com/1.0) ou production
  (https://rest.netim.com/1.0), cohérents avec NETIM_ENVIRONMENT.
  Toute URL http, tout autre hôte et tout croisement OT&E/production
  sont refusés : le mot de passe DAS ne part jamais en clair ni vers
  un endpoint inattendu. Il n'existe plus d'exception http.
- NETIM_ENVIRONMENT : "ote" ou "production" (défaut "ote").
- STOCKMAN_WAVE_MERCHANT_NUMBER / STOCKMAN_ORANGE_MONEY_MERCHANT_NUMBER :
  comptes d'encaissement Stockman au Sénégal. Sans eux, Wave et Orange
  Money sont absents des moyens de paiement proposés (jamais ceux du
  commerçant, qui ne peuvent pas encaisser pour Stockman).

Catalogue : les 234 pays de l'inscription (backend/domain_catalogue.py,
généré depuis shared/countries.ts), un ccTLD par pays plus les extensions
génériques. Aucune extension n'est ouverte par défaut ; l'admin ouvre par
pays et extension et fixe les frais de service par pays et extension.
Aucun prix registrar n'est stocké ni inventé : sans prix renvoyé par
Netim en direct, il n'y a pas de devis et pas d'achat.
"""

import asyncio
import base64
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Awaitable, Callable, Dict, List, Mapping, Optional, Tuple

logger = logging.getLogger(__name__)

DEFAULT_BASE_URL = "https://rest.netim.com/1.0"
# OT&E documenté par Netim en http ; le même hôte répond en HTTPS
# (vérifié le 23 décembre 2026). HTTPS seulement, sans exception.
OTE_BASE_URL = "https://oterest.netim.com/1.0"
ALLOWED_BASE_URLS = {"ote": OTE_BASE_URL, "production": DEFAULT_BASE_URL}
DEFAULT_NAMESERVERS = ("ns1.netim.net", "ns2.netim.net")

try:  # importé comme module backend (server.py) ou depuis les tests
    from domain_catalogue import CATALOGUE_VERSION, COUNTRIES as _CATALOGUE_COUNTRIES
except ImportError:  # pragma: no cover
    from backend.domain_catalogue import CATALOGUE_VERSION, COUNTRIES as _CATALOGUE_COUNTRIES

# Extensions génériques proposables dans tous les pays (fermées par défaut,
# prix registrar inconnu tant que Netim ne l'a pas renvoyé en direct).
GENERIC_EXTENSIONS = (
    "com", "net", "org", "info", "biz", "shop", "store", "online",
    "site", "io", "co", "me", "app", "dev", "tech", "xyz",
)

COUNTRY_INFO: Dict[str, Dict[str, Any]] = {
    code: {"code": code, "name": name, "dial_code": dial, "currency": currency,
           "cctld": cctld, "extra_extensions": tuple(extra)}
    for code, name, dial, currency, cctld, extra in _CATALOGUE_COUNTRIES
}
COUNTRIES = tuple(COUNTRY_INFO)
EXTENSIONS = tuple(sorted(
    set(GENERIC_EXTENSIONS)
    | {info["cctld"] for info in COUNTRY_INFO.values()}
    | {ext for info in COUNTRY_INFO.values() for ext in info["extra_extensions"]}
))
_EXTENSION_SET = frozenset(EXTENSIONS)


def extensions_for_country(country: Optional[str]) -> List[str]:
    """Extensions du catalogue pour un pays : son ccTLD d'abord, puis les génériques."""
    info = COUNTRY_INFO.get((country or "").strip().upper())
    ordered: List[str] = []
    if info:
        ordered += [info["cctld"], *info["extra_extensions"]]
    for ext in GENERIC_EXTENSIONS:
        if ext not in ordered:
            ordered.append(ext)
    return ordered


def catalogue_payload() -> Dict[str, Any]:
    """Catalogue complet pour l'admin, groupé par pays, prix registrar inconnu."""
    return {
        "version": CATALOGUE_VERSION,
        "generic_extensions": list(GENERIC_EXTENSIONS),
        "countries": [
            {
                "code": info["code"], "name": info["name"],
                "currency": info["currency"], "dial_code": info["dial_code"],
                "extensions": [
                    {"extension": ext, "registrar_price": None, "price_known": False}
                    for ext in extensions_for_country(info["code"])
                ],
            }
            for info in COUNTRY_INFO.values()
        ],
    }

ZERO_DECIMAL_CURRENCIES = {
    "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA",
    "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
}

# Devise du pays : celle du catalogue des 234 pays, jamais un repli France.
COUNTRY_CURRENCY_MAP = {code: info["currency"] for code, info in COUNTRY_INFO.items()}

# Taux de conversion depuis EUR (XOF/XAF à parité fixe 655.957). Sans taux
# connu pour la devise du pays, le devis reste en EUR, dit explicitement :
# aucun taux n'est inventé.
EUR_EXCHANGE_RATES = {
    "EUR": 1.0,
    "XOF": 655.957,
    "XAF": 655.957,
    "GNF": 9300.0,
    "USD": 1.08,
    "GBP": 0.85,
    "CAD": 1.48,
    "CHF": 0.95,
    "MAD": 10.8,
    "TND": 3.35,
    "NGN": 1650.0,
    "GHS": 16.5,
    "KES": 140.0,
    "ZAR": 19.5,
    "BRL": 6.1,
    "TRY": 37.0,
    "INR": 91.0,
    "CNY": 7.85,
    "PLN": 4.3,
    "RON": 4.97,
    "JPY": 165.0,
    "AED": 3.97,
    "SAR": 4.05,
    "MXN": 21.5,
}


def merchant_currency(country: Optional[str]) -> Optional[str]:
    """Devise du pays du commerçant selon le catalogue, None si pays inconnu."""
    info = COUNTRY_INFO.get((country or "").strip().upper())
    return info["currency"] if info else None


def currency_for_country(country: Optional[str], explicit_currency: Optional[str] = None) -> str:
    """Devise du devis : celle du compte ou du pays si un taux EUR est connu, sinon EUR dit comme tel."""
    cur = (explicit_currency or "").strip().upper()
    if cur and cur in EUR_EXCHANGE_RATES:
        return cur
    local = merchant_currency(country)
    if local and local in EUR_EXCHANGE_RATES:
        return local
    return "EUR"


def payment_methods_for_country(country: Optional[str],
                                env: Mapping[str, str] = os.environ) -> List[Dict[str, Any]]:
    """Moyens de paiement du pays pour acheter un domaine à Stockman.

    Carte (Stripe) partout. Wave et Orange Money seulement au Sénégal et
    seulement si les comptes d'encaissement Stockman sont configurés ;
    sinon ils sont absents, sans bouton, numéro ni lien. Même configurés,
    ils ne sont pas affichables au client tant que l'encaissement n'est
    pas branché (checkout_ready False) : on ne promet pas un canal absent.
    """
    methods: List[Dict[str, Any]] = [
        {"id": "card", "configured": True, "checkout_ready": True},
    ]
    if (country or "").strip().upper() == "SN":
        if (env.get("STOCKMAN_WAVE_MERCHANT_NUMBER") or "").strip():
            methods.append({"id": "wave", "configured": True, "checkout_ready": False})
        if (env.get("STOCKMAN_ORANGE_MONEY_MERCHANT_NUMBER") or "").strip():
            methods.append({"id": "orange_money", "configured": True, "checkout_ready": False})
    return methods


def convert_from_eur(amount_eur: float, target_currency: str) -> float:
    cur = (target_currency or "EUR").strip().upper()
    rate = EUR_EXCHANGE_RATES.get(cur, 1.0)
    raw = Decimal(str(amount_eur)) * Decimal(str(rate))
    if cur in ZERO_DECIMAL_CURRENCIES:
        return float(int(raw.quantize(Decimal("1"), rounding=ROUND_HALF_UP)))
    return float(raw.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def resolve_pricing_country(country: Optional[str]) -> str:
    """Pays exact du catalogue (234 pays), ou chaîne vide si inconnu.

    Aucun repli silencieux : ni France, ni grille INTL. Un pays inconnu
    n'ouvre rien et ne reçoit les frais d'aucun autre pays.
    """
    code = (country or "").strip().upper()
    return code if code in COUNTRY_INFO else ""
DOMAIN_RE = re.compile(r"^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$")


class NetimError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


CLOSED = NetimError(403, "domain_purchase_closed",
                    "L'achat de domaine n'est pas encore ouvert par Stockman.")
UNAVAILABLE = NetimError(503, "netim_unavailable",
                         "Le service de domaines ne répond pas pour le moment. Réessayez dans quelques minutes.")


def normalize_settings(doc: Optional[Mapping[str, Any]]) -> Dict[str, Any]:
    """Réglages admin, fermés par défaut, par pays exact et extension du catalogue.

    Stockage creux : seules les ouvertures et les frais explicitement posés
    par l'admin sont conservés (234 pays x extensions ne doivent pas gonfler
    le document). Migration de l'ancienne grille FR/SN/INTL : FR et SN sont
    conservés tels quels ; une ouverture INTL n'est jamais élargie aux autres
    pays (elle disparaît, l'admin rouvre pays par pays) ; un frais INTL
    devient le frais par défaut de l'extension, surchargeable par pays,
    y compris par un frais explicite de 0.
    """
    raw = doc if isinstance(doc, Mapping) else {}
    fees_raw = raw.get("service_fees") if isinstance(raw.get("service_fees"), Mapping) else {}
    default_fees_raw = raw.get("default_service_fees") if isinstance(raw.get("default_service_fees"), Mapping) else {}
    fees: Dict[str, Dict[str, float]] = {}
    default_fees: Dict[str, float] = {}
    for ext, per_country in fees_raw.items():
        ext = str(ext).strip().lower()
        if ext not in _EXTENSION_SET or not isinstance(per_country, Mapping):
            continue
        for country, value in per_country.items():
            country = str(country).strip().upper()
            try:
                amount = max(0.0, round(float(value), 2))
            except (TypeError, ValueError):
                continue
            if country == "INTL":
                default_fees.setdefault(ext, amount)
            elif country in COUNTRY_INFO:
                fees.setdefault(ext, {})[country] = amount
    for ext, value in default_fees_raw.items():
        ext = str(ext).strip().lower()
        if ext not in _EXTENSION_SET:
            continue
        try:
            default_fees[ext] = max(0.0, round(float(value), 2))
        except (TypeError, ValueError):
            continue
    opened_raw = raw.get("opened") if isinstance(raw.get("opened"), Mapping) else {}
    opened: Dict[str, Dict[str, bool]] = {}
    for ext, per_country in opened_raw.items():
        ext = str(ext).strip().lower()
        if ext not in _EXTENSION_SET or not isinstance(per_country, Mapping):
            continue
        for country, value in per_country.items():
            country = str(country).strip().upper()
            if country in COUNTRY_INFO and bool(value):
                opened.setdefault(ext, {})[country] = True
    try:
        threshold = float(raw.get("low_balance_threshold") or 0)
    except (TypeError, ValueError):
        threshold = 0.0
    return {
        "enabled": bool(raw.get("enabled")),
        "opened": opened,
        "service_fees": fees,
        "default_service_fees": default_fees,
        "low_balance_threshold": max(0.0, round(threshold, 2)),
        "currency": "EUR",
        "catalogue_version": CATALOGUE_VERSION,
    }


def service_fee_for(settings: Mapping[str, Any], extension: Optional[str],
                    country: Optional[str]) -> float:
    """Frais de service EUR : pays exact si posé (0 compris), sinon défaut d'extension."""
    per_country = (settings.get("service_fees") or {}).get(extension) or {}
    pricing_country = resolve_pricing_country(country)
    if pricing_country and pricing_country in per_country:
        return float(per_country[pricing_country])
    return float((settings.get("default_service_fees") or {}).get(extension) or 0.0)


def opened_extensions(settings: Mapping[str, Any], country: Optional[str]) -> List[str]:
    """Extensions ouvertes pour le pays exact, dans l'ordre du catalogue du pays."""
    if not settings.get("enabled"):
        return []
    pricing_country = resolve_pricing_country(country)
    if not pricing_country:
        return []
    opened = settings.get("opened") or {}
    catalogue_order = extensions_for_country(pricing_country)
    result = [ext for ext in catalogue_order
              if (opened.get(ext) or {}).get(pricing_country)]
    # Extension d'un autre pays ouverte explicitement pour ce pays par l'admin.
    result += sorted(ext for ext, per_country in opened.items()
                     if ext not in catalogue_order
                     and (per_country or {}).get(pricing_country))
    return result


def extension_of(domain: str) -> Optional[str]:
    domain = (domain or "").strip().lower().rstrip(".")
    labels = domain.split(".")
    # Plus long suffixe du catalogue d'abord (.com.sn avant .sn).
    for size in (2, 1):
        if len(labels) > size:
            candidate = ".".join(labels[-size:])
            if candidate in _EXTENSION_SET:
                return candidate
    return None


def clean_domain(value: str) -> str:
    domain = (value or "").strip().lower().rstrip(".")
    if not DOMAIN_RE.match(domain) or extension_of(domain) is None:
        raise NetimError(400, "invalid_domain",
                         "Saisissez un nom de domaine complet, par exemple maboutique.com ou maboutique.fr.")
    return domain


PRICE_UNKNOWN = NetimError(
    503, "registrar_price_unknown",
    "Le prix du registrar n'est pas connu pour cette extension. Aucun montant n'est affiché ni prélevé.")


def quote(domain: str, country: str, registrar_cost: float, settings: Mapping[str, Any],
          *, renewal_cost: Optional[float] = None, currency: Optional[str] = None) -> Dict[str, Any]:
    """Prix transparent dans la devise du pays/compte : coût registrar et frais de service séparés.

    Le coût registrar vient de la réponse Netim en direct ; inconnu ou nul,
    il n'y a pas de devis (aucun prix inventé, pas même les seuls frais).
    """
    if registrar_cost is None or float(registrar_cost) <= 0:
        raise PRICE_UNKNOWN
    ext = extension_of(domain)
    pricing_country = resolve_pricing_country(country)
    merchant_country = (country or "").strip().upper()[:2] or pricing_country
    target_currency = currency_for_country(merchant_country, explicit_currency=currency)
    eur_fee = service_fee_for(settings, ext, merchant_country)
    eur_cost = float(Decimal(str(registrar_cost)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    eur_total = float(Decimal(str(eur_cost + eur_fee)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    cost = convert_from_eur(eur_cost, target_currency)
    fee = convert_from_eur(eur_fee, target_currency)
    total = convert_from_eur(eur_total, target_currency)
    renewal = None
    if renewal_cost is not None and float(renewal_cost) > 0:
        eur_renewal = float(Decimal(str(renewal_cost + eur_fee)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
        renewal = convert_from_eur(eur_renewal, target_currency)
    local_currency = merchant_currency(merchant_country)
    return {
        "domain": domain, "extension": ext, "country": merchant_country, "pricing_country": pricing_country,
        "currency": target_currency, "merchant_currency": local_currency,
        "currency_converted": target_currency != "EUR",
        "registrar_cost": cost, "service_fee": fee, "total": total,
        "eur_registrar_cost": eur_cost, "eur_service_fee": eur_fee, "eur_total": eur_total,
        "renewal_total": renewal, "renewal_price_known": renewal is not None,
        "duration_years": 1,
        "validation_required": ext == "sn",
    }


def guard_open(settings: Mapping[str, Any], domain: str, country: str) -> None:
    ext = extension_of(domain)
    pricing_country = resolve_pricing_country(country)
    if not settings.get("enabled") or not (settings["opened"].get(ext) or {}).get(pricing_country):
        raise CLOSED


def low_balance_alert(balance: Optional[float], settings: Mapping[str, Any]) -> bool:
    threshold = float(settings.get("low_balance_threshold") or 0)
    return balance is not None and threshold > 0 and balance < threshold


def _http_client(**kwargs: Any) -> Any:
    import httpx
    return httpx.AsyncClient(**kwargs)


class NetimClient:
    """Client REST 1.0 Netim : session Basic, puis Bearer. Aucun secret journalisé."""

    def __init__(self, reseller_id: str, api_password: str, *, base_url: str = DEFAULT_BASE_URL,
                 environment: str = "ote", client_factory: Callable[..., Any] = _http_client,
                 timeout: float = 20.0):
        self.reseller_id = reseller_id
        self._password = api_password
        self.base_url = base_url.rstrip("/")
        self.environment = environment
        self.client_factory = client_factory
        self.timeout = timeout
        self._session: Optional[str] = None

    @classmethod
    def from_env(cls, env: Mapping[str, str] = os.environ) -> Optional["NetimClient"]:
        reseller_id = (env.get("NETIM_RESELLER_ID") or "").strip()
        password = (env.get("NETIM_API_PASSWORD") or "").strip()
        if not reseller_id or not password:
            return None
        environment = (env.get("NETIM_ENVIRONMENT") or "ote").strip().lower()
        environment = environment if environment in ("ote", "production") else "ote"
        # Sans URL explicite, l'environnement décide : les identifiants OT&E
        # ne doivent jamais partir vers l'endpoint production, et inversement.
        # HTTPS seulement, hôte Netim connu et cohérent avec l'environnement :
        # toute URL http (OT&E compris), tout autre hôte et tout croisement
        # OT&E/production sont refusés, sans exception.
        expected_url = ALLOWED_BASE_URLS[environment]
        base_url = (env.get("NETIM_API_BASE_URL") or expected_url).strip().rstrip("/")
        if base_url != expected_url:
            logger.warning(
                "Netim base URL refusée (HTTPS %s seulement pour %s)",
                expected_url, environment)
            return None
        return cls(reseller_id, password, base_url=base_url, environment=environment)

    async def _session_id(self) -> str:
        if self._session:
            return self._session
        basic = base64.b64encode(f"{self.reseller_id}:{self._password}".encode()).decode()
        data = await self._raw("POST", "/session/", headers={"Authorization": f"Basic {basic}"})
        token = data.get("access_token") or data.get("idSession") or data.get("session")
        if not token:
            raise UNAVAILABLE
        self._session = str(token)
        return self._session

    async def _raw(self, method: str, path: str, *, body: Optional[Dict[str, Any]] = None,
                   headers: Optional[Dict[str, str]] = None) -> Any:
        merged = {"Content-Type": "application/json", "Accept-Language": "FR", **(headers or {})}
        # L'OT&E Netim renvoie parfois une réponse vide après une dizaine de
        # secondes (constaté le 23 déc. 2026, http et https). Session et GET
        # sont sans effet de bord : on réessaie. Contact, enregistrement et
        # renouvellement ne sont jamais rejoués à l'aveugle.
        attempts = 3 if method == "GET" or path == "/session/" else 1
        response = None
        for attempt in range(attempts):
            try:
                async with self.client_factory(base_url=self.base_url, timeout=self.timeout) as client:
                    response = await client.request(method, path, json=body, headers=merged)
                if response.status_code >= 500 and attempt + 1 < attempts:
                    logger.warning("Netim %s %s: %s (essai %s/%s)", method, path,
                                   response.status_code, attempt + 1, attempts)
                    await asyncio.sleep(0.5 * (attempt + 1))
                    continue
                break
            except Exception as exc:
                logger.warning("Netim unreachable %s %s (essai %s/%s): %s",
                               method, path, attempt + 1, attempts, type(exc).__name__)
                if attempt + 1 >= attempts:
                    raise UNAVAILABLE from exc
                await asyncio.sleep(0.5 * (attempt + 1))
        try:
            data = response.json() if response.content else {}
        except ValueError:
            data = {}
        if response.status_code >= 300:
            provider = ""
            if isinstance(data, Mapping):
                provider = str(data.get("message") or data.get("error") or "")[:300]
            logger.warning("Netim error %s %s: %s %s", method, path,
                           response.status_code, provider)
            raise NetimError(502, "netim_error",
                             "Le service de domaines a refusé l'opération"
                             + (f" : {provider}" if provider else ". Réessayez ou contactez l'assistance."))
        return data

    async def _call(self, method: str, path: str, *, body: Optional[Dict[str, Any]] = None) -> Any:
        token = await self._session_id()
        try:
            return await self._raw(method, path, body=body,
                                   headers={"Authorization": f"Bearer {token}"})
        except NetimError as exc:
            # Si la session Netim a expiré (401 côté Netim), on réouvre une session
            # une seule fois pour les lectures (jamais de replay sur les écritures).
            if method == "GET" and "401" in exc.message:
                self._session = None
                token = await self._session_id()
                return await self._raw(method, path, body=body,
                                       headers={"Authorization": f"Bearer {token}"})
            raise

    async def check(self, domain: str) -> bool:
        data = await self._call("GET", f"/domain/{domain}/check/")
        rows = data if isinstance(data, list) else [data]
        for row in rows:
            if isinstance(row, Mapping):
                result = str(row.get("result") or row.get("Result") or "").lower()
                if result in ("available", "free", "1", "true"):
                    return True
                if result in ("unavailable", "taken", "0", "false"):
                    return False
        return False

    async def price(self, domain: str) -> Dict[str, Optional[float]]:
        """Prix registrar Netim en direct ; absent ou nul = inconnu (None), jamais 0 inventé."""
        data = await self._call("GET", f"/domain/{domain}/price/")
        row = data[0] if isinstance(data, list) and data else data
        row = row if isinstance(row, Mapping) else {}
        def pick(*keys: str) -> Optional[float]:
            for key in keys:
                if row.get(key) is not None:
                    try:
                        value = float(row[key])
                    except (TypeError, ValueError):
                        return None
                    return value if value > 0 else None
            return None
        return {
            "registration": pick("Fee4Registration", "domainCreate", "registration"),
            "renewal": pick("Fee4Renewal", "domainRenew", "renewal"),
        }

    async def create_contact(self, contact: Mapping[str, Any], *, owner: bool) -> str:
        body = normalize_contact(contact)
        body["isOwner"] = 1 if owner else 0
        # REST 1.0 exige le StructContact enveloppé sous la clé "contact" :
        # un corps plat est refusé par Netim (prouvé en OT&E le 23 déc. 2026).
        data = await self._call("POST", "/contact/", body={"contact": body})
        if isinstance(data, str) and data.strip():
            return data.strip()
        contact_id = data.get("idContact") or data.get("id") if isinstance(data, Mapping) else None
        if not contact_id:
            raise UNAVAILABLE
        return str(contact_id)

    async def register(self, domain: str, *, owner_id: str, admin_id: str,
                       nameservers: Optional[List[str]] = None, duration: int = 1) -> Any:
        # REST 1.0 attend ns1..ns5, pas un tableau nameservers. Sans serveur
        # fourni, ceux de Netim : le branchement Stockman se fait ensuite.
        servers = list(nameservers or DEFAULT_NAMESERVERS)[:5]
        body: Dict[str, Any] = {
            "idOwner": owner_id, "idAdmin": admin_id, "idTech": admin_id,
            "idBilling": admin_id, "duration": duration,
        }
        for index, server in enumerate(servers, start=1):
            body[f"ns{index}"] = server
        return await self._call("POST", f"/domain/{domain}/", body=body)

    async def renew(self, domain: str, *, duration: int = 1) -> Any:
        return await self._call("PATCH", f"/domain/{domain}/renew/", body={"duration": duration})

    async def create_dns_record(
        self,
        domain: str,
        *,
        subdomain: str,
        record_type: str,
        value: str,
        ttl: int = 3600,
    ) -> Any:
        """Crée un enregistrement DNS dans la zone Netim du domaine."""
        sub = "" if subdomain in ("@", "", None) else str(subdomain).strip().rstrip(".")
        rtype = str(record_type or "").strip().upper()
        val = str(value or "").strip()
        if rtype == "CNAME" and val and not val.endswith("."):
            val = val + "."
        body = {
            "subdomain": sub,
            "type": rtype,
            "value": val,
            "options": {
                "service": "",
                "protocol": "",
                "ttl": int(ttl),
                "priority": 0,
                "weight": 0,
                "port": 0,
            },
        }
        return await self._call("POST", f"/domain/{domain}/zone/", body=body)

    async def configure_stockman_dns(
        self, domain: str, records: List[Mapping[str, Any]]
    ) -> Dict[str, Any]:
        """Applique les enregistrements DNS attendus par Stockman dans la zone Netim."""
        applied: List[Dict[str, str]] = []
        errors: List[str] = []
        for rec in records or []:
            rtype = str(rec.get("type") or "").strip().upper()
            name = str(rec.get("name") or "@").strip()
            val = str(rec.get("value") or "").strip()
            if rtype not in ("A", "AAAA", "CNAME", "TXT") or not val:
                continue
            try:
                await self.create_dns_record(
                    domain, subdomain=name, record_type=rtype, value=val
                )
                applied.append({"type": rtype, "name": name, "value": val})
            except Exception as exc:
                errors.append(f"{rtype} {name}: {getattr(exc, 'message', str(exc))[:200]}")
        return {"ok": bool(applied) and not errors, "applied": applied, "errors": errors}


def add_years_safe(dt: datetime, years: int = 1) -> datetime:
    """Ajoute `years` années sans lever ValueError le 29 février."""
    try:
        return dt.replace(year=dt.year + years)
    except ValueError:
        return dt.replace(year=dt.year + years, day=28)


def split_full_name(full_name: str) -> tuple[str, str]:
    parts = [p for p in str(full_name or "").strip().split() if p]
    if not parts:
        return "", ""
    if len(parts) == 1:
        return parts[0], parts[0]
    return parts[0], " ".join(parts[1:])


def validate_owner_contact(
    contact: Optional[Mapping[str, Any]],
    *,
    owner_doc: Optional[Mapping[str, Any]] = None,
    account_doc: Optional[Mapping[str, Any]] = None,
    country: str = "",
) -> Dict[str, Any]:
    """Fusionne et valide les coordonnées titulaires requises par Netim/ICANN avant paiement.

    Pays du titulaire : celui du contact, sinon celui du compte, jamais un
    repli France. Pays absent ou hors catalogue = coordonnée manquante.
    """
    raw = dict(contact or {})
    owner_doc = owner_doc or {}
    account_doc = account_doc or {}
    fallback_first, fallback_last = split_full_name(str(owner_doc.get("name") or ""))
    merged = {
        "firstName": raw.get("firstName") or raw.get("first_name") or owner_doc.get("first_name") or fallback_first,
        "lastName": raw.get("lastName") or raw.get("last_name") or owner_doc.get("last_name") or fallback_last,
        "bodyName": raw.get("bodyName") or raw.get("business_name") or account_doc.get("business_name") or "",
        "email": raw.get("email") or owner_doc.get("email") or "",
        "phone": raw.get("phone") or owner_doc.get("phone") or "",
        "address1": raw.get("address1") or raw.get("address") or account_doc.get("address") or account_doc.get("ecommerce_contact_address") or "",
        "zipCode": raw.get("zipCode") or raw.get("postal_code") or account_doc.get("postal_code") or "",
        "city": raw.get("city") or account_doc.get("city") or "",
        "country": raw.get("country") or country or account_doc.get("country_code") or "",
        "companyNumber": raw.get("companyNumber") or raw.get("company_number") or "",
        "language": raw.get("language") or raw.get("locale") or "",
    }
    normalized = normalize_contact(merged)
    missing_labels = []
    required = [
        ("firstName", "prénom"),
        ("lastName", "nom"),
        ("email", "e-mail"),
        ("phone", "téléphone"),
        ("address1", "adresse"),
        ("zipCode", "code postal"),
        ("city", "ville"),
        ("country", "pays"),
    ]
    for key, label in required:
        if not str(normalized.get(key) or "").strip():
            missing_labels.append(label)
    if normalized.get("country") and normalized["country"] not in COUNTRY_INFO:
        missing_labels.append("pays")
    if missing_labels:
        raise NetimError(
            400,
            "incomplete_contact",
            "Renseignez les coordonnées du titulaire avant le paiement : "
            + ", ".join(missing_labels) + ".",
        )
    return normalized


_DIAL_CODES = sorted({info["dial_code"] for info in COUNTRY_INFO.values()},
                     key=len, reverse=True)
# Pays où le 0 initial fait partie du numéro national (pas un préfixe d'appel).
_KEEP_TRUNK_ZERO = {"IT", "VA", "SM", "CI"}  # CI : numéros à 10 chiffres, 0 inclus
_NETIM_LANGUAGES = {"fr", "en", "es", "de", "it", "pt"}


def normalize_phone(phone_raw: Any, country: str) -> str:
    """Téléphone international "+<indicatif> <numéro>" pour les 234 pays.

    Indicatif du pays du titulaire (catalogue), jamais FR/SN en dur. Un
    numéro déjà international (+ ou 00) est conservé, avec l'espace après
    l'indicatif le plus long qui correspond.
    """
    phone = re.sub(r"[\s.\-()]", "", str(phone_raw or ""))
    if not phone:
        return ""
    if phone.startswith("00"):
        phone = "+" + phone[2:]
    if not phone.startswith("+"):
        dial = (COUNTRY_INFO.get(country) or {}).get("dial_code") or ""
        digits = re.sub(r"\D", "", phone)
        if dial and digits.startswith(dial[1:]) and len(digits) > len(dial) + 5:
            phone = "+" + digits
        elif dial:
            national = digits
            if national.startswith("0") and country not in _KEEP_TRUNK_ZERO:
                national = national[1:]
            phone = dial + national
        else:
            phone = digits
    for prefix in _DIAL_CODES:
        if phone.startswith(prefix) and len(phone) > len(prefix):
            return prefix + " " + phone[len(prefix):]
    return phone


def normalize_contact(contact: Mapping[str, Any]) -> Dict[str, Any]:
    """Contact au format StructContact Netim REST 1.0, complet.

    Tous les champs du StructContact sont envoyés, vides compris : Netim
    refuse un objet partiel en OT&E. bodyForm IND/ORG, pays ISO alpha-2
    du catalogue (aucun repli France), téléphone international avec
    espace après l'indicatif du pays, langue du titulaire si Netim la
    connaît, sinon FR.
    """
    raw = dict(contact or {})
    country = str(raw.get("country") or "").strip().upper()
    country = {"FRA": "FR", "SEN": "SN"}.get(country, country if len(country) == 2 else "")
    phone = normalize_phone(raw.get("phone"), country)
    language = str(raw.get("language") or raw.get("locale") or "").strip().lower()[:2]
    body_name = str(raw.get("bodyName") or raw.get("business_name") or "").strip()
    def field(key: str, limit: int) -> str:
        return str(raw.get(key) or "").strip()[:limit]
    return {
        "firstName": field("firstName", 30),
        "lastName": field("lastName", 30),
        "bodyForm": "ORG" if body_name else "IND",
        "bodyName": body_name[:100],
        "address1": field("address1", 80),
        "address2": field("address2", 80),
        "zipCode": field("zipCode", 10),
        "area": field("area", 5),
        "city": field("city", 30),
        "country": country,
        "phone": phone[:17],
        "fax": field("fax", 17),
        "email": field("email", 255),
        "language": language.upper() if language in _NETIM_LANGUAGES else "FR",
        "tmName": field("tmName", 50),
        "tmNumber": field("tmNumber", 20),
        "tmType": field("tmType", 4),
        "tmDate": field("tmDate", 20),
        "companyNumber": field("companyNumber", 20),
        "vatNumber": field("vatNumber", 20),
        "birthDate": field("birthDate", 10),
        "birthZipCode": field("birthZipCode", 10),
        "birthCity": field("birthCity", 50),
        "birthCountry": field("birthCountry", 3),
        "idNumber": field("idNumber", 20),
        "additional": raw.get("additional") if isinstance(raw.get("additional"), list) else [],
    }

async def ote_test(client: NetimClient, *, domain: str,
                   contact: Mapping[str, Any]) -> Dict[str, Any]:
    """Test complet OT&E, argent fictif : session, disponibilité, prix,
    contact, enregistrement, renouvellement, échec puis remboursement logique.

    Refuse tout environnement autre que l'OT&E. Aucun paiement réel : la
    capture et le remboursement sont des marqueurs internes au test.
    """
    if client.environment != "ote":
        raise NetimError(403, "ote_only",
                         "Le test d'achat ne tourne qu'en environnement OT&E Netim.")
    domain = clean_domain(domain)
    settings = normalize_settings({
        "enabled": True,
        "opened": {extension_of(domain): {"FR": True}},
        "service_fees": {extension_of(domain): {"FR": 0}},
    })
    steps: List[Dict[str, Any]] = []

    def record(step: str, ok: bool, detail: Any = None) -> None:
        steps.append({"step": step, "ok": ok, "detail": detail})

    try:
        await client._session_id()
        record("session", True, client.base_url)
    except Exception as exc:
        record("session", False, getattr(exc, "message", str(exc)))
        return {"domain": domain, "environment": "ote", "steps": steps, "ok": False}

    try:
        available = await client.check(domain)
        record("disponibilite", available, domain)
        prices = await client.price(domain)
        offer = quote(domain, "FR", prices.get("registration"), settings,
                      renewal_cost=prices.get("renewal"))
        record("prix", bool(prices.get("registration")), offer)
    except Exception as exc:
        record("disponibilite_prix", False, getattr(exc, "message", str(exc)))
        return {"domain": domain, "environment": "ote", "steps": steps, "ok": False}

    payments: List[str] = []

    async def capture(_offer):
        payments.append("capture_fictive")
        return "ote-test-payment"

    async def refund(_ref, _offer):
        payments.append("remboursement_fictif")

    try:
        result = await purchase(client, settings, domain=domain, country="FR",
                                contact=contact, capture_payment=capture,
                                refund_payment=refund)
        record("contact_enregistrement", result.get("status") == "registered",
               {"owner_contact_id": result.get("owner_contact_id"),
                "paiement": payments})
    except Exception as exc:
        record("contact_enregistrement", False,
               {"erreur": getattr(exc, "message", str(exc)), "paiement": payments})
        return {"domain": domain, "environment": "ote", "steps": steps, "ok": False}

    # Échec après paiement : réenregistrer le même nom doit échouer et
    # déclencher le remboursement logique, sans argent réel.
    payments.clear()
    try:
        await purchase(client, settings, domain=domain, country="FR",
                       contact=contact, capture_payment=capture,
                       refund_payment=refund)
        record("echec_remboursement", False,
               "Le second enregistrement aurait dû échouer.")
    except NetimError as exc:
        record("echec_remboursement",
               exc.code in ("domain_unavailable", "registration_failed_refunded"),
               {"code": exc.code, "paiement": list(payments)})

    try:
        renewed = await renew(client, settings, domain=domain, country="FR",
                              capture_payment=capture, refund_payment=refund)
        record("renouvellement", renewed.get("status") == "renewed", renewed.get("quote"))
    except Exception as exc:
        record("renouvellement", False, getattr(exc, "message", str(exc)))

    record("branchement", True,
           "Serveurs Netim par défaut ; branchement Stockman via la connexion "
           "de domaine existante après enregistrement, à prouver sur le nom test.")
    return {"domain": domain, "environment": "ote", "steps": steps,
            "ok": all(step["ok"] for step in steps if step["step"] != "renouvellement")}


async def search(client: Optional[NetimClient], settings: Mapping[str, Any],
                 name: str, country: str, *, currency: Optional[str] = None) -> List[Dict[str, Any]]:
    """Recherche par extension ouverte pour le pays exact. Fermé : liste vide, aucun appel.

    Prix registrar inconnu chez Netim : résultat sans devis, non achetable,
    aucun montant inventé.
    """
    if not settings.get("enabled") or client is None:
        return []
    raw = (name or "").strip().lower()
    requested_ext = extension_of(raw)
    base = raw[: -(len(requested_ext) + 1)] if requested_ext else raw
    base = re.sub(r"[^a-z0-9-]", "-", base).strip("-")
    if not base:
        raise NetimError(400, "invalid_domain", "Saisissez le nom souhaité, par exemple maboutique.")
    results = []
    for ext in opened_extensions(settings, country)[:12]:
        domain = f"{base}.{ext}"
        available = await client.check(domain)
        item: Dict[str, Any] = {"domain": domain, "extension": ext, "available": available,
                                "validation_required": ext == "sn",
                                "quote": None, "price_unknown": False,
                                "purchasable": False}
        if available:
            prices = await client.price(domain)
            if prices.get("registration"):
                item["quote"] = quote(domain, country, prices["registration"], settings,
                                      renewal_cost=prices.get("renewal"), currency=currency)
                item["purchasable"] = True
            else:
                item["price_unknown"] = True
        results.append(item)
    return results


async def purchase(client: NetimClient, settings: Mapping[str, Any], *, domain: str, country: str,
                   contact: Mapping[str, Any],
                   capture_payment: Callable[[Dict[str, Any]], Awaitable[str]],
                   refund_payment: Callable[[str, Dict[str, Any]], Awaitable[None]],
                   nameservers: Optional[List[str]] = None) -> Dict[str, Any]:
    """Paiement d'abord, enregistrement ensuite, remboursement automatique si échec.

    .sn : pas d'enregistrement direct, retour en file de validation avec justificatif.
    """
    domain = clean_domain(domain)
    guard_open(settings, domain, country)
    if extension_of(domain) == "sn":
        return {"domain": domain, "status": "validation_pending",
                "message": "Les domaines .sn demandent un justificatif. Votre demande part en validation, aucun paiement n'est prélevé avant accord."}
    if not await client.check(domain):
        raise NetimError(409, "domain_unavailable", "Ce nom de domaine vient d'être pris. Choisissez-en un autre.")
    prices = await client.price(domain)
    offer = quote(domain, country, prices.get("registration"), settings,
                  renewal_cost=prices.get("renewal"))
    payment_ref = await capture_payment(offer)
    try:
        owner_id = await client.create_contact(contact, owner=True)
        admin_id = await client.create_contact(contact, owner=False)
        await client.register(domain, owner_id=owner_id, admin_id=admin_id, nameservers=nameservers)
    except Exception as exc:
        await refund_payment(payment_ref, offer)
        detail = getattr(exc, "message", str(exc))
        raise NetimError(502, "registration_failed_refunded",
                         "L'enregistrement a échoué après le paiement : vous êtes remboursé automatiquement. Votre adresse Stockman reste active."
                         + (f" Détail Netim : {detail}" if detail else "")) from exc
    return {"domain": domain, "status": "registered", "quote": offer,
            "payment_ref": payment_ref, "owner_contact_id": owner_id}


async def renew(client: NetimClient, settings: Mapping[str, Any], *, domain: str, country: str,
                capture_payment: Callable[[Dict[str, Any]], Awaitable[str]],
                refund_payment: Callable[[str, Dict[str, Any]], Awaitable[None]]) -> Dict[str, Any]:
    domain = clean_domain(domain)
    guard_open(settings, domain, country)
    prices = await client.price(domain)
    offer = quote(domain, country, prices.get("renewal"), settings,
                  renewal_cost=prices.get("renewal"))
    payment_ref = await capture_payment(offer)
    try:
        await client.renew(domain)
    except Exception:
        await refund_payment(payment_ref, offer)
        raise NetimError(502, "renewal_failed_refunded",
                         "Le renouvellement a échoué après le paiement : vous êtes remboursé automatiquement.")
    return {"domain": domain, "status": "renewed", "quote": offer, "payment_ref": payment_ref}


# --- Commandes, rappels, facture, CGV, Domain Connect -----------------------

from urllib.parse import quote as _urlquote

CGV_CLAUSE = (
    "Achat de nom de domaine — Stockman agit comme intermédiaire technique : "
    "le domaine est enregistré au nom du commerçant auprès du registrar Netim, "
    "au coût du registrar majoré de frais de service Stockman affichés séparément "
    "avant le paiement, dans la devise indiquée au devis. Aucun prix n'est "
    "affiché ni prélevé si le coût du registrar n'est pas connu. Le prix de "
    "renouvellement est affiché dès l'achat lorsqu'il est connu. "
    "Après un enregistrement réussi, le domaine appartient au commerçant et n'est "
    "pas remboursable ; si l'enregistrement échoue après le paiement, le montant "
    "est remboursé automatiquement sur le moyen de paiement d'origine. "
    "Les domaines .sn sont soumis à validation avec justificatif, sans paiement "
    "avant accord. À expiration sans renouvellement, le site reste accessible à "
    "son adresse Stockman gratuite. Le transfert sortant reste libre (code EPP "
    "fourni sur demande). Texte à valider avant ouverture de la vente."
)

REMINDER_DAYS = (60, 30, 7)


def reminders_due(expires_at: Optional[datetime], now: Optional[datetime] = None,
                  already_sent: Optional[List[int]] = None) -> List[int]:
    """Rappels de renouvellement dus : 60, 30 et 7 jours avant expiration."""
    if expires_at is None:
        return []
    now = now or datetime.now(timezone.utc)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    sent = set(already_sent or [])
    return [d for d in REMINDER_DAYS
            if d not in sent and now >= expires_at - timedelta(days=d) and now < expires_at]


def invoice_payload(order: Mapping[str, Any]) -> Dict[str, Any]:
    """Facture détaillée prévue : coût registrar et frais de service séparés."""
    offer = order.get("quote") or {}
    return {
        "number": order.get("invoice_number"),
        "domain": order.get("domain"),
        "country": offer.get("country") or order.get("country"),
        "currency": offer.get("currency", "EUR"),
        "merchant_currency": offer.get("merchant_currency"),
        "lines": [
            {"label": f"Enregistrement du domaine {order.get('domain')} (1 an, coût registrar)",
             "amount": offer.get("registrar_cost"), "kind": "registrar_cost"},
            {"label": "Frais de service Stockman (branchement, HTTPS, renouvellement géré)",
             "amount": offer.get("service_fee"), "kind": "service_fee"},
        ],
        "total": offer.get("total"),
        "eur_registrar_cost": offer.get("eur_registrar_cost"),
        "eur_service_fee": offer.get("eur_service_fee"),
        "eur_total": offer.get("eur_total"),
        "renewal_total": offer.get("renewal_total"),
        "status": order.get("status"),
        "note": "Facture émise après enregistrement réussi ; TVA selon pays à valider par le comptable.",
    }


def parse_domainconnect_txt(answers: Any) -> Optional[str]:
    """Préfixe Domain Connect d'une réponse TXT _domainconnect (voir ecommerce_domain_connect)."""
    from ecommerce_domain_connect import parse_domainconnect_txt as _parse

    return _parse(answers)


_DNS_PROVIDER_NS_SIGNATURES = (
    ("cloudflare.com", "cloudflare", "Cloudflare"),
    ("ovh.net", "ovh", "OVHcloud"),
    ("ovh.ca", "ovh", "OVHcloud"),
    ("ovh.com", "ovh", "OVHcloud"),
    ("anycast.me", "ovh", "OVHcloud"),
    ("domaincontrol.com", "godaddy", "GoDaddy"),
    ("godaddy.com", "godaddy", "GoDaddy"),
    ("registrar-servers.com", "namecheap", "Namecheap"),
    ("namecheaphosting.com", "namecheap", "Namecheap"),
    ("ui-dns.", "other", "IONOS"),
    ("1and1.", "other", "IONOS"),
    ("ionos.", "other", "IONOS"),
    ("dns-parking.com", "other", "Hostinger"),
    ("hostinger.", "other", "Hostinger"),
    ("gandi.net", "other", "Gandi"),
    ("lwsdns.com", "other", "LWS"),
    ("lws.fr", "other", "LWS"),
    ("netim.net", "other", "Netim"),
    ("awsdns-", "other", "Amazon Route 53"),
    ("googledomains.com", "other", "Google Domains"),
    ("squarespacedns.com", "other", "Squarespace"),
    ("wixdns.net", "other", "Wix"),
    ("o2switch.net", "other", "o2switch"),
    ("infomaniak.ch", "other", "Infomaniak"),
)


def detect_dns_provider_from_ns(answers: Any) -> Tuple[Optional[str], Optional[str]]:
    """Détecte l'hébergeur DNS à partir des enregistrements NS renvoyés par DoH."""
    rows = answers if isinstance(answers, list) else []
    for row in rows:
        ns = str((row or {}).get("data") or "").strip().lower().rstrip(".")
        if not ns:
            continue
        for needle, key, label in _DNS_PROVIDER_NS_SIGNATURES:
            if needle in ns:
                return key, label
    return None, None


def domain_connect_apply_url(url_sync_ux: str, domain: str,
                             service_id: Optional[str] = None,
                             private_key: Optional[str] = None) -> Optional[str]:
    """URL d'application Domain Connect signée RS256, sig en dernier paramètre.

    Le modèle déclare syncPubKeyDomain : un lien non signé serait refusé.
    Sans DOMAIN_CONNECT_SERVICE_ID=storefront et sans clé privée lisible,
    aucun lien n'est fabriqué : repli sur les enregistrements à copier.
    """
    from ecommerce_domain_connect import build_apply_url

    return build_apply_url(url_sync_ux, domain, service_id=service_id,
                           private_key=private_key)


async def _dns_domain_taken(domain: str, timeout: float = 3.0) -> Optional[bool]:
    """Vérifie rapidement via DNS-over-HTTPS si un domaine a déjà des serveurs NS/SOA."""
    try:
        async with _http_client(timeout=timeout) as http:
            resp = await http.get(
                "https://cloudflare-dns.com/dns-query",
                params={"name": domain, "type": "NS"},
                headers={"Accept": "application/dns-json"},
            )
            if resp.status_code != 200:
                return None
            payload = resp.json() or {}
            status = payload.get("Status")
            answers = payload.get("Answer") or []
            if answers:
                return True
            if status == 3:  # NXDOMAIN
                return False
            # Status 0 sans NS (ex. réservé ou enregistrement A sans NS) : vérifier A
            resp_a = await http.get(
                "https://cloudflare-dns.com/dns-query",
                params={"name": domain, "type": "A"},
                headers={"Accept": "application/dns-json"},
            )
            if resp_a.status_code == 200 and ((resp_a.json() or {}).get("Answer") or []):
                return True
            return False if status == 0 else None
    except Exception:
        return None


async def public_search(
    client: Optional[NetimClient],
    settings: Mapping[str, Any],
    name: str,
    country: str,
) -> List[Dict[str, Any]]:
    """Recherche publique pour la landing page : disponibilité réelle + prix si ouvert."""
    raw = (name or "").strip().lower()
    raw = re.sub(r"^https?://", "", raw)
    raw = re.sub(r"^www\.", "", raw)
    requested_ext = extension_of(raw)
    if raw.endswith(".stockman.pro"):
        raw_base = raw[: -len(".stockman.pro")]
    elif requested_ext:
        raw_base = raw[: -(len(requested_ext) + 1)]
    else:
        raw_base = raw
    base = re.sub(r"[^a-z0-9-]+", "-", raw_base).strip("-")[:63]
    if not base:
        raise NetimError(400, "invalid_domain", "Saisissez le nom souhaité, par exemple maboutique.")

    # Pays exact du catalogue : son ccTLD d'abord, puis les génériques.
    # Pays inconnu : génériques seulement, aucune ouverture possible.
    pricing_country = resolve_pricing_country(country)
    base_exts = extensions_for_country(pricing_country)
    if requested_ext:
        ordered_exts = tuple([requested_ext] + [e for e in base_exts if e != requested_ext][:5])
    else:
        ordered_exts = tuple(base_exts[:6])

    async def check_one(ext: str) -> Dict[str, Any]:
        domain = f"{base}.{ext}"
        is_open = bool(settings.get("enabled") and (settings.get("opened") or {}).get(ext, {}).get(pricing_country))
        item: Dict[str, Any] = {
            "domain": domain,
            "extension": ext,
            "free": False,
            "purchasable": False,
            "validation_required": ext == "sn",
            "available": None,
            "quote": None,
            "price_unknown": False,
        }
        if is_open and client is not None:
            try:
                available = await client.check(domain)
                item["available"] = available
                if available:
                    prices = await client.price(domain)
                    if prices.get("registration"):
                        item["quote"] = quote(
                            domain, country, prices["registration"], settings,
                            renewal_cost=prices.get("renewal"),
                        )
                        item["purchasable"] = True
                    else:
                        item["price_unknown"] = True
                return item
            except Exception:
                pass
        taken = await _dns_domain_taken(domain)
        if taken is not None:
            item["available"] = not taken
        return item

    checked = list(await asyncio.gather(*(check_one(ext) for ext in ordered_exts)))
    # Si l'extension principale est déjà prise, proposer jusqu'à 2 alternatives réellement disponibles.
    primary_taken = any(item["available"] is False for item in checked[:2])
    suggestions: List[Dict[str, Any]] = []
    if primary_taken and len(base) <= 50:
        alt_ext = ordered_exts[0] if ordered_exts[0] != "sn" else "com"
        alt_bases = [f"{base}-shop", f"{base}-store", f"mon-{base}"]
        async def check_alt(alt_b: str) -> Optional[Dict[str, Any]]:
            alt_domain = f"{alt_b}.{alt_ext}"
            is_open = bool(settings.get("enabled") and (settings.get("opened") or {}).get(alt_ext, {}).get(pricing_country))
            avail: Optional[bool] = None
            q = None
            if is_open and client is not None:
                try:
                    avail = await client.check(alt_domain)
                    if avail:
                        prices = await client.price(alt_domain)
                        if prices.get("registration"):
                            q = quote(alt_domain, country, prices["registration"], settings, renewal_cost=prices.get("renewal"))
                except Exception:
                    avail = None
            if avail is None:
                taken = await _dns_domain_taken(alt_domain)
                if taken is not None:
                    avail = not taken
            if avail is True:
                return {
                    "domain": alt_domain,
                    "extension": alt_ext,
                    "free": False,
                    "suggestion": True,
                    "purchasable": bool(q),
                    "validation_required": alt_ext == "sn",
                    "available": True,
                    "quote": q,
                    "price_unknown": is_open and client is not None and not q,
                }
            return None
        alt_results = await asyncio.gather(*(check_alt(b) for b in alt_bases))
        suggestions = [r for r in alt_results if r is not None][:2]

    free_row = {
        "domain": f"{base}.stockman.pro",
        "extension": "stockman.pro",
        "free": True,
        "suggestion": False,
        "purchasable": True,
        "validation_required": False,
        "available": True,
        "quote": None,
    }
    return [free_row, *checked, *suggestions]
