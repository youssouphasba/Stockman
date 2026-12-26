"""Protection proportionnée des inscriptions contre les robots.

Principe : ne jamais juger un nom ou une origine. On combine uniquement des
signaux techniques et de cohérence (champ piège, vitesse, e-mail jetable,
téléphone incohérent avec le pays déclaré, rafale depuis la même source).
Un signal isolé ne bloque pas un commerçant : il renforce la vérification.
Seuls le champ piège rempli et les rafales extrêmes refusent l'inscription.
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional

DISPOSABLE_EMAIL_DOMAINS = {
    "10minutemail.com", "dispostable.com", "fakeinbox.com", "getnada.com",
    "guerrillamail.com", "maildrop.cc", "mailinator.com", "sharklasers.com",
    "temp-mail.org", "tempmail.com", "throwawaymail.com", "trashmail.com",
    "yopmail.com",
}

# Indicatifs des pays principaux de Stockman. Hors liste : format E.164
# générique seulement, sans conclusion sur la cohérence.
COUNTRY_CALLING_CODES = {
    "SN": "221", "CI": "225", "ML": "223", "BF": "226", "TG": "228",
    "BJ": "229", "NE": "227", "GN": "224", "GW": "245", "CM": "237",
    "GA": "241", "CG": "242", "CD": "243", "FR": "33", "BE": "32",
    "CH": "41", "CA": "1", "US": "1",
}

AUTOMATION_USER_AGENTS = (
    "bot", "crawler", "curl/", "headless", "httpclient", "phantomjs",
    "playwright", "puppeteer", "python-requests", "scrapy", "selenium",
    "wget/",
)

REASON_LABELS = {
    "honeypot": "Champ piège rempli",
    "too_fast": "Formulaire rempli trop vite",
    "disposable_email": "E-mail jetable",
    "random_email": "E-mail au motif aléatoire",
    "generated_gmail_pattern": "E-mail Gmail au motif prénomnom.5 chiffres",
    "phone_country_mismatch": "Téléphone incohérent avec le pays déclaré",
    "invalid_phone": "Téléphone au format invalide",
    "automation_user_agent": "Navigateur automatisé suspecté",
    "missing_user_agent": "Navigateur non identifié",
    "ip_burst": "Rafale d'inscriptions depuis la même source",
    "phone_reuse": "Numéro déjà utilisé par plusieurs comptes récents",
    "name_pattern": "Nom au motif automatisé",
    "missing_phone": "Aucun téléphone fourni",
}


def _digits(value: Any) -> str:
    return re.sub(r"\D", "", str(value or ""))


def normalize_phone_digits(phone: Any, country_code: Optional[str] = None) -> str:
    """Ramène un numéro en chiffres internationaux quand c'est possible."""
    raw = str(phone or "").strip()
    digits = _digits(raw)
    if raw.startswith("00"):
        digits = digits[2:]
    else:
        calling = COUNTRY_CALLING_CODES.get((country_code or "").upper())
        if calling and digits and not digits.startswith(calling):
            country = (country_code or "").upper()
            manifestly_local = (
                digits.startswith("0")
                or (country == "SN" and len(digits) == 9 and digits[0] in "357")
                or (country == "FR" and len(digits) == 9 and digits[0] in "123456789")
            )
            if not raw.startswith("+") or manifestly_local:
                digits = calling + digits.lstrip("0")
    return digits


def phone_country_mismatch(phone: Any, country_code: Optional[str]) -> bool:
    country = (country_code or "").upper()
    calling = COUNTRY_CALLING_CODES.get(country)
    if not calling or not str(phone or "").strip():
        return False
    digits = normalize_phone_digits(phone, country)
    return not digits.startswith(calling)


def valid_phone(phone: Any, country_code: Optional[str] = None) -> bool:
    if not str(phone or "").strip():
        return False
    digits = normalize_phone_digits(phone, country_code)
    if not 8 <= len(digits) <= 15:
        return False
    if (country_code or "").upper() == "SN" and digits.startswith("221"):
        national = digits[3:]
        return len(national) == 9 and national[0] in "357"
    return True


def _random_local_part(local: str) -> bool:
    compact = re.sub(r"[^a-z0-9]", "", local.lower())
    if len(compact) < 14:
        return False
    digits = sum(char.isdigit() for char in compact)
    vowels = sum(char in "aeiouy" for char in compact)
    return digits >= 5 and vowels <= max(1, len(compact) // 8)


def _name_pattern(name: Any) -> bool:
    value = unicodedata.normalize("NFKD", str(name or "")).encode("ascii", "ignore").decode()
    compact = re.sub(r"[^A-Za-z]", "", value)
    if "http" in value.lower() or "www." in value.lower():
        return True
    if len(compact) >= 12 and not re.search(r"[aeiouyAEIOUY]", compact):
        return True
    return bool(re.search(r"(.)\1{5,}", compact))


def fingerprint(value: Any) -> Optional[str]:
    text = str(value or "").strip()
    if not text:
        return None
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:24]


def assess_signup(
    *,
    name: Any,
    email: Any,
    phone: Any,
    country_code: Optional[str],
    honeypot: Any = None,
    form_started_at: Any = None,
    user_agent: Any = None,
    same_source_last_hour: int = 0,
    same_phone_last_day: int = 0,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Score 0-100 et décision : allow, verify_phone ou block."""
    reasons: List[str] = []
    score = 0

    def add(reason: str, points: int) -> None:
        nonlocal score
        if reason not in reasons:
            reasons.append(reason)
            score += points

    if str(honeypot or "").strip():
        add("honeypot", 100)

    current = now or datetime.now(timezone.utc)
    started = None
    if isinstance(form_started_at, (int, float)) and form_started_at > 0:
        # Les clients envoient des millisecondes ; tolérer les secondes.
        seconds = form_started_at / 1000 if form_started_at > 10_000_000_000 else form_started_at
        try:
            started = datetime.fromtimestamp(seconds, tz=timezone.utc)
        except (OverflowError, OSError, ValueError):
            started = None
    if started and 0 <= (current - started).total_seconds() < 2:
        add("too_fast", 25)

    email_text = str(email or "").strip().lower()
    local, _, domain = email_text.partition("@")
    if domain in DISPOSABLE_EMAIL_DOMAINS:
        add("disposable_email", 45)
    elif domain == "gmail.com" and re.fullmatch(r"[a-z]+[a-z]+\.[0-9]{5}", local):
        # Motif observé dans les inscriptions suspectes. Seul, il ne bloque
        # rien et n'impose rien : il ne compte qu'avec d'autres signaux.
        add("generated_gmail_pattern", 25)
    elif _random_local_part(local):
        add("random_email", 15)

    if not str(phone or "").strip():
        # Motif Gmail généré sans téléphone : vérification obligatoire.
        # Un vrai commerçant avec téléphone cohérent n'est pas bloqué
        # pour le seul motif (25 points, sous le seuil).
        if "generated_gmail_pattern" in reasons:
            add("missing_phone", 15)
    elif str(phone or "").strip():
        if not valid_phone(phone, country_code):
            add("invalid_phone", 35)
        elif phone_country_mismatch(phone, country_code):
            add("phone_country_mismatch", 35)

    agent = str(user_agent or "").strip().lower()
    if not agent:
        add("missing_user_agent", 15)
    elif any(marker in agent for marker in AUTOMATION_USER_AGENTS):
        add("automation_user_agent", 45)

    if same_source_last_hour >= 20:
        add("ip_burst", 100)
    elif same_source_last_hour >= 8:
        add("ip_burst", 45)
    elif same_source_last_hour >= 4:
        add("ip_burst", 20)

    if same_phone_last_day >= 5:
        add("phone_reuse", 45)
    elif same_phone_last_day >= 3:
        add("phone_reuse", 20)

    if _name_pattern(name):
        add("name_pattern", 15)

    score = min(score, 100)
    generated_burst = "generated_gmail_pattern" in reasons and (
        "automation_user_agent" in reasons or same_source_last_hour >= 4
    )
    if "honeypot" in reasons or same_source_last_hour >= 20 or generated_burst:
        decision = "block"
    elif score >= 35:
        decision = "verify_phone"
    else:
        decision = "allow"
    level = "high" if score >= 60 else "medium" if score >= 35 else "low"
    return {
        "score": score,
        "level": level,
        "decision": decision,
        "reasons": reasons,
        "reason_labels": [REASON_LABELS[reason] for reason in reasons],
    }


def risk_document(assessment: Dict[str, Any], *, ip: Any, user_agent: Any) -> Dict[str, Any]:
    """Document admin : signaux lisibles, IP et navigateur seulement hachés."""
    return {
        **assessment,
        "source_fingerprint": fingerprint(ip),
        "user_agent_fingerprint": fingerprint(user_agent),
        "assessed_at": datetime.now(timezone.utc),
    }


def summarize_risks(users: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    levels = {"low": 0, "medium": 0, "high": 0, "unknown": 0}
    reasons: Dict[str, int] = {}
    suspicious = 0
    for user in users:
        risk = user.get("signup_risk") or {}
        level = risk.get("level") if risk.get("level") in levels else "unknown"
        levels[level] += 1
        if level in {"medium", "high"}:
            suspicious += 1
        for reason in risk.get("reasons") or []:
            reasons[reason] = reasons.get(reason, 0) + 1
    return {
        "suspicious": suspicious,
        "levels": levels,
        "reasons": [
            {"code": code, "label": REASON_LABELS.get(code, code), "count": count}
            for code, count in sorted(reasons.items(), key=lambda item: -item[1])
        ],
    }
