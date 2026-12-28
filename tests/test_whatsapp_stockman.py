import asyncio
import copy
import hashlib
import hmac
import importlib.util
import os
import io
import shutil
import unittest
import wave
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "whatsapp_stockman", ROOT / "backend" / "whatsapp_stockman.py"
)
whatsapp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(whatsapp)


def _get(doc, path):
    current = doc
    for part in path.split("."):
        if not isinstance(current, dict) or part not in current:
            return None
        current = current[part]
    return current


def _matches(doc, query):
    for key, condition in query.items():
        value = _get(doc, key)
        if isinstance(condition, dict):
            for op, expected in condition.items():
                if op == "$gt" and not (value is not None and value > expected):
                    return False
                if op == "$gte" and not (value is not None and value >= expected):
                    return False
                if op == "$in" and value not in expected:
                    return False
                if op == "$ne" and value == expected:
                    return False
                if op == "$exists" and (value is not None) != bool(expected):
                    return False
        elif condition is None:
            if value is not None:
                return False
        elif value != condition:
            return False
    return True


def _set(doc, path, value):
    parts = path.split(".")
    for part in parts[:-1]:
        doc = doc.setdefault(part, {})
    doc[parts[-1]] = copy.deepcopy(value)


class Cursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, key, direction=1):
        self.docs.sort(key=lambda doc: doc.get(key) or datetime.min.replace(tzinfo=timezone.utc), reverse=direction < 0)
        return self

    def limit(self, count):
        self.docs = self.docs[:count]
        return self

    async def to_list(self, length=None):
        return self.docs[:length] if length else self.docs


class Collection:
    def __init__(self):
        self.docs = []

    async def insert_one(self, doc):
        if "_id" in doc and any(item.get("_id") == doc["_id"] for item in self.docs):
            raise RuntimeError("duplicate")
        self.docs.append(copy.deepcopy(doc))
        return SimpleNamespace(inserted_id=doc.get("_id"))

    async def find_one(self, query, projection=None):
        for doc in self.docs:
            if _matches(doc, query):
                result = copy.deepcopy(doc)
                if projection and projection.get("_id") == 0:
                    result.pop("_id", None)
                return result
        return None

    def find(self, query, projection=None):
        docs = []
        for doc in self.docs:
            if _matches(doc, query):
                result = copy.deepcopy(doc)
                if projection and projection.get("_id") == 0:
                    result.pop("_id", None)
                docs.append(result)
        return Cursor(docs)

    async def count_documents(self, query):
        return sum(1 for doc in self.docs if _matches(doc, query))

    async def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if _matches(doc, query):
                for key, value in (update.get("$set") or {}).items():
                    _set(doc, key, value)
                for key, value in (update.get("$inc") or {}).items():
                    _set(doc, key, (_get(doc, key) or 0) + value)
                return SimpleNamespace(matched_count=1, modified_count=1)
        if upsert:
            doc = {}
            for key, value in query.items():
                if not isinstance(value, dict):
                    _set(doc, key, value)
            for key, value in (update.get("$set") or {}).items():
                _set(doc, key, value)
            self.docs.append(doc)
            return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=doc.get("_id"))
        return SimpleNamespace(matched_count=0, modified_count=0)


class FakeDb:
    def __init__(self):
        self.users = Collection()
        self.whatsapp_settings = Collection()
        self.whatsapp_deliveries = Collection()
        self.whatsapp_conversations = Collection()
        self.whatsapp_messages = Collection()
        self.whatsapp_consent_events = Collection()
        self.whatsapp_media = Collection()
        self.whatsapp_customer_optouts = Collection()


class FakeResponse:
    status_code = 200
    content = b"contenu-media"
    headers = {"content-type": "audio/ogg"}

    def __init__(self, payload=None, status_code=200):
        self.payload = payload or {"messages": [{"id": "wamid.test"}]}
        self.status_code = status_code

    def json(self):
        return self.payload


class FakeClient:
    calls = []
    responses = []
    media_mime = "audio/ogg"

    def __init__(self, timeout=None):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, json=None, headers=None, data=None, files=None):
        self.calls.append((url, json, headers, data, files))
        if url.endswith("/media"):
            return FakeResponse({"id": "media-out"})
        if self.responses:
            return self.responses.pop(0)
        return FakeResponse()

    async def get(self, url, headers=None):
        self.calls.append((url, None, headers, None, None))
        if url.startswith("https://graph.facebook.com/"):
            return FakeResponse({
                "url": "https://lookaside.example/media",
                "mime_type": self.media_mime,
                "file_size": len(FakeResponse.content),
                "sha256": "abc",
            })
        return FakeResponse({})


class FakeGridFSStream:
    def __init__(self, content):
        self.content = content

    async def read(self):
        return self.content


class FakeGridFSBucket:
    def __init__(self):
        self.files = {}
        self.counter = 0

    async def upload_from_stream(self, filename, content, metadata=None):
        self.counter += 1
        # ObjectId-like 24 hex characters, compatible with bson.ObjectId.
        file_id = f"{self.counter:024x}"
        self.files[file_id] = content
        return file_id

    async def open_download_stream(self, file_id):
        return FakeGridFSStream(self.files[str(file_id)])


ENV = {
    "WHATSAPP_STOCKMAN_PHONE_NUMBER_ID": "123456",
    "WHATSAPP_STOCKMAN_ACCESS_TOKEN": "token-test",
    "WHATSAPP_STOCKMAN_APP_SECRET": "secret-test",
    "WHATSAPP_STOCKMAN_VERIFY_TOKEN": "verify-test",
}


class WhatsAppStockmanTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = mock.patch.dict(os.environ, ENV)
        self.env.start()
        FakeClient.calls = []
        FakeClient.responses = []
        FakeClient.media_mime = "audio/ogg"
        self.bucket = FakeGridFSBucket()
        self.db = FakeDb()
        self.user = {
            "user_id": "user_1",
            "name": "Awa",
            "email": "awa@example.com",
            "phone": "+221771234567",
            "created_at": datetime.now(timezone.utc),
        }
        await self.db.users.insert_one(self.user)
        self.service = whatsapp.WhatsAppStockmanService(
            self.db,
            deeplink_builder=lambda path, params: f"stockman:///{path}?action={params.get('action', '')}",
            signed_link_builder=lambda deeplink, purpose: "https://app.stockman.pro/api/open-app?t=signed-token",
            http_client_factory=FakeClient,
            media_bucket_factory=lambda: self.bucket,
        )

    async def asyncTearDown(self):
        self.env.stop()

    async def enable_and_consent(self):
        await self.service.update_settings({"enabled": True}, {"email": "admin@stockman.pro"})
        consent = await self.service.record_consent(
            self.user, accepted=True, source="mobile_register"
        )
        self.user["whatsapp_consent"] = consent

    async def test_switch_open_by_default_but_no_send_without_consent(self):
        # Aucun réglage persisté : interrupteur ouvert par défaut, seul le
        # consentement du commerçant bloque l'envoi.
        self.assertTrue((await self.service.get_settings())["enabled"])
        result = await self.service.send_template(self.user, "welcome", "account_created")
        self.assertEqual(result["reason"], "no_consent_or_phone")
        self.assertEqual(FakeClient.calls, [])

    async def test_legacy_closed_value_never_touched_by_admin_is_migrated_open(self):
        # Ancienne valeur fermée sans trace d'admin : pas une coupure volontaire.
        await self.db.whatsapp_settings.insert_one(
            {"_id": whatsapp.SETTINGS_ID, "enabled": False}
        )
        self.assertTrue((await self.service.get_settings())["enabled"])

    async def test_admin_can_cut_switch_and_cut_is_kept(self):
        await self.service.update_settings({"enabled": False}, {"email": "admin@stockman.pro"})
        self.assertFalse((await self.service.get_settings())["enabled"])
        result = await self.service.send_template(self.user, "welcome", "account_created")
        self.assertEqual(result["reason"], "whatsapp_disabled")
        self.assertEqual(FakeClient.calls, [])

    async def test_welcome_exact_wording_deeplink_and_no_duplicate(self):
        await self.enable_and_consent()
        result = await self.service.send_template(self.user, "welcome", "account_created")
        self.assertEqual(result["status"], "sent")
        payload = FakeClient.calls[0][1]
        self.assertEqual(payload["to"], "221771234567")
        self.assertEqual(payload["template"]["name"], "stockman_bienvenue_v2")
        button = next(c for c in payload["template"]["components"] if c["type"] == "button")
        self.assertEqual(button["parameters"][0]["text"], "signed-token")
        for phrase in ("collez une liste en texte", "fichier CSV ou Excel", "ancien logiciel"):
            self.assertIn(phrase, whatsapp.WELCOME_BODY)
        again = await self.service.send_template(self.user, "welcome", "account_created")
        self.assertEqual(again["reason"], "already_sent")
        self.assertEqual(len(FakeClient.calls), 1)

    async def test_parameter_mismatch_retries_without_button_and_logs_code(self):
        await self.enable_and_consent()
        FakeClient.responses = [
            FakeResponse({"error": {"code": 132000, "message": "params", "error_data": {"details": "button"}}} , status_code=400),
            FakeResponse(),
        ]
        with self.assertLogs("whatsapp_stockman", level="WARNING") as logs:
            result = await self.service.send_template(self.user, "welcome", "account_created")
        self.assertEqual(result["status"], "sent")
        self.assertEqual(len(FakeClient.calls), 2)
        self.assertEqual(FakeClient.calls[1][1]["template"]["components"], [{"type": "body", "parameters": [{"type": "text", "text": "Awa"}]}])
        self.assertTrue(any("code=132000" in line for line in logs.output))

    async def test_french_trunk_zero_is_normalized(self):
        self.assertEqual(whatsapp.normalize_phone("+330612345678"), "33612345678")
        self.assertEqual(whatsapp.normalize_phone("+221771234567"), "221771234567")
        self.assertEqual(whatsapp.normalize_phone("77 123 45 67", "SN"), "221771234567")
        self.assertEqual(whatsapp.normalize_phone("06 12 34 56 78", "FR"), "33612345678")

    async def test_local_phone_completed_from_account_country(self):
        self.assertEqual(
            whatsapp.normalize_phone("77 123 45 67", "SN"), "221771234567"
        )
        self.assertEqual(
            whatsapp.normalize_phone("+771234567", "SN"), "221771234567"
        )
        self.assertEqual(
            whatsapp.normalize_phone("06 12 34 56 78", "FR"), "33612345678"
        )
        self.assertEqual(
            whatsapp.normalize_phone("+0612345678", "FR"), "33612345678"
        )
        self.assertEqual(
            whatsapp.normalize_phone("0701234567", "CI"), "225701234567"
        )
        # Un vrai numéro étranger déjà international n'est pas réécrit.
        self.assertEqual(
            whatsapp.normalize_phone("+33612345678", "SN"), "33612345678"
        )

    async def test_welcome_sent_to_local_senegal_number(self):
        self.user.update({"phone": "77 123 45 67", "country_code": "SN"})
        consent = await self.service.record_consent(
            self.user, accepted=True, source="mobile_register_auto"
        )
        self.assertEqual(consent["phone"], "+221771234567")
        self.user["whatsapp_consent"] = consent
        result = await self.service.send_template(
            self.user, "welcome", "account_created"
        )
        self.assertEqual(result["status"], "sent")
        self.assertEqual(FakeClient.calls[0][1]["to"], "221771234567")

    async def test_failed_delivery_can_retry_immediately(self):
        await self.enable_and_consent()
        delivery_id = hashlib.sha256(
            b"whatsapp:welcome:account_created:user_1"
        ).hexdigest()
        await self.db.whatsapp_deliveries.insert_one({
            "_id": delivery_id,
            "status": "failed",
            "error": "Meta WhatsApp 400: 131042 payment",
            "created_at": datetime.now(timezone.utc),
            "updated_at": datetime.now(timezone.utc),
        })
        result = await self.service.send_template(self.user, "welcome", "account_created")
        self.assertEqual(result["status"], "sent")
        self.assertEqual(len(FakeClient.calls), 1)

    async def test_global_stop_blocks_welcome(self):
        await self.enable_and_consent()
        await self.db.whatsapp_customer_optouts.insert_one({"_id": "221771234567"})
        result = await self.service.send_template(self.user, "welcome", "account_created")
        self.assertEqual(result["reason"], "opted_out")
        self.assertEqual(FakeClient.calls, [])

    async def test_marketing_cap_is_three(self):
        await self.enable_and_consent()
        await self.service.update_settings(
            {"per_user_daily_cap": 10, "marketing_cap_per_user": 3},
            {"email": "admin@stockman.pro"},
        )
        for scenario, milestone in (
            ("welcome", "account_created"),
            ("add_first_products", "j2"),
            ("first_sale_reminder", "j5"),
        ):
            self.assertEqual(
                (await self.service.send_template(self.user, scenario, milestone))["status"],
                "sent",
            )
        blocked = await self.service.send_template(
            self.user, "first_sale_reminder", "j5-bis"
        )
        self.assertEqual(blocked["reason"], "marketing_cap_reached")

    async def test_webhook_help_stop_status_and_window_reply(self):
        await self.enable_and_consent()
        await self.service.send_template(self.user, "welcome", "account_created")
        now = int(datetime.now(timezone.utc).timestamp())
        payload = {
            "entry": [{
                "changes": [{
                    "value": {
                        "contacts": [{"wa_id": "221771234567", "profile": {"name": "Awa"}}],
                        "messages": [{
                            "id": "wamid.in1",
                            "from": "221771234567",
                            "timestamp": str(now),
                            "type": "text",
                            "text": {"body": "AIDE"},
                        }],
                        "statuses": [{"id": "wamid.test", "status": "read"}],
                    }
                }]
            }]
        }
        counts = await self.service.process_webhook(payload)
        self.assertEqual(counts["messages"], 1)
        detail = await self.service.conversation_detail("wa_221771234567")
        self.assertTrue(detail["window_open"])
        self.assertTrue(detail["conversation"]["needs_help"])
        self.assertEqual(detail["conversation"]["unread_count"], 1)
        outbound = [m for m in detail["messages"] if m["direction"] == "outbound"][0]
        self.assertEqual(outbound["status"], "read")

        message = await self.service.send_text(
            "wa_221771234567", "Bonjour, on vous guide pas à pas.", {"user_id": "admin_1", "name": "Admin"}
        )
        self.assertEqual(message["status"], "sent")

        stop_payload = copy.deepcopy(payload)
        stop_payload["entry"][0]["changes"][0]["value"]["messages"] = [{
            "id": "wamid.in2",
            "from": "221771234567",
            "timestamp": str(now),
            "type": "text",
            "text": {"body": "STOP"},
        }]
        stop_payload["entry"][0]["changes"][0]["value"]["statuses"] = []
        await self.service.process_webhook(stop_payload)
        stored = await self.db.users.find_one({"user_id": "user_1"})
        self.assertFalse(stored["whatsapp_consent"]["accepted"])
        self.assertIsNotNone(stored["whatsapp_consent"]["opted_out_at"])

    async def test_free_reply_refused_after_24h(self):
        await self.enable_and_consent()
        conversation = await self.service._upsert_conversation("221771234567", user_doc=self.user)
        await self.db.whatsapp_conversations.update_one(
            {"conversation_id": conversation["conversation_id"]},
            {"$set": {"window_expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}},
        )
        with self.assertRaises(whatsapp.WhatsAppWindowClosed):
            await self.service.send_text(
                conversation["conversation_id"], "Bonjour", {"user_id": "admin_1"}
            )

    async def test_inbound_voice_is_downloaded_stored_and_readable(self):
        await self.enable_and_consent()
        now = int(datetime.now(timezone.utc).timestamp())
        payload = {"entry": [{"changes": [{"value": {
            "contacts": [{"wa_id": "221771234567", "profile": {"name": "Awa"}}],
            "messages": [{
                "id": "wamid.voice", "from": "221771234567", "timestamp": str(now),
                "type": "audio",
                "audio": {"id": "media-in", "mime_type": "audio/ogg; codecs=opus", "voice": True},
            }],
        }}]}]}
        await self.service.process_webhook(payload)
        detail = await self.service.conversation_detail("wa_221771234567")
        message = detail["messages"][0]
        self.assertEqual(message["body"], "[note vocale]")
        self.assertTrue(message["media"]["voice"])
        self.assertEqual(message["media"]["status"], "stored")
        stored = await self.service.get_stored_media(message["media"]["storage_id"])
        self.assertEqual(stored[1], b"contenu-media")
        self.assertEqual(stored[0]["mime_type"], "audio/ogg")

    async def test_admin_sends_image_and_document_in_window(self):
        await self.enable_and_consent()
        conversation = await self.service._upsert_conversation("221771234567", user_doc=self.user)
        await self.db.whatsapp_conversations.update_one(
            {"conversation_id": conversation["conversation_id"]},
            {"$set": {"window_expires_at": datetime.now(timezone.utc) + timedelta(hours=2)}},
        )
        image = await self.service.send_media(
            conversation["conversation_id"], b"image-bytes",
            filename="photo.png", mime_type="image/png", caption="Voici la photo",
            admin={"user_id": "admin_1", "name": "Admin"},
        )
        self.assertEqual(image["type"], "image")
        self.assertEqual(image["status"], "sent")
        self.assertEqual(image["media"]["wa_media_id"], "media-out")
        payloads = [call[1] for call in FakeClient.calls if call[1]]
        self.assertEqual(payloads[-1]["image"], {"id": "media-out", "caption": "Voici la photo"})

        document = await self.service.send_media(
            conversation["conversation_id"], b"%PDF-test",
            filename="facture.pdf", mime_type="application/pdf",
            admin={"user_id": "admin_1", "name": "Admin"},
        )
        self.assertEqual(document["type"], "document")
        payloads = [call[1] for call in FakeClient.calls if call[1]]
        self.assertEqual(payloads[-1]["document"]["filename"], "facture.pdf")

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg absent")
    async def test_browser_wav_voice_is_converted_to_ogg(self):
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(8000)
            wav.writeframes(b"\x00\x00" * 800)
        content, filename, mime = await self.service._prepare_outbound_audio(
            buffer.getvalue(), "note-vocale.wav", "audio/wav"
        )
        self.assertEqual(filename, "note-vocale.ogg")
        self.assertEqual(mime, "audio/ogg")
        self.assertTrue(content.startswith(b"OggS"))

    async def test_template_language_mismatch_retries_regional_code(self):
        # Meta 132001 : modèle approuvé en fr_FR alors que le code envoie fr.
        FakeClient.responses = [
            FakeResponse({"error": {"code": 132001, "message": "template does not exist"}}, status_code=400),
            FakeResponse(),
        ]
        payload = {
            "messaging_product": "whatsapp",
            "to": "221771234567",
            "type": "template",
            "template": {"name": "stockman_bienvenue_v1", "language": {"code": "fr"}},
        }
        result = await self.service._post_message(payload)
        self.assertEqual(result["messages"][0]["id"], "wamid.test")
        sent = [call[1] for call in FakeClient.calls if call[1]]
        self.assertEqual([item["template"]["language"]["code"] for item in sent], ["fr", "fr_FR"])

    def test_dockerfile_installs_ffmpeg_for_browser_voice_notes(self):
        dockerfile = (ROOT / "backend" / "Dockerfile").read_text()
        self.assertIn("ffmpeg", dockerfile)

    async def test_media_limits_and_formats_are_refused(self):
        with self.assertRaises(ValueError):
            whatsapp.classify_media("application/zip", "archive.zip")
        kind, mime, maximum = whatsapp.classify_media("image/png", "photo.png")
        self.assertEqual((kind, mime, maximum), ("image", "image/png", whatsapp.MAX_IMAGE_BYTES))
        self.assertEqual(whatsapp.safe_media_filename("../../facture finale.pdf", "application/pdf"), "facture-finale.pdf")

    def test_signature_and_templates_catalog(self):
        body = b'{"entry":[]}'
        signature = "sha256=" + hmac.new(b"secret-test", body, hashlib.sha256).hexdigest()
        self.assertTrue(whatsapp.verify_webhook_signature(body, signature, "secret-test"))
        self.assertFalse(whatsapp.verify_webhook_signature(body, "sha256=faux", "secret-test"))
        catalog_items = whatsapp.template_catalog()
        catalog = {item["scenario"]: item for item in catalog_items if item["language"] == "fr"}
        self.assertEqual(
            set(catalog),
            {
                "welcome", "verification_reminder", "add_first_products", "first_sale_reminder",
                "first_sale_done", "welcome_restaurant", "verification_reminder_restaurant",
                "add_first_dishes", "first_order_reminder", "first_order_done",
                "welcome_bakery", "verification_reminder_bakery", "add_first_bakery_products",
                "first_bakery_sale_reminder", "first_bakery_sale_done", "welcome_supplier", "verification_reminder_supplier", "publish_supplier_catalog",
                "first_supplier_order_reminder", "first_supplier_order_done", "support_reopen",
                "denkma_order_received", "denkma_delivery_update",
                "relance_support", "relance_verification", "relance_produits",
                "relance_premiere_vente", "relance_boutique_en_ligne", "relance_livraison",
                "relance_paiement_en_ligne", "relance_inactivite", "relance_avis", "relance_aide",
            },
        )
        self.assertEqual(catalog["welcome"]["category"], "marketing")
        self.assertIn("api/open-app?t={{1}}", catalog["welcome"]["button_url_base"])
        for scenario in (
            "welcome_restaurant", "verification_reminder_restaurant", "add_first_dishes",
            "first_order_reminder", "first_order_done",
        ):
            body = catalog[scenario]["body"].lower()
            self.assertNotIn("produit", body, scenario)
            self.assertNotIn("boutique", body, scenario)
        self.assertIn("carte", catalog["add_first_dishes"]["body"])
        self.assertIn("première commande", catalog["first_order_reminder"]["body"])
        self.assertTrue(
            {"welcome_restaurant", "add_first_dishes", "first_order_reminder"}
            <= whatsapp.MARKETING_SCENARIOS
        )
        # Matrice : 21 scénarios commerçant + 2 scénarios client Denkma
        # + 10 relances manuelles admin, fr + en.
        self.assertEqual(len(catalog_items), 66)
        self.assertEqual(
            {(item["account_type"], item["language"]) for item in catalog_items},
            {(kind, lang) for kind in ("shop", "restaurant", "bakery", "supplier", "all", "customer") for lang in ("fr", "en")},
        )
        self.assertIn("viennoiseries", catalog["welcome_bakery"]["body"])
        supplier_body = catalog["welcome_supplier"]["body"]
        self.assertIn("Vendez vos produits aux commerçants", supplier_body)
        self.assertIn("catalogue", supplier_body)
        self.assertIn("commandes", supplier_body)
        self.assertIn("visible", catalog["publish_supplier_catalog"]["body"])
        self.assertIn("première commande de commerçant", catalog["first_supplier_order_done"]["body"])
        # Bascule du 28 décembre 2026 : seuls les modèles v2 vérifiés actifs
        # en Utilitaire chez Meta, en FR et EN, deviennent les noms par défaut.
        expected_utility_v2 = {
            "first_sale_done": (
                "stockman_premiere_vente_faite_v2",
                "Bonjour {{1}}, votre première vente a été enregistrée dans Stockman. Touchez Voir la vente pour consulter son détail. Répondez STOP pour arrêter.",
                "Voir la vente",
                "Hello {{1}}, your first sale has been recorded in Stockman. Tap View sale to see its details. Reply STOP to stop.",
                "View sale",
            ),
            "first_order_done": (
                "stockman_premiere_commande_faite_v2",
                "Bonjour {{1}}, votre première commande a été enregistrée dans Stockman. Touchez Voir la commande pour consulter son détail. Répondez STOP pour arrêter.",
                "Voir la commande",
                "Hello {{1}}, your first order has been recorded in Stockman. Tap View order to see its details. Reply STOP to stop.",
                "View order",
            ),
            "first_supplier_order_done": (
                "stockman_premiere_commande_fournisseur_faite_v2",
                "Bonjour {{1}}, une première commande de commerçant a été reçue dans Stockman. Touchez Voir la commande pour la consulter et la traiter. Répondez STOP pour arrêter.",
                "Voir la commande",
                "Hello {{1}}, a first merchant order has been received in Stockman. Tap View order to review and process it. Reply STOP to stop.",
                "View order",
            ),
        }
        catalog_by_language = {
            (item["scenario"], item["language"]): item for item in catalog_items
        }
        for scenario, (name, body_fr, button_fr, body_en, button_en) in expected_utility_v2.items():
            for language, body, button in (
                ("fr", body_fr, button_fr),
                ("en", body_en, button_en),
            ):
                item = catalog_by_language[(scenario, language)]
                self.assertEqual(whatsapp.TEMPLATES[scenario]["default_name"], name, (scenario, language))
                self.assertEqual(item["category"], "utility", (scenario, language))
                self.assertEqual(item["body"], body, (scenario, language))
                self.assertEqual(item["button_label"], button, (scenario, language))
        # Boulangerie : le FR v2 est Marketing chez Meta, donc aucun basculement
        # tant que le code partage un seul nom entre FR et EN.
        self.assertEqual(
            whatsapp.TEMPLATES["first_bakery_sale_done"]["default_name"],
            "stockman_premiere_vente_boulangerie_faite_v1",
        )
        english = whatsapp.template_spec("welcome_supplier", {"language": "en-US"})
        self.assertEqual(english["language"], "en")
        self.assertIn("Sell your products to merchants", english["body"])
        self.assertEqual(whatsapp.template_spec("welcome", {"language": "wo"})["language"], "fr")


class ReopenTemplateChoiceTests(unittest.TestCase):
    def test_situations_adapted_to_account_and_preview(self):
        shop = whatsapp.reopen_templates({"name": "Awa", "business_type": "epicerie"})
        self.assertEqual([x["scenario"] for x in shop[:10]], [
            "relance_support", "relance_verification", "relance_produits",
            "relance_premiere_vente", "relance_boutique_en_ligne", "relance_livraison",
            "relance_paiement_en_ligne", "relance_inactivite", "relance_avis", "relance_aide",
        ])
        self.assertTrue(all(x["manual"] and x["button_label"] and x["deeplink_path"] for x in shop[:10]))
        self.assertEqual(shop[4]["deeplink_path"], "ecommerce")
        self.assertIn("Bonjour Awa", shop[1]["body"])
        restaurant = whatsapp.reopen_templates({"name": "Moussa", "business_type": "restaurant"})
        self.assertIn("add_first_dishes", [x["scenario"] for x in restaurant])
        self.assertNotIn("add_first_products", [x["scenario"] for x in restaurant])
        supplier = whatsapp.reopen_templates({"name": "Fatou", "role": "supplier"})
        self.assertIn("publish_supplier_catalog", [x["scenario"] for x in supplier])

    def test_manual_relance_english_catalog(self):
        catalog = {(x["scenario"], x["language"]): x for x in whatsapp.template_catalog()}
        for scenario in ("relance_boutique_en_ligne", "relance_livraison", "relance_paiement_en_ligne"):
            self.assertTrue(catalog[(scenario, "fr")]["button_label"])
            self.assertTrue(catalog[(scenario, "en")]["button_label"])
            self.assertIn("STOP", catalog[(scenario, "en")]["body"])

    def test_rejected_bakery_english_not_proposed(self):
        items = whatsapp.reopen_templates(
            {"name": "Anna", "business_type": "bakery", "language": "en"}
        )
        self.assertNotIn("verification_reminder_bakery", [x["scenario"] for x in items])


if __name__ == "__main__":
    unittest.main()


class WhatsAppWiringTests(unittest.TestCase):
    def setUp(self):
        self.server = (ROOT / "backend" / "server.py").read_text(encoding="utf-8-sig")
        self.admin_access = (ROOT / "backend" / "admin_access.py").read_text(encoding="utf-8-sig")

    def test_routes_and_hooks_are_wired(self):
        for fragment in (
            '@api_router.get("/whatsapp/consent")',
            '@api_router.put("/whatsapp/consent")',
            '@api_router.get("/webhooks/whatsapp-stockman")',
            '@api_router.post("/webhooks/whatsapp-stockman")',
            '@admin_router.get("/whatsapp/status")',
            '@admin_router.put("/whatsapp/settings")',
            '@admin_router.get("/whatsapp/conversations")',
            '@admin_router.post("/whatsapp/conversations/{conversation_id}/reply-media")',
            '@admin_router.get("/whatsapp/media/{storage_id}")',
            'schedule_welcome_whatsapp(user_doc)',
            '"publish_supplier_catalog" if supplier',
            '"first_supplier_order_reminder" if supplier',
            '"welcome_supplier" if profile == "supplier"',
            '"first_bakery_sale_done" if profile == "bakery"',
            'whatsapp_consent: bool = False',
            'send_welcome_whatsapp_once(dict(user_doc))',
            'send_activation_whatsapp(user_doc, target)',
            'schedule_first_sale_whatsapp(owner_id)',
            'schedule_first_supplier_order_whatsapp(supplier_user_id)',
            'send_supplier_activation_whatsapp(now)',
        ):
            self.assertIn(fragment, self.server)

    def test_support_scope_conversations_superadmin_settings(self):
        self.assertIn('r"^/admin/whatsapp/settings$"', self.admin_access)
        self.assertIn('r"^/admin/whatsapp(/|$)"', self.admin_access)

    def test_no_checkbox_auto_whatsapp_at_signup_optout_in_settings(self):
        register = (ROOT / "frontend" / "app" / "(auth)" / "register.tsx").read_text(encoding="utf-8-sig")
        signup = (ROOT / "web-app" / "src" / "components" / "EnterpriseSignupModal.tsx").read_text(encoding="utf-8")
        self.assertNotIn("whatsappConsent", register)
        self.assertNotIn("whatsapp_consent", signup)
        self.assertIn("STOP à tout moment", register)
        self.assertIn("STOP à tout moment", signup)
        self.assertIn("_register_auto", self.server)
        mobile_card = (ROOT / "frontend" / "components" / "WhatsAppConsentCard.tsx").read_text(encoding="utf-8")
        web_panel = (ROOT / "web-app" / "src" / "components" / "WhatsAppConsentPanel.tsx").read_text(encoding="utf-8")
        for surface in (mobile_card, web_panel):
            self.assertIn("useState(false)", surface)
            self.assertIn("STOP à tout moment", surface)
            self.assertIn("whatsappConsent.get()", surface)
            self.assertIn("whatsappConsent.update(", surface)
        mobile_settings = (ROOT / "frontend" / "app" / "(tabs)" / "settings.tsx").read_text(encoding="utf-8-sig")
        web_settings = (ROOT / "web-app" / "src" / "components" / "SettingsWorkspace.tsx").read_text(encoding="utf-8")
        self.assertIn("<WhatsAppConsentCard />", mobile_settings)
        self.assertIn("<WhatsAppConsentPanel />", web_settings)
        # Opt-in réglages : bienvenue programmée une seule fois côté serveur.
        self.assertIn("schedule_welcome_whatsapp(user_doc)", self.server)
