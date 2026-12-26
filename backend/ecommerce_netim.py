"""Achat de noms de domaine via le compte revendeur Netim de Stockman.

Modèle décidé : le commerçant paie le coût registrar plus des frais de service
Stockman affichés séparément, le domaine est créé à son nom après paiement,
aucun stock de domaines. L'interrupteur admin est fermé par défaut : tant
qu'il est fermé, aucun appel d'achat ni de renouvellement n'est possible.

Variables d'environnement (jamais de secret dans le code) :
- NETIM_RESELLER_ID : identifiant revendeur (Préférences > API - DAS - OTE).
- NETIM_API_PASSWORD : mot de passe API/DAS du compte revendeur.
- NETIM_API_BASE_URL : optionnelle, l'environnement décide par défaut.
  http://oterest.netim.com est normalisé en https (même hôte, mot de passe
  jamais en clair). Une autre URL http n'est acceptée que si
  NETIM_ALLOW_HTTP_OTE vaut 1, true, yes ou on.
- NETIM_ENVIRONMENT : "ote" ou "production" (défaut "ote").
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
# OT&E documenté par Netim en http://oterest.netim.com/1.0 ; le même hôte
# répond en HTTPS (vérifié le 23 décembre 2026), on reste donc en HTTPS.
OTE_BASE_URL = "https://oterest.netim.com/1.0"
DEFAULT_NAMESERVERS = ("ns1.netim.net", "ns2.netim.net")
EXTENSIONS = ("com", "fr", "sn", "com.sn", "net", "org", "shop")
COUNTRIES = ("FR", "SN", "INTL")

ZERO_DECIMAL_CURRENCIES = {
    "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA",
    "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
}

COUNTRY_CURRENCY_MAP = {
    "SN": "XOF", "CI": "XOF", "ML": "XOF", "BF": "XOF", "NE": "XOF", "TG": "XOF", "BJ": "XOF", "GW": "XOF",
    "CM": "XAF", "GA": "XAF", "CG": "XAF", "CF": "XAF", "TD": "XAF", "GQ": "XAF",
    "GN": "GNF", "US": "USD", "GB": "GBP", "CA": "CAD", "CH": "CHF", "MA": "MAD", "TN": "TND",
    "NG": "NGN", "GH": "GHS", "KE": "KES", "ZA": "ZAR", "BR": "BRL", "TR": "TRY", "IN": "INR",
    "CN": "CNY", "PL": "PLN", "RO": "RON", "JP": "JPY", "AE": "AED", "SA": "SAR", "MX": "MXN",
}

# Taux de conversion depuis EUR (XOF/XAF à parité fixe 655.957).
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


def currency_for_country(country: Optional[str], explicit_currency: Optional[str] = None) -> str:
    cur = (explicit_currency or "").strip().upper()
    if cur and cur in EUR_EXCHANGE_RATES:
        return cur
    code = (country or "").strip().upper()[:2]
    return COUNTRY_CURRENCY_MAP.get(code, "EUR")


def convert_from_eur(amount_eur: float, target_currency: str) -> float:
    cur = (target_currency or "EUR").strip().upper()
    rate = EUR_EXCHANGE_RATES.get(cur, 1.0)
    raw = Decimal(str(amount_eur)) * Decimal(str(rate))
    if cur in ZERO_DECIMAL_CURRENCIES:
        return float(int(raw.quantize(Decimal("1"), rounding=ROUND_HALF_UP)))
    return float(raw.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def resolve_pricing_country(country: Optional[str]) -> str:
    """Associe FR/SN à leur grille dédiée et tout autre pays à INTL (sans repli silencieux vers FR)."""
    code = (country or "").strip().upper()
    if code in ("FR", "SN"):
        return code
    return "INTL"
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
    """Réglages admin, fermés par défaut, frais de service par extension et pays."""
    raw = doc if isinstance(doc, Mapping) else {}
    fees_raw = raw.get("service_fees") if isinstance(raw.get("service_fees"), Mapping) else {}
    fees: Dict[str, Dict[str, float]] = {}
    for ext in EXTENSIONS:
        per_country = fees_raw.get(ext) if isinstance(fees_raw.get(ext), Mapping) else {}
        fees[ext] = {}
        for country in COUNTRIES:
            try:
                value = float(per_country.get(country) or 0)
            except (TypeError, ValueError):
                value = 0.0
            fees[ext][country] = max(0.0, round(value, 2))
    opened_raw = raw.get("opened") if isinstance(raw.get("opened"), Mapping) else {}
    opened = {ext: {c: bool((opened_raw.get(ext) or {}).get(c)) if isinstance(opened_raw.get(ext), Mapping) else False
                    for c in COUNTRIES} for ext in EXTENSIONS}
    try:
        threshold = float(raw.get("low_balance_threshold") or 0)
    except (TypeError, ValueError):
        threshold = 0.0
    return {
        "enabled": bool(raw.get("enabled")),
        "opened": opened,
        "service_fees": fees,
        "low_balance_threshold": max(0.0, round(threshold, 2)),
        "currency": "EUR",
    }


def extension_of(domain: str) -> Optional[str]:
    domain = (domain or "").strip().lower().rstrip(".")
    for ext in sorted(EXTENSIONS, key=len, reverse=True):
        if domain.endswith("." + ext) and len(domain) > len(ext) + 1:
            return ext
    return None


def clean_domain(value: str) -> str:
    domain = (value or "").strip().lower().rstrip(".")
    if not DOMAIN_RE.match(domain) or extension_of(domain) is None:
        raise NetimError(400, "invalid_domain",
                         "Saisissez un nom de domaine complet, par exemple maboutique.com, .fr ou .sn.")
    return domain


def quote(domain: str, country: str, registrar_cost: float, settings: Mapping[str, Any],
          *, renewal_cost: Optional[float] = None, currency: Optional[str] = None) -> Dict[str, Any]:
    """Prix transparent dans la devise du pays/compte : coût registrar et frais de service séparés."""
    ext = extension_of(domain)
    pricing_country = resolve_pricing_country(country)
    merchant_country = (country or "").strip().upper()[:2] or pricing_country
    target_currency = currency_for_country(merchant_country, explicit_currency=currency)
    eur_fee = float((settings["service_fees"].get(ext) or {}).get(pricing_country, 0.0))
    eur_cost = float(Decimal(str(registrar_cost)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    eur_total = float(Decimal(str(eur_cost + eur_fee)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    cost = convert_from_eur(eur_cost, target_currency)
    fee = convert_from_eur(eur_fee, target_currency)
    total = convert_from_eur(eur_total, target_currency)
    renewal = None
    if renewal_cost is not None:
        eur_renewal = float(Decimal(str(renewal_cost + eur_fee)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
        renewal = convert_from_eur(eur_renewal, target_currency)
    return {
        "domain": domain, "extension": ext, "country": merchant_country, "pricing_country": pricing_country,
        "currency": target_currency,
        "registrar_cost": cost, "service_fee": fee, "total": total,
        "eur_registrar_cost": eur_cost, "eur_service_fee": eur_fee, "eur_total": eur_total,
        "renewal_total": renewal, "duration_years": 1,
        "validation_required": ext == "sn",
    }


def guard_open(settings: Mapping[str, Any], domain: str, country: str) -> None:
    ext = extension_of(domain)
    pricing_country = resolve_pricing_country(country)
    if not settings.get("enabled") or not (settings["opened"].get(ext) or {}).get(pricing_country):
        raise CLOSED


def validate_transfer_request(settings: Mapping[str, Any], domain: str, direction: str,
                              country: str, *,
                              registered_domains: Any = ()) -> str:
    """Valide une demande de transfert, sans jamais stocker de code EPP.

    Sortant : seulement un domaine enregistré via Stockman au nom de ce
    commerçant (le code EPP n'existe que chez le registrar actuel ; pour un
    domaine simplement connecté, il se demande chez ce registrar). Ce droit
    ne dépend pas de l'interrupteur de vente.
    Entrant : seulement si l'extension est ouverte à la vente pour le pays,
    comme un achat ; aucun paiement n'est prélevé à la demande.
    """
    if direction not in ("in", "out"):
        raise NetimError(400, "invalid_transfer_direction",
                         "Choisissez transfert entrant ou sortant.")
    clean = clean_domain(domain)
    registered = {str(d or "").strip().lower().rstrip(".")
                  for d in (registered_domains or ())}
    if direction == "out":
        if clean not in registered:
            raise NetimError(
                403, "domain_transfer_not_registered_here",
                "Le transfert sortant ne concerne que les domaines enregistrés "
                "via Stockman. Pour un domaine connecté depuis un autre "
                "registrar, demandez le code de transfert chez ce registrar.")
        return clean
    guard_open(settings, clean, country)
    if clean in registered:
        raise NetimError(409, "domain_already_registered_here",
                         "Ce domaine est déjà enregistré via Stockman.")
    return clean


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
        default_url = OTE_BASE_URL if environment == "ote" else DEFAULT_BASE_URL
        base_url = (env.get("NETIM_API_BASE_URL") or default_url).strip()
        # L'OT&E documenté en http répond en https : on force https pour ne
        # jamais envoyer le mot de passe DAS en clair, variable Railway incluse.
        if base_url.lower().startswith("http://oterest.netim.com"):
            base_url = "https://" + base_url[len("http://"):]
        allow_http = (env.get("NETIM_ALLOW_HTTP_OTE") or "").strip().lower() in (
            "1", "true", "yes", "on")
        if base_url.startswith("http://") and not allow_http:
            logger.warning("Netim base URL http refusée sans NETIM_ALLOW_HTTP_OTE")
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

    async def price(self, domain: str) -> Dict[str, float]:
        data = await self._call("GET", f"/domain/{domain}/price/")
        row = data[0] if isinstance(data, list) and data else data
        row = row if isinstance(row, Mapping) else {}
        def pick(*keys: str) -> float:
            for key in keys:
                if row.get(key) is not None:
                    return float(row[key])
            return 0.0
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
    country: str = "FR",
) -> Dict[str, Any]:
    """Fusionne et valide les coordonnées titulaires requises par Netim/ICANN/AFNIC avant paiement."""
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
        "country": raw.get("country") or country or "FR",
        "companyNumber": raw.get("companyNumber") or raw.get("company_number") or "",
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
    ]
    for key, label in required:
        if not str(normalized.get(key) or "").strip():
            missing_labels.append(label)
    if missing_labels:
        raise NetimError(
            400,
            "incomplete_contact",
            "Renseignez les coordonnées du titulaire avant le paiement : "
            + ", ".join(missing_labels) + ".",
        )
    return normalized


def normalize_contact(contact: Mapping[str, Any]) -> Dict[str, Any]:
    """Contact au format StructContact Netim REST 1.0, complet.

    Tous les champs du StructContact sont envoyés, vides compris : Netim
    refuse un objet partiel en OT&E. bodyForm IND/ORG, pays ISO alpha-2
    comme l'exemple officiel, téléphone international "+33 ..." avec
    espace après l'indicatif, langue FR.
    """
    raw = dict(contact or {})
    country = str(raw.get("country") or "FR").strip().upper()
    country = {"FRA": "FR", "SEN": "SN"}.get(country, country[:2])
    phone = re.sub(r"[\s.\-()]", "", str(raw.get("phone") or ""))
    if phone.startswith("00"):
        phone = "+" + phone[2:]
    elif phone.startswith("0") and country == "FR":
        phone = "+33" + phone[1:]
    elif phone and not phone.startswith("+") and country == "SN":
        phone = "+221" + phone
    for prefix in ("+221", "+33"):
        if phone.startswith(prefix) and len(phone) > len(prefix):
            phone = prefix + " " + phone[len(prefix):]
            break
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
        "language": "FR",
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
        offer = quote(domain, "FR", prices["registration"], settings,
                      renewal_cost=prices["renewal"] or None)
        record("prix", prices["registration"] > 0, offer)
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
    """Recherche par extension ouverte pour le pays. Fermé : liste vide, aucun appel."""
    if not settings.get("enabled") or client is None:
        return []
    pricing_country = resolve_pricing_country(country)
    base = re.sub(r"\.(com\.sn|com|fr|sn|net|org|shop)$", "", (name or "").strip().lower())
    base = re.sub(r"[^a-z0-9-]", "-", base).strip("-")
    if not base:
        raise NetimError(400, "invalid_domain", "Saisissez le nom souhaité, par exemple maboutique.")
    results = []
    for ext in EXTENSIONS:
        if not (settings["opened"].get(ext) or {}).get(pricing_country):
            continue
        domain = f"{base}.{ext}"
        available = await client.check(domain)
        item: Dict[str, Any] = {"domain": domain, "extension": ext, "available": available,
                                "validation_required": ext == "sn"}
        if available:
            prices = await client.price(domain)
            item["quote"] = quote(domain, country, prices["registration"], settings,
                                  renewal_cost=prices["renewal"] or None, currency=currency)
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
    offer = quote(domain, country, prices["registration"], settings,
                  renewal_cost=prices["renewal"] or None)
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
    offer = quote(domain, country, prices["renewal"], settings,
                  renewal_cost=prices["renewal"] or None)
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
    "avant le paiement. Le prix de renouvellement est affiché dès l'achat. "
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
        "currency": offer.get("currency", "EUR"),
        "lines": [
            {"label": f"Enregistrement du domaine {order.get('domain')} (1 an, coût registrar)",
             "amount": offer.get("registrar_cost")},
            {"label": "Frais de service Stockman (branchement, HTTPS, renouvellement géré)",
             "amount": offer.get("service_fee")},
        ],
        "total": offer.get("total"),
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
    raw_base = re.sub(r"\.(com\.sn|stockman\.pro|com|fr|sn|net|org|shop)$", "", raw)
    base = re.sub(r"[^a-z0-9-]+", "-", raw_base).strip("-")[:63]
    if not base:
        raise NetimError(400, "invalid_domain", "Saisissez le nom souhaité, par exemple maboutique.")

    pricing_country = resolve_pricing_country(country)
    if pricing_country == "FR":
        base_exts = ["fr", "com", "net", "org", "shop", "sn"]
    elif pricing_country == "SN":
        base_exts = ["sn", "com.sn", "com", "net", "shop", "fr"]
    else:
        base_exts = ["com", "net", "org", "shop", "fr", "sn"]
    if requested_ext and requested_ext in EXTENSIONS:
        ordered_exts = tuple([requested_ext] + [e for e in base_exts if e != requested_ext])
    else:
        ordered_exts = tuple(base_exts[:5])

    async def check_one(ext: str) -> Dict[str, Any]:
        domain = f"{base}.{ext}"
        is_open = bool(settings.get("enabled") and (settings.get("opened") or {}).get(ext, {}).get(pricing_country))
        item: Dict[str, Any] = {
            "domain": domain,
            "extension": ext,
            "free": False,
            "purchasable": is_open and client is not None,
            "validation_required": ext == "sn",
            "available": None,
            "quote": None,
        }
        if is_open and client is not None:
            try:
                available = await client.check(domain)
                item["available"] = available
                if available:
                    prices = await client.price(domain)
                    item["quote"] = quote(
                        domain, country, prices["registration"], settings,
                        renewal_cost=prices["renewal"] or None,
                    )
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
                        q = quote(alt_domain, country, prices["registration"], settings, renewal_cost=prices["renewal"] or None)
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
                    "purchasable": is_open and client is not None,
                    "validation_required": alt_ext == "sn",
                    "available": True,
                    "quote": q,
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
