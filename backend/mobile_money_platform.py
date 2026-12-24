"""Interrupteurs plateforme Wave et Orange Money, pilotés depuis l'admin Stockman.

Ouverts par défaut : tant que l'admin n'a rien coupé, le comportement historique
reste inchangé (Sénégal en XOF + compte du propriétaire configuré). Coupé, le
moyen disparaît partout côté commerçant et client, et le serveur refuse de
l'utiliser pour une nouvelle opération. Les paiements déjà confirmés et
l'historique comptable ne sont jamais réécrits.
"""

import time
from typing import Any, Dict, Optional

SETTINGS_KEY = "mobile_money_platform"
WALLETS = ("wave", "orange_money")
DEFAULTS: Dict[str, bool] = {"wave": True, "orange_money": True}
_CACHE_TTL_SECONDS = 15.0
_cache: Dict[str, Any] = {"settings": None, "at": 0.0}


def normalize(raw: Optional[Dict[str, Any]]) -> Dict[str, bool]:
    """Réglage propre : seuls les booléens explicites comptent, sinon ouvert."""
    source = raw if isinstance(raw, dict) else {}
    return {
        wallet: source[wallet] if isinstance(source.get(wallet), bool) else DEFAULTS[wallet]
        for wallet in WALLETS
    }


def cached() -> Dict[str, bool]:
    """Dernier réglage connu du processus ; ouvert tant que rien n'est chargé."""
    settings = _cache.get("settings")
    return dict(settings) if isinstance(settings, dict) else dict(DEFAULTS)


def enabled(wallet: str) -> bool:
    """Lecture synchrone pour les chemins d'affichage et de garde déjà chargés."""
    if wallet not in WALLETS:
        return False
    return bool(cached().get(wallet, True))


def set_cached(settings: Dict[str, bool]) -> Dict[str, bool]:
    clean = normalize(settings)
    _cache["settings"] = clean
    _cache["at"] = time.monotonic()
    return dict(clean)


async def get_settings(db, *, fresh: bool = False) -> Dict[str, bool]:
    now = time.monotonic()
    if not fresh and _cache["settings"] is not None and now - _cache["at"] < _CACHE_TTL_SECONDS:
        return dict(_cache["settings"])
    doc = await db.platform_settings.find_one({"key": SETTINGS_KEY}, {"_id": 0})
    return set_cached(normalize(doc))


async def save_settings(db, raw: Dict[str, Any]) -> Dict[str, bool]:
    settings = normalize(raw)
    await db.platform_settings.update_one(
        {"key": SETTINGS_KEY},
        {"$set": {"key": SETTINGS_KEY, **settings}},
        upsert=True,
    )
    return set_cached(settings)
