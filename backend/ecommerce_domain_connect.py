"""Domain Connect signé : connexion DNS en un clic du domaine d'un commerçant.

Le modèle Stockman (``docs/domain-connect/stockman.pro.storefront.json``)
déclare ``syncPubKeyDomain: stockman.pro`` : chaque lien d'application doit
donc être signé en RS256, sinon les fournisseurs stricts (Cloudflare en
premier) le refusent. La clé publique est publiée en TXT sous
``_dck1.stockman.pro``, découpée en fragments ``p=1,a=RS256,d=...``.

Variables d'environnement (jamais de secret dans le code) :
- DOMAIN_CONNECT_SERVICE_ID : ``storefront`` une fois le modèle déclaré.
- DOMAIN_CONNECT_PRIVATE_KEY : clé privée RSA au format PEM (les ``\\n``
  littéraux sont acceptés, Railway stocke souvent les PEM sur une ligne).
- DOMAIN_CONNECT_LIVE_PROVIDERS : identifiants des fournisseurs DNS qui
  servent réellement le modèle à tous leurs clients (par exemple
  ``cloudflare.com``), séparés par des virgules. Un fournisseur peut
  répondre pour un modèle encore limité à un compte de test : tant qu'il
  n'est pas listé ici, aucun bouton automatique n'est montré.

Sans ces trois conditions réunies (service déclaré, clé lisible,
fournisseur en production) et sans réponse positive du fournisseur sur le
modèle, aucun lien n'est fabriqué : repli sur les enregistrements à copier.
"""

import asyncio
import base64
import ipaddress
import logging
import os
import re
import socket
from typing import Any, Callable, Dict, List, Mapping, Optional, Tuple
from urllib.parse import quote as _urlquote
from urllib.parse import urlsplit

from ecommerce_addresses import DomainInputError, parse_domain_input

logger = logging.getLogger(__name__)

PROVIDER_ID = "stockman.pro"
SERVICE_ID = "storefront"
KEY_HOST = "_dck1"
# Retour après approbation chez le fournisseur : l'écran Domaine se rouvre
# et relance la vérification (le retour seul ne prouve rien, le DNS décide).
REDIRECT_URI = "https://app.stockman.pro/?domain_connect=return"

# Raisons de repli manuel, stables pour les applications et les journaux.
FALLBACK_SUBDOMAIN = "subdomain"
FALLBACK_OWNERSHIP = "ownership_pending"
FALLBACK_NOT_CONFIGURED = "not_configured"
FALLBACK_NO_PROVIDER = "no_domain_connect"
FALLBACK_PROVIDER_NOT_LIVE = "provider_not_live"
FALLBACK_TEMPLATE_UNSUPPORTED = "template_not_supported"
FALLBACK_UNAVAILABLE = "discovery_unavailable"

_PREFIX_RE = re.compile(
    r"^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}"
    r"(/[A-Za-z0-9._~/-]*)?$"
)


def parse_domainconnect_txt(answers: Any) -> Optional[str]:
    """Extrait le préfixe Domain Connect d'une réponse DNS TXT _domainconnect."""
    rows = answers if isinstance(answers, list) else []
    for row in rows:
        data = str((row or {}).get("data") or "").strip().strip('"').strip()
        # Le TXT peut contenir plusieurs chaînes concaténées par le résolveur.
        data = data.replace('" "', "").rstrip(".")
        if data and _PREFIX_RE.match(data) and ".." not in data:
            return data
    return None


def is_apex_domain(domain: str) -> bool:
    """Vrai pour un domaine nu ou www : le modèle pose A @ et CNAME www.

    Un sous-domaine (boutique.exemple.com) ne doit jamais appliquer ce
    modèle : il modifierait le domaine nu du commerçant. Repli manuel.
    """
    try:
        return parse_domain_input(domain).redirect_from is not None
    except DomainInputError:
        return False


def normalize_private_key(raw: Optional[str]) -> str:
    """PEM depuis l'environnement : \\n littéraux et guillemets tolérés."""
    text = (raw or "").strip().strip('"').strip("'")
    if "\\n" in text:
        text = text.replace("\\n", "\n")
    return text.strip()


def _load_private_key(pem: str) -> Optional[Any]:
    if not pem:
        return None
    try:
        from cryptography.hazmat.primitives.serialization import load_pem_private_key

        key = load_pem_private_key(pem.encode(), password=None)
    except Exception:
        logger.warning("DOMAIN_CONNECT_PRIVATE_KEY illisible : Domain Connect fermé")
        return None
    # RS256 exige une clé RSA.
    if key.__class__.__name__ != "RSAPrivateKey":
        logger.warning("DOMAIN_CONNECT_PRIVATE_KEY n'est pas une clé RSA : Domain Connect fermé")
        return None
    return key


def live_providers(env: Mapping[str, str] = os.environ) -> List[str]:
    raw = env.get("DOMAIN_CONNECT_LIVE_PROVIDERS") or ""
    return [item.strip().lower() for item in raw.split(",") if item.strip()]


def configured(env: Mapping[str, str] = os.environ) -> bool:
    """Service déclaré et clé de signature lisible : sinon aucun lien signé."""
    service_id = (env.get("DOMAIN_CONNECT_SERVICE_ID") or "").strip()
    if service_id != SERVICE_ID:
        return False
    return _load_private_key(normalize_private_key(env.get("DOMAIN_CONNECT_PRIVATE_KEY"))) is not None


def sign_query(query: str, pem: str) -> Optional[str]:
    """Signature RS256 (RSA PKCS#1 v1.5 + SHA-256) de la query string exacte."""
    key = _load_private_key(normalize_private_key(pem))
    if key is None:
        return None
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding

    signature = key.sign(query.encode(), padding.PKCS1v15(), hashes.SHA256())
    return base64.b64encode(signature).decode()


def _valid_https_base(url: str) -> bool:
    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
        return False
    if parts.port not in (None, 443):
        return False
    host = parts.hostname.lower()
    return host != "localhost" and not host.endswith((".local", ".internal"))


def build_apply_url(
    url_sync_ux: str,
    domain: str,
    *,
    env: Mapping[str, str] = os.environ,
    private_key: Optional[str] = None,
    service_id: Optional[str] = None,
    redirect_uri: str = REDIRECT_URI,
) -> Optional[str]:
    """URL d'application signée, ``sig`` en dernier paramètre (exigence Cloudflare).

    La signature couvre toute la query string qui précède ``&sig=``,
    ``key=_dck1`` compris : c'est la forme que les fournisseurs vérifient
    en retirant le dernier paramètre. Sans service déclaré, sans clé
    lisible, pour un sous-domaine ou une base non HTTPS, aucun lien.
    """
    service = (service_id if service_id is not None
               else env.get("DOMAIN_CONNECT_SERVICE_ID") or "").strip()
    pem = private_key if private_key is not None else env.get("DOMAIN_CONNECT_PRIVATE_KEY")
    if service != SERVICE_ID or not _valid_https_base(url_sync_ux or ""):
        return None
    try:
        target = parse_domain_input(domain)
    except DomainInputError:
        return None
    if target.redirect_from is None:
        return None
    query = "&".join([
        f"domain={_urlquote(target.apex, safe='')}",
        f"redirect_uri={_urlquote(redirect_uri, safe='')}",
        f"key={KEY_HOST}",
    ])
    signature = sign_query(query, pem or "")
    if not signature:
        return None
    base = url_sync_ux.rstrip("/")
    return (f"{base}/v2/domainTemplates/providers/{PROVIDER_ID}"
            f"/services/{service}/apply?{query}&sig={_urlquote(signature, safe='')}")


async def _host_is_public(host: str) -> bool:
    """Le préfixe _domainconnect vient du DNS du commerçant : jamais d'appel
    serveur vers une adresse privée, réservée ou de métadonnées."""
    try:
        infos = await asyncio.get_running_loop().run_in_executor(
            None, socket.getaddrinfo, host, 443, socket.AF_UNSPEC, socket.SOCK_STREAM)
    except (OSError, UnicodeError):
        return False
    ips = {str(info[4][0]) for info in infos if info[4]}
    if not ips:
        return False
    try:
        return all(ipaddress.ip_address(ip).is_global for ip in ips)
    except ValueError:
        return False


async def _get_json(client: Any, url: str, accept: str = "application/json") -> Tuple[Optional[int], Dict[str, Any]]:
    if not _valid_https_base(url):
        return None, {}
    host = urlsplit(url).hostname or ""
    if not await _host_is_public(host):
        return None, {}
    try:
        response = await client.get(url, headers={"Accept": accept})
    except Exception:
        return None, {}
    if len(response.content or b"") > 65536:
        return response.status_code, {}
    try:
        data = response.json()
    except Exception:
        data = {}
    return response.status_code, data if isinstance(data, dict) else {}


async def discover(
    client: Any,
    apex: str,
    *,
    env: Mapping[str, str] = os.environ,
    doh_answers: Optional[Callable[[str, str], Any]] = None,
) -> Dict[str, Any]:
    """Découverte Domain Connect complète, sans jamais lever d'exception.

    1. TXT ``_domainconnect.<apex>`` : préfixe du fournisseur DNS.
    2. ``GET https://<préfixe>/v2/<apex>/settings`` : identifiant du
       fournisseur, ``urlSyncUX`` (écran d'approbation) et ``urlAPI``.
    3. ``GET <urlAPI>/v2/domainTemplates/providers/stockman.pro/services/storefront`` :
       200 seulement si le fournisseur sert le modèle Stockman.

    Le bouton n'est proposé que si le fournisseur est aussi déclaré en
    production dans DOMAIN_CONNECT_LIVE_PROVIDERS.
    """
    result: Dict[str, Any] = {
        "detected": False,
        "provider_id": None,
        "provider_name": None,
        "url_sync_ux": None,
        "template_supported": False,
        "live": False,
        "fallback_reason": FALLBACK_NO_PROVIDER,
    }
    if doh_answers is None:
        async def doh_answers(name: str, record_type: str) -> Any:  # noqa: F811
            status, data = await _get_json(
                client,
                "https://cloudflare-dns.com/dns-query"
                f"?name={_urlquote(name, safe='')}&type={record_type}",
                accept="application/dns-json",
            )
            return data.get("Answer") if status == 200 else None

    try:
        answers = await doh_answers(f"_domainconnect.{apex}", "TXT")
    except Exception:
        answers = None
    prefix = parse_domainconnect_txt(answers)
    if not prefix:
        return result
    result["detected"] = True

    status, settings = await _get_json(client, f"https://{prefix}/v2/{apex}/settings")
    if status != 200:
        result["fallback_reason"] = FALLBACK_UNAVAILABLE
        return result
    provider_id = str(settings.get("providerId") or "").strip().lower() or None
    url_sync_ux = str(settings.get("urlSyncUX") or "").strip()
    url_api = str(settings.get("urlAPI") or "").strip() or f"https://{prefix}"
    result["provider_id"] = provider_id
    result["provider_name"] = str(settings.get("providerName") or "").strip() or None
    if not _valid_https_base(url_sync_ux):
        result["fallback_reason"] = FALLBACK_UNAVAILABLE
        return result
    result["url_sync_ux"] = url_sync_ux.rstrip("/")

    if provider_id not in live_providers(env):
        result["fallback_reason"] = FALLBACK_PROVIDER_NOT_LIVE
        return result
    result["live"] = True

    status, _template = await _get_json(
        client,
        f"{url_api.rstrip('/')}/v2/domainTemplates/providers/{PROVIDER_ID}/services/{SERVICE_ID}",
    )
    if status != 200:
        result["fallback_reason"] = (
            FALLBACK_TEMPLATE_UNSUPPORTED if status == 404 else FALLBACK_UNAVAILABLE)
        return result
    result["template_supported"] = True
    result["fallback_reason"] = None
    return result
