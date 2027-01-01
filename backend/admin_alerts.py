"""Alertes admin Stockman : email Resend + push Expo, journalisées.

Pourquoi ce module : avant lui, seuls la panne IA et la version iOS fantôme
prévenaient les superadmins. Une inscription, une réponse WhatsApp, un ticket
ou un incident Stripe/Boxtal n'envoyaient ni mail ni push fiable (ticket =
push seulement, sans journal). Ici chaque événement important passe par un
seul point : réglages configurables dans l'admin, destinataires = superadmins
+ membres d'équipe du périmètre concerné + adresses supplémentaires,
anti-doublon, regroupement anti-spam, plafond horaire, journal complet des
envois (envoyé / échoué / ignoré et pourquoi), résumé quotidien optionnel.
"""

from __future__ import annotations

import asyncio
import hashlib
import html
import logging
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional
from zoneinfo import ZoneInfo

logger = logging.getLogger("stockman.admin_alerts")

SETTINGS_KEY = "admin_alerts"

# Événement -> (libellé, périmètre d'équipe destinataire, section admin)
EVENTS: Dict[str, Dict[str, str]] = {
    "signup": {"label": "Nouvelle inscription", "scope": "accounts", "section": "users"},
    "verification": {"label": "Compte vérifié", "scope": "accounts", "section": "users"},
    "first_sale": {"label": "Première vente d'un commerçant", "scope": "accounts", "section": "activation_stats"},
    "whatsapp_reply": {"label": "Réponse WhatsApp d'un commerçant", "scope": "support", "section": "support"},
    "whatsapp_failed": {"label": "Échec d'envoi WhatsApp", "scope": "support", "section": "support"},
    "support_ticket": {"label": "Ticket support (nouveau ou réponse)", "scope": "support", "section": "support"},
    "payment_failed": {"label": "Paiement d'abonnement échoué", "scope": "finance", "section": "subscriptions"},
    "stripe_incident": {"label": "Incident Stripe Connect", "scope": "finance", "section": "subscriptions"},
    "boxtal_incident": {"label": "Incident Boxtal", "scope": "support", "section": "support"},
    "fiscal_incident": {"label": "Incident registre fiscal (caisse / intégrité / archive)", "scope": "finance", "section": "legal"},
    "supplier_event": {"label": "Événement fournisseur important", "scope": "accounts", "section": "users"},
    "test": {"label": "Alerte de test", "scope": "", "section": "notifications"},
}

DEFAULT_SETTINGS: Dict[str, Any] = {
    "enabled": True,
    "email_enabled": True,
    "push_enabled": True,
    "extra_recipient_emails": [],
    # Routage fin : [{email, user_id, name, email_enabled, push_enabled,
    # events: {signup: true, ...}}]. Vide = destinataires par défaut
    # (superadmins + équipe du périmètre + adresses supplémentaires).
    "recipients": [],
    "events": {key: True for key in EVENTS if key != "test"},
    "coalesce_minutes": 15,
    "hourly_cap_per_event": 30,
    "daily_digest_enabled": False,
    "daily_digest_hour": 8,
    "daily_digest_timezone": "Europe/Paris",
    "last_digest_date": None,
}

FALLBACK_SIGNUP_EMAIL = "contact@stockman.pro"

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: Any) -> Optional[datetime]:
    if not isinstance(value, datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def clean_settings(raw: Any) -> Dict[str, Any]:
    settings = dict(DEFAULT_SETTINGS)
    settings["events"] = dict(DEFAULT_SETTINGS["events"])
    if isinstance(raw, dict):
        for key in ("enabled", "email_enabled", "push_enabled", "daily_digest_enabled"):
            if isinstance(raw.get(key), bool):
                settings[key] = raw[key]
        emails = []
        for email in raw.get("extra_recipient_emails") or []:
            value = str(email or "").strip().lower()
            if _EMAIL_RE.match(value) and value not in emails:
                emails.append(value)
        settings["extra_recipient_emails"] = emails[:10]
        recipients = []
        seen = set()
        for entry in raw.get("recipients") or []:
            if not isinstance(entry, dict):
                continue
            email = str(entry.get("email") or "").strip().lower()
            if not _EMAIL_RE.match(email) or email in seen:
                continue
            seen.add(email)
            events = {key: True for key in EVENTS if key != "test"}
            if isinstance(entry.get("events"), dict):
                for key in events:
                    if isinstance(entry["events"].get(key), bool):
                        events[key] = entry["events"][key]
            recipients.append({
                "email": email,
                "user_id": str(entry.get("user_id") or "")[:80] or None,
                "name": str(entry.get("name") or "")[:120],
                "email_enabled": entry.get("email_enabled") is not False,
                "push_enabled": entry.get("push_enabled") is not False,
                "events": events,
            })
        settings["recipients"] = recipients[:30]
        if isinstance(raw.get("events"), dict):
            for key in settings["events"]:
                if isinstance(raw["events"].get(key), bool):
                    settings["events"][key] = raw["events"][key]
        try:
            settings["coalesce_minutes"] = max(0, min(240, int(raw.get("coalesce_minutes", 15))))
        except (TypeError, ValueError):
            pass
        try:
            settings["hourly_cap_per_event"] = max(1, min(500, int(raw.get("hourly_cap_per_event", 30))))
        except (TypeError, ValueError):
            pass
        try:
            settings["daily_digest_hour"] = max(0, min(23, int(raw.get("daily_digest_hour", 8))))
        except (TypeError, ValueError):
            pass
        tz = str(raw.get("daily_digest_timezone") or "Europe/Paris").strip()
        try:
            ZoneInfo(tz)
            settings["daily_digest_timezone"] = tz
        except Exception:
            pass
        if raw.get("last_digest_date"):
            settings["last_digest_date"] = str(raw["last_digest_date"])[:10]
    return settings


class AdminAlertService:
    def __init__(self, db: Any, notification_service: Any, *, clock: Callable[[], datetime] = _now):
        self.db = db
        self.notifications = notification_service
        self.clock = clock

    async def get_settings(self) -> Dict[str, Any]:
        doc = await self.db.app_settings.find_one({"key": SETTINGS_KEY}, {"_id": 0}) or {}
        return clean_settings(doc.get("value"))

    async def update_settings(self, updates: Dict[str, Any], actor: Dict[str, Any]) -> Dict[str, Any]:
        current = await self.get_settings()
        merged = {**current, **{k: v for k, v in (updates or {}).items() if k != "last_digest_date"}}
        if isinstance((updates or {}).get("events"), dict):
            merged["events"] = {**current["events"], **updates["events"]}
        settings = clean_settings(merged)
        settings["last_digest_date"] = current.get("last_digest_date")
        await self.db.app_settings.update_one(
            {"key": SETTINGS_KEY},
            {"$set": {"key": SETTINGS_KEY, "value": settings, "updated_at": self.clock(),
                      "updated_by": actor.get("user_id")}},
            upsert=True,
        )
        return settings

    async def _merge_superadmin_installation_tokens(
        self, superadmin_push_ids: List[str], existing_tokens: List[str]
    ) -> List[str]:
        tokens: List[str] = []
        push_inst_coll = getattr(self.db, "push_installations", None)
        if push_inst_coll is not None and superadmin_push_ids:
            try:
                inst_docs = await push_inst_coll.find(
                    {
                        "is_active": True,
                        "ever_user_ids": {"$in": superadmin_push_ids},
                        "expo_push_token": {"$exists": True, "$nin": [None, ""]},
                    },
                    {"_id": 0, "expo_push_token": 1, "updated_at": 1},
                ).sort("updated_at", -1).limit(20).to_list(20)
                for doc in inst_docs or []:
                    tok = str(doc.get("expo_push_token") or "").strip()
                    if tok and tok not in tokens:
                        tokens.append(tok)
            except Exception as exc:
                logger.warning("Failed to load superadmin push installations: %s", exc)
        for tok in existing_tokens:
            val = str(tok or "").strip()
            if val and val not in tokens:
                tokens.append(val)
        return tokens[:50]

    async def _recipients(self, event: str, settings: Dict[str, Any]) -> Dict[str, Any]:
        scope = EVENTS.get(event, {}).get("scope") or ""
        admins = await self.db.users.find(
            {"role": {"$in": ["superadmin", "admin"]}},
            {"_id": 0, "user_id": 1, "name": 1, "email": 1, "role": 1,
             "admin_scopes": 1, "push_tokens": 1},
        ).to_list(100)
        by_id = {a.get("user_id"): a for a in admins}
        by_email = {str(a.get("email") or "").strip().lower(): a for a in admins}
        emails: List[str] = []
        admin_tokens: List[str] = []
        superadmin_push_ids: List[str] = []
        chosen_ids: List[Any] = []

        configured = settings.get("recipients") or []
        if configured:
            # Routage fin décidé dans l'admin : qui reçoit quoi, par canal.
            for entry in configured:
                if event != "test" and not (entry.get("events") or {}).get(event, True):
                    continue
                admin = by_id.get(entry.get("user_id")) or by_email.get(entry.get("email"))
                if entry.get("email_enabled") and entry["email"] not in emails:
                    emails.append(entry["email"])
                if entry.get("push_enabled") and admin:
                    chosen_ids.append(admin.get("user_id"))
                    if (
                        admin.get("role") == "superadmin"
                        and admin.get("user_id")
                        and admin["user_id"] not in superadmin_push_ids
                    ):
                        superadmin_push_ids.append(admin["user_id"])
                    for token in admin.get("push_tokens") or []:
                        if token and token not in admin_tokens:
                            admin_tokens.append(token)
            tokens = await self._merge_superadmin_installation_tokens(superadmin_push_ids, admin_tokens)
            fallback = event == "signup" and not emails
            if fallback:
                emails.append(FALLBACK_SIGNUP_EMAIL)
            return {"emails": emails, "push_tokens": tokens, "admin_user_ids": chosen_ids,
                    "fallback_email_used": fallback}

        chosen = []
        for admin in admins:
            if admin.get("role") == "superadmin":
                chosen.append(admin)
            elif scope and scope in (admin.get("admin_scopes") or []):
                chosen.append(admin)
        for admin in chosen:
            email = str(admin.get("email") or "").strip().lower()
            if _EMAIL_RE.match(email) and email not in emails:
                emails.append(email)
            if (
                admin.get("role") == "superadmin"
                and admin.get("user_id")
                and admin["user_id"] not in superadmin_push_ids
            ):
                superadmin_push_ids.append(admin["user_id"])
            for token in admin.get("push_tokens") or []:
                if token and token not in admin_tokens:
                    admin_tokens.append(token)
        tokens = await self._merge_superadmin_installation_tokens(superadmin_push_ids, admin_tokens)
        for email in settings.get("extra_recipient_emails") or []:
            if email not in emails:
                emails.append(email)
        fallback = event == "signup" and not emails
        if fallback:
            emails.append(FALLBACK_SIGNUP_EMAIL)
        return {"emails": emails, "push_tokens": tokens,
                "admin_user_ids": [a.get("user_id") for a in chosen],
                "fallback_email_used": fallback}

    async def _journal(self, doc: Dict[str, Any]) -> None:
        try:
            await self.db.admin_alert_deliveries.insert_one(doc)
        except Exception as exc:  # doublon de clé = déjà journalisé
            logger.info("Admin alert journal skipped (%s): %s", doc.get("event"), exc)

    async def notify(
        self,
        event: str,
        title: str,
        body: str,
        *,
        dedupe_key: str,
        coalesce_key: Optional[str] = None,
        severity: str = "info",
        metadata: Optional[Dict[str, Any]] = None,
        force: bool = False,
    ) -> Dict[str, Any]:
        """Envoie une alerte admin, ou journalise pourquoi elle ne part pas."""
        now = self.clock()
        settings = await self.get_settings()
        base = {
            "_id": hashlib.sha256(f"admin-alert:{dedupe_key}".encode()).hexdigest(),
            "alert_id": f"alrt_{uuid.uuid4().hex[:12]}",
            "event": event,
            "title": title[:200],
            "body": body[:1000],
            "severity": severity,
            "metadata": metadata or {},
            "created_at": now,
        }
        existing = await self.db.admin_alert_deliveries.find_one({"_id": base["_id"]}, {"_id": 1})
        if existing:
            return {"status": "skipped", "reason": "duplicate"}

        def skipped(reason: str) -> Dict[str, Any]:
            return {"status": "skipped", "reason": reason}

        if not force:
            if not settings["enabled"]:
                await self._journal({**base, "status": "skipped", "reason": "alerts_disabled"})
                return skipped("alerts_disabled")
            if event in settings["events"] and not settings["events"][event]:
                await self._journal({**base, "status": "skipped", "reason": "event_disabled"})
                return skipped("event_disabled")
            # Regroupement : même conversation / même acteur, une alerte par fenêtre.
            window = int(settings.get("coalesce_minutes") or 0)
            if coalesce_key and window > 0:
                recent = await self.db.admin_alert_deliveries.find_one(
                    {"event": event, "coalesce_key": coalesce_key, "status": "sent",
                     "created_at": {"$gte": now - timedelta(minutes=window)}},
                    {"_id": 1},
                )
                if recent:
                    await self._journal({**base, "status": "skipped", "reason": "coalesced",
                                         "coalesce_key": coalesce_key})
                    return skipped("coalesced")
            cap = int(settings.get("hourly_cap_per_event") or 30)
            sent_hour = await self.db.admin_alert_deliveries.count_documents(
                {"event": event, "status": "sent", "created_at": {"$gte": now - timedelta(hours=1)}}
            )
            if sent_hour >= cap:
                await self._journal({**base, "status": "skipped", "reason": "hourly_cap",
                                     "coalesce_key": coalesce_key})
                return skipped("hourly_cap")

        recipients = await self._recipients(event, settings)
        channels: Dict[str, Any] = {}
        if settings["push_enabled"] or force:
            if recipients["push_tokens"]:
                ok, reason, attempts = False, None, 0
                for attempts in range(1, 4):
                    try:
                        result = await self.notifications.send_push_notification(
                            recipients["push_tokens"], f"Stockman · {title}", body[:240],
                            {"type": "admin_alert", "event": event,
                             "section": EVENTS.get(event, {}).get("section", "notifications")},
                        )
                        ok, reason = bool(result.get("ok")), result.get("reason")
                    except Exception as exc:
                        ok, reason = False, str(exc)[:200]
                    if ok or attempts == 3:
                        break
                    await asyncio.sleep(0.5 * attempts)
                channels["push"] = {"ok": ok, "reason": reason, "attempts": attempts,
                                    "tokens": len(recipients["push_tokens"])}
            else:
                channels["push"] = {"ok": False, "reason": "no_admin_push_token", "tokens": 0}
        if settings["email_enabled"] or force:
            if recipients["emails"]:
                alerts_from = getattr(self.notifications, "alerts_email_from", None)
                html_body = (
                    f"<p><strong>{html.escape(title)}</strong></p>"
                    f"<p>{html.escape(body)}</p>"
                    "<p>Ouvrez l'admin Stockman, centre de notifications, pour traiter.</p>"
                )
                ok, reason, attempts = False, None, 0
                for attempts in range(1, 4):
                    try:
                        result = await self.notifications.send_email_notification(
                            recipients["emails"], f"Stockman · {title}", html_body,
                            text_body=body, from_email=alerts_from,
                        )
                        ok = bool(result)
                        reason = None if ok else "send_failed"
                    except Exception as exc:
                        ok, reason = False, str(exc)[:200]
                    if ok or attempts == 3:
                        break
                    await asyncio.sleep(0.5 * attempts)
                channels["email"] = {"ok": ok, "reason": reason, "attempts": attempts,
                                     "recipients": len(recipients["emails"]),
                                     "from_email": alerts_from,
                                     "fallback_email_used": bool(recipients.get("fallback_email_used"))}
            else:
                channels["email"] = {"ok": False, "reason": "no_admin_email", "recipients": 0}

        sent = any(channel.get("ok") for channel in channels.values())
        doc = {**base, "status": "sent" if sent else "failed",
               "coalesce_key": coalesce_key, "channels": channels,
               "recipient_emails": recipients["emails"],
               "fallback_email_used": bool(recipients.get("fallback_email_used")),
               "admin_user_ids": recipients["admin_user_ids"]}
        if not sent:
            doc["reason"] = "all_channels_failed"
        await self._journal(doc)
        return {"status": doc["status"], "channels": channels,
                "recipients": recipients["emails"]}

    async def recent_deliveries(self, limit: int = 50) -> List[Dict[str, Any]]:
        rows = await self.db.admin_alert_deliveries.find({}, {"_id": 0}).sort(
            "created_at", -1).limit(max(1, min(limit, 200))).to_list(max(1, min(limit, 200)))
        return rows

    async def maybe_send_daily_digest(self, now: Optional[datetime] = None) -> Dict[str, Any]:
        """Résumé quotidien optionnel : une fois par jour, à l'heure réglée."""
        now = now or self.clock()
        settings = await self.get_settings()
        if not settings["enabled"] or not settings["daily_digest_enabled"]:
            return {"status": "skipped", "reason": "digest_disabled"}
        tz = ZoneInfo(settings["daily_digest_timezone"])
        local = now.astimezone(tz)
        today = local.date().isoformat()
        if settings.get("last_digest_date") == today:
            return {"status": "skipped", "reason": "already_sent_today"}
        if local.hour < int(settings["daily_digest_hour"]):
            return {"status": "skipped", "reason": "too_early"}
        since = now - timedelta(hours=24)
        rows = await self.db.admin_alert_deliveries.find(
            {"created_at": {"$gte": since}, "event": {"$ne": "daily_digest"}}, {"_id": 0}
        ).sort("created_at", -1).limit(500).to_list(500)
        counts: Dict[str, int] = {}
        for row in rows:
            if row.get("status") in {"sent", "skipped", "failed"}:
                counts[row.get("event") or "?"] = counts.get(row.get("event") or "?", 0) + 1
        lines = [f"{EVENTS.get(key, {}).get('label', key)} : {value}"
                 for key, value in sorted(counts.items(), key=lambda item: -item[1])]
        body = ("Dernières 24 h — " + (" ; ".join(lines) if lines else "aucun événement")
                + ". Détail dans l'admin, centre de notifications.")
        result = await self.notify(
            "test", "Résumé quotidien Stockman", body,
            dedupe_key=f"daily-digest:{today}", force=True,
            metadata={"digest_date": today, "counts": counts},
        )
        # Le résumé part même si les canaux échouent une fois : on ne le
        # renvoie pas en boucle toutes les heures, le journal garde la trace.
        settings["last_digest_date"] = today
        await self.db.app_settings.update_one(
            {"key": SETTINGS_KEY},
            {"$set": {"key": SETTINGS_KEY, "value": settings, "updated_at": now}},
            upsert=True,
        )
        return {"status": result.get("status"), "date": today, "counts": counts}

    async def ensure_indexes(self) -> None:
        try:
            await self.db.admin_alert_deliveries.create_index(
                [("event", 1), ("created_at", -1)])
            await self.db.admin_alert_deliveries.create_index(
                [("coalesce_key", 1), ("created_at", -1)])
        except Exception as exc:
            logger.warning("Admin alert indexes failed: %s", exc)
