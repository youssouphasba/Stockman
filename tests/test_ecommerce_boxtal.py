import asyncio
import base64
import hashlib
import hmac
import json
import os
import sys
import unittest
import unittest.mock
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import ecommerce_boxtal  # noqa: E402
import ecommerce_payment  # noqa: E402
from ecommerce_boxtal import BoxtalError, EcommerceBoxtalService, SecretBox, verify_signature  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402


def run(coro):
    return asyncio.run(coro)


class Clock:
    def __init__(self):
        self.now = datetime(2026, 12, 17, 22, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.now


class FakeBoxtal:
    """API Boxtal simulée : mêmes formes de réponses, sans réseau."""

    def __init__(self):
        self.calls = []
        self.fail = {}
        self.shipments = {}
        self.counter = 0
        self.label_ready = True
        self.tracking_status = "IN_TRANSIT"
        self.create_response = None

    def _guard(self, name):
        self.calls.append(name)
        if name in self.fail:
            raise self.fail[name]

    async def content_categories(self, access_key, secret_key, environment):
        self._guard("content_categories")
        if access_key != "cle-acces-1234":
            raise BoxtalError(401, "boxtal_disconnected", "Clés refusées.")
        return {"contentCategories": [{"code": "CAT1", "label": "Vêtements"}, {"code": "CAT2", "label": "Livres"}]}

    async def register_webhook(self, access_key, secret_key, environment, url, secret, events):
        self._guard("register_webhook")
        self.webhook_url, self.webhook_secret, self.webhook_events = url, secret, events
        return {"id": "hook-1"}

    async def create_shipping_order(self, access_key, secret_key, environment, payload):
        self._guard("create_shipping_order")
        self.counter += 1
        boxtal_id = f"bxt-{self.counter}"
        self.shipments[boxtal_id] = payload
        if self.create_response is not None:
            return self.create_response
        # Forme réelle Boxtal : content, prix sous deliveryPriceExclTax.value.
        return {"content": {
            "id": boxtal_id,
            "status": "CREATED",
            "deliveryPriceExclTax": {"value": 6.42, "currency": "EUR"},
            "shipment": {"externalId": payload["shipment"]["externalId"]},
        }}

    async def shipping_order(self, access_key, secret_key, environment, boxtal_order_id):
        self._guard("shipping_order")
        return {"content": {
            "id": boxtal_order_id,
            "status": self.tracking_status,
            "deliveryPriceExclTax": {"value": 6.42, "currency": "EUR"},
        }}

    async def cancel_shipping_order(self, access_key, secret_key, environment, boxtal_order_id):
        self._guard("cancel_shipping_order")
        return {"content": {"id": boxtal_order_id, "status": "CANCELLED"}}

    async def shipping_document(self, access_key, secret_key, environment, boxtal_order_id, label_type=None):
        self._guard("shipping_document")
        if not self.label_ready:
            raise BoxtalError(404, "boxtal_not_found", "Document pas encore prêt.")
        # Forme réelle : content[], l'étiquette au format demandé doit être
        # choisie même si un autre document arrive en premier.
        return {"content": [
            {"type": "CUSTOMS", "format": "PDF_A4", "url": "https://labels.example/autre.pdf"},
            {"type": "LABEL", "format": label_type or "PDF_A4",
             "url": f"https://labels.example/{boxtal_order_id}.pdf"},
        ]}

    async def tracking(self, access_key, secret_key, environment, boxtal_order_id):
        self._guard("tracking")
        # Forme réelle : content[] avec trackingNumber, packageTrackingUrl, history[].
        return {"content": [{
            "trackingNumber": "TRK1",
            "packageTrackingUrl": "https://suivi.example/TRK1",
            "history": [{"status": "CREATED"}, {"status": self.tracking_status}],
        }]}

    async def parcel_points(self, access_key, secret_key, environment, params):
        self._guard("parcel_points")
        self.parcel_params = params
        # Forme réelle de la réponse Boxtal : content, puis parcelPoint et
        # son adresse sous location, rue avec numéro.
        return {"content": [{
            "distanceFromSearchLocation": 350,
            "parcelPoint": {
                "code": "PP-42", "name": "Tabac de la Gare",
                "compatibleNetworks": ["MONR_NETWORK"],
                "location": {"street": "3 avenue de la Gare", "postalCode": params["postalCode"],
                             "city": params["city"], "countryIsoCode": "FR"},
            },
        }]}


SENDER = {
    "first_name": "Marie", "last_name": "Dupont", "company": "Boutique Marie",
    "email": "marie@example.fr", "phone": "0612345678", "street": "rue des Lilas",
    "number": "12", "postal_code": "75011", "city": "Paris", "country": "FR",
}
PARCEL = {"weight_kg": 0.8, "length_cm": 30, "width_cm": 20, "height_cm": 10, "content_category": "CAT1"}
GRIDS = {
    "relay": [{"max_weight_kg": 1, "price": 4.90}, {"max_weight_kg": 5, "price": 7.90}],
    "home": [{"max_weight_kg": 1, "price": 6.90}, {"max_weight_kg": 5, "price": 9.90}],
}
ADDRESS = {
    "first_name": "Jean", "last_name": "Martin", "street": "rue Victor Hugo", "number": "5",
    "postal_code": "69002", "city": "Lyon", "country": "FR", "phone": "0698765432",
    "email": "jean@example.fr",
}


class BoxtalServiceTest(unittest.TestCase):
    def setUp(self):
        self.env = unittest.mock.patch.dict(os.environ, {"BOXTAL_ENABLED": "1", "JWT_SECRET": "secret-serveur"})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.db = FakeDatabase()
        self.api = FakeBoxtal()
        self.delivered = []

        async def on_delivered(order):
            self.delivered.append(order["order_id"])

        self.service = EcommerceBoxtalService(
            self.db, web_base_url="https://stockman.example", api=self.api,
            box_factory=lambda: SecretBox("secret-serveur"), clock=Clock(), on_delivered=on_delivered,
        )
        self.account = {
            "account_id": "acct_1", "owner_user_id": "user_1", "country_code": "FR",
            "currency": "EUR", "ecommerce_slug": "boutique-marie", "ecommerce_enabled": True,
        }
        run(self.db.business_accounts.insert_one(dict(self.account)))

    def fresh_account(self):
        return run(self.db.business_accounts.find_one({"account_id": "acct_1"}, {"_id": 0}))

    def connect(self):
        return run(self.service.connect(self.fresh_account(), "cle-acces-1234", "cle-secrete-5678", "sandbox"))

    def configure(self, **overrides):
        settings = {
            "enabled": True, "sender": dict(SENDER), "parcel": dict(PARCEL),
            "offers": ["MONR-CpourToi", "POFR-ColissimoAccess"], "grids": GRIDS,
            "free_shipping_threshold": 60, "label_type": "PDF_10x15",
        }
        settings.update(overrides)
        return run(self.service.update_settings(self.fresh_account(), settings))

    def ready(self):
        self.connect()
        self.configure()
        return self.fresh_account()

    def make_order(self, account, choice=None, total=40.0, status="confirmed"):
        choice = choice or {"offer_code": "POFR-ColissimoAccess", "mode": "home", "address": dict(ADDRESS), "parcel_point": None}
        delivery = self.service.checkout_delivery(account, choice, total)
        order = {
            "order_id": "eord_abc123", "order_number": "WEB-1", "account_id": "acct_1",
            "user_id": "user_1", "status": status, "delivery": delivery,
            "delivery_fee": delivery["fee"], "total_amount": total,
            "amount_due": round(total + delivery["fee"], 2),
        }
        run(self.db.ecommerce_orders.insert_one(dict(order)))
        return order

    def fresh_order(self):
        return run(self.db.ecommerce_orders.find_one({"order_id": "eord_abc123"}, {"_id": 0}))

    # --- Flag et éligibilité -----------------------------------------------------

    def test_flag_ferme_par_defaut_status_lisible(self):
        with unittest.mock.patch.dict(os.environ, {"BOXTAL_ENABLED": ""}):
            status = self.service.status(self.account)
        self.assertFalse(status["platform_enabled"])
        self.assertFalse(status["available"])
        self.assertTrue(status["eligible"])
        self.assertEqual(status["reason_code"], "platform_disabled")
        self.assertEqual(len(status["offers_catalog"]), len(ecommerce_boxtal.OFFERS_CATALOG))
        self.assertIn("connection", status["missing"])

    def test_flag_ferme_reglages_preparables_mais_rien_propose(self):
        self.ready()
        with unittest.mock.patch.dict(os.environ, {"BOXTAL_ENABLED": ""}):
            account = self.fresh_account()
            self.assertFalse(self.service.offered(account))
            self.assertEqual(self.service.public_options(account)["available"], False)
            status = run(self.service.disconnect(account))
            self.assertFalse(status["connected"])

    # --- Mode pilote sandbox (interrupteur global fermé) -------------------------------------

    def test_pilote_sandbox_superadmin_connecte_et_propose(self):
        with unittest.mock.patch.dict(os.environ, {"BOXTAL_ENABLED": ""}):
            status = self.service.status(self.account, actor_role="superadmin")
            self.assertFalse(status["platform_enabled"])
            self.assertTrue(status["sandbox_pilot"])
            self.assertTrue(status["available"])
            self.assertEqual(status["reason_code"], "not_connected")
            connected = run(self.service.connect(
                self.fresh_account(), "cle-acces-1234", "cle-secrete-5678", "sandbox", "superadmin"))
            self.assertTrue(connected["connected"])
            self.assertTrue(connected["sandbox_pilot"])
            self.assertEqual(connected["environment"], "sandbox")
            self.configure()
            account = self.fresh_account()
            self.assertTrue(self.service.offered(account))
            self.assertTrue(self.service.public_options(account)["available"])
            order = self.make_order(account)
            shipped = run(self.service.ship(account, order, {}))
            self.assertEqual(shipped["boxtal_order_id"], "bxt-1")
            categories = run(self.service.content_categories(account))
            self.assertEqual(categories["categories"][0]["code"], "CAT1")

    def test_pilote_sandbox_cles_production_refusees_sans_appel(self):
        with unittest.mock.patch.dict(os.environ, {"BOXTAL_ENABLED": ""}):
            with self.assertRaises(BoxtalError) as raised:
                run(self.service.connect(
                    self.fresh_account(), "cle-acces-1234", "cle-secrete-5678", "production", "superadmin"))
            self.assertEqual(raised.exception.code, "boxtal_sandbox_pilot_only")
            self.assertEqual(self.api.calls, [])
            self.assertFalse(self.service.status(self.fresh_account(), actor_role="superadmin")["connected"])

    def test_pilote_sandbox_autre_commercant_refuse(self):
        with unittest.mock.patch.dict(os.environ, {"BOXTAL_ENABLED": ""}):
            status = self.service.status(self.account, actor_role="shopkeeper")
            self.assertFalse(status["sandbox_pilot"])
            self.assertFalse(status["available"])
            self.assertEqual(status["reason_code"], "platform_disabled")
            with self.assertRaises(BoxtalError) as raised:
                run(self.service.connect(
                    self.fresh_account(), "cle-acces-1234", "cle-secrete-5678", "sandbox", "shopkeeper"))
            self.assertEqual(raised.exception.code, "boxtal_disabled")
            self.assertEqual(self.api.calls, [])

    def test_pilote_sandbox_liste_blanche_serveur(self):
        with unittest.mock.patch.dict(os.environ, {
            "BOXTAL_ENABLED": "", "BOXTAL_SANDBOX_PILOT_ACCOUNT_IDS": "acct_1",
        }):
            connected = run(self.service.connect(
                self.fresh_account(), "cle-acces-1234", "cle-secrete-5678", "sandbox"))
            self.assertTrue(connected["sandbox_pilot"])

    def test_pilote_sandbox_autorise_depuis_admin_compte_boutique(self):
        # Boutique test connectée avec son compte propriétaire (shopkeeper),
        # pilote autorisé depuis l'admin sur la fiche du compte : l'écran ne
        # doit plus afficher « bientôt disponible ».
        account = self.fresh_account()
        account["ecommerce_boxtal"] = {"sandbox_pilot_allowed": True}
        with unittest.mock.patch.dict(os.environ, {"BOXTAL_ENABLED": ""}):
            status = self.service.status(account, actor_role="shopkeeper")
            self.assertTrue(status["sandbox_pilot"])
            self.assertTrue(status["available"])
            self.assertEqual(status["reason_code"], "not_connected")
            connected = run(self.service.connect(
                account, "cle-acces-1234", "cle-secrete-5678", "sandbox", "shopkeeper"))
            self.assertTrue(connected["connected"])
            self.assertTrue(connected["sandbox_pilot"])
            with self.assertRaises(BoxtalError) as raised:
                run(self.service.connect(
                    self.fresh_account(), "cle-acces-1234", "cle-secrete-5678", "production", "shopkeeper"))
            self.assertEqual(raised.exception.code, "boxtal_sandbox_pilot_only")

    def test_flag_ferme_cles_production_connectees_aucun_appel(self):
        # Connecté en production interrupteur ouvert, puis fermeture : plus
        # aucun appel Boxtal, ni étiquette ni webhook traité.
        run(self.service.connect(self.fresh_account(), "cle-acces-1234", "cle-secrete-5678", "production"))
        self.configure()
        account = self.fresh_account()
        order = self.make_order(account)
        hook_id, secret = self.hook()
        raw, signature = self.signed(secret, {
            "id": "evt-pilote", "type": "TRACKING_CHANGED",
            "data": {"externalId": "eord_abc123", "status": "DELIVERED"},
        })
        with unittest.mock.patch.dict(os.environ, {"BOXTAL_ENABLED": ""}):
            self.assertFalse(self.service.offered(account))
            with self.assertRaises(BoxtalError) as raised:
                run(self.service.ship(account, order, {}))
            self.assertEqual(raised.exception.code, "boxtal_disabled")
            self.assertEqual(run(self.service.handle_event(hook_id, signature, raw)), {"handled": False})
        self.assertNotIn("create_shipping_order", self.api.calls)

    def test_non_eligible_hors_france_euro(self):
        account = {**self.account, "country_code": "SN", "currency": "XOF"}
        status = self.service.status(account)
        self.assertFalse(status["eligible"])
        self.assertEqual(status["reason_code"], "country_currency_not_eligible")
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.connect(account, "cle-acces-1234", "cle-secrete-5678", "production"))
        self.assertEqual(raised.exception.status, 403)

    # --- Connexion et chiffrement ---------------------------------------------------

    def test_connect_chiffre_les_cles_et_ne_les_renvoie_jamais(self):
        status = self.connect()
        self.assertTrue(status["connected"])
        self.assertEqual(status["key_hint"], "1234")
        self.assertEqual(status["environment"], "sandbox")
        self.assertTrue(status["webhook_registered"])
        self.assertEqual(self.api.webhook_events, ["DOCUMENT_CREATED", "TRACKING_CHANGED"])
        self.assertIn("/api/public/ecommerce/boxtal/events/", self.api.webhook_url)
        serialized = json.dumps(status, default=str)
        self.assertNotIn("cle-acces-1234", serialized)
        self.assertNotIn("cle-secrete-5678", serialized)
        stored = self.fresh_account()["ecommerce_boxtal"]
        self.assertNotIn("cle-acces-1234", stored["access_key"])
        self.assertNotIn("cle-secrete-5678", stored["secret_key"])
        self.assertNotIn(self.api.webhook_secret, stored["webhook_secret"])
        box = SecretBox("secret-serveur")
        self.assertEqual(box.open(stored["access_key"]), "cle-acces-1234")

    def test_connect_cles_refusees_rien_n_est_garde(self):
        with self.assertRaises(BoxtalError):
            run(self.service.connect(self.fresh_account(), "mauvaise-cle", "x", "production"))
        self.assertFalse(self.service.status(self.fresh_account())["connected"])

    def test_connect_webhook_en_echec_ne_bloque_pas(self):
        self.api.fail["register_webhook"] = BoxtalError(502, "boxtal_error", "Échec.")
        status = self.connect()
        self.assertTrue(status["connected"])
        self.assertFalse(status["webhook_registered"])

    def test_disconnect_efface_les_cles_garde_les_reglages(self):
        self.ready()
        status = run(self.service.disconnect(self.fresh_account()))
        self.assertFalse(status["connected"])
        self.assertFalse(status["enabled"])
        self.assertEqual(status["sender"]["city"], "Paris")
        self.assertEqual(status["offers"], ["MONR-CpourToi", "POFR-ColissimoAccess"])
        stored = self.fresh_account()["ecommerce_boxtal"]
        self.assertNotIn("access_key", stored)
        self.assertNotIn("webhook_secret", stored)

    def test_content_categories(self):
        self.connect()
        result = run(self.service.content_categories(self.fresh_account()))
        self.assertEqual(result["categories"][0], {"code": "CAT1", "label": "Vêtements"})

    # --- Réglages ---------------------------------------------------------------------

    def test_settings_validation(self):
        self.connect()
        bad_grids = {"relay": [{"max_weight_kg": 5, "price": 7.9}, {"max_weight_kg": 1, "price": 4.9}], "home": GRIDS["home"]}
        with self.assertRaises(BoxtalError):
            self.configure(grids=bad_grids)
        with self.assertRaises(BoxtalError):
            self.configure(grids={"relay": [{"max_weight_kg": 1, "price": -1}], "home": GRIDS["home"]})
        with self.assertRaises(BoxtalError):
            self.configure(offers=[])
        with self.assertRaises(BoxtalError):
            self.configure(sender={**SENDER, "city": ""})
        with self.assertRaises(BoxtalError):
            self.configure(offers=["INCONNUE-1"])
        with self.assertRaises(BoxtalError):
            self.configure(free_shipping_threshold=-5)
        status = self.configure()
        self.assertTrue(status["setup_complete"])
        self.assertEqual(status["reason_code"], "active")
        self.assertTrue(self.service.offered(self.fresh_account()))

    def test_settings_active_sans_connexion_refuse(self):
        with self.assertRaises(BoxtalError) as raised:
            self.configure()
        self.assertEqual(raised.exception.code, "boxtal_not_connected")

    # --- Vitrine et commande -------------------------------------------------------------

    def test_options_publiques_grille_et_franco(self):
        account = self.ready()
        options = self.service.public_options(account)
        self.assertTrue(options["available"])
        self.assertEqual(options["free_shipping_threshold"], 60)
        fees = {option["offer_code"]: option["fee"] for option in options["options"]}
        # Poids par défaut 0,8 kg : première tranche de chaque grille.
        self.assertEqual(fees, {"MONR-CpourToi": 4.90, "POFR-ColissimoAccess": 6.90})
        # La vitrine regroupe par mode et trie prix puis rapidité qualitative :
        # chaque option publique porte son transporteur et son classement.
        by_code = {option["offer_code"]: option for option in options["options"]}
        self.assertEqual(by_code["MONR-CpourToi"]["carrier"], "Mondial Relay")
        self.assertEqual(by_code["MONR-CpourToi"]["speed"], "standard")
        self.assertEqual(by_code["POFR-ColissimoAccess"]["speed"], "standard")
        for offer in ecommerce_boxtal.OFFERS_CATALOG:
            self.assertIn(offer["speed"], {"express", "standard", "economy"}, offer["code"])

    def test_checkout_fee_serveur_et_franco(self):
        account = self.ready()
        delivery = self.service.checkout_delivery(
            account, {"offer_code": "POFR-ColissimoAccess", "address": dict(ADDRESS)}, 40.0)
        self.assertEqual(delivery["fee"], 6.90)
        self.assertEqual(delivery["status"], "pending")
        self.assertEqual(delivery["provider"], "boxtal")
        franco = self.service.checkout_delivery(
            account, {"offer_code": "POFR-ColissimoAccess", "address": dict(ADDRESS)}, 60.0)
        self.assertEqual(franco["fee"], 0.0)

    def test_checkout_offre_non_activee_refusee(self):
        account = self.ready()
        with self.assertRaises(BoxtalError):
            self.service.checkout_delivery(
                account, {"offer_code": "CHRP-Chrono18", "address": dict(ADDRESS)}, 40.0)

    def test_checkout_relais_sans_code_refuse(self):
        account = self.ready()
        with self.assertRaises(BoxtalError) as raised:
            self.service.checkout_delivery(account, {
                "offer_code": "MONR-CpourToi", "address": dict(ADDRESS), "parcel_point": None,
            }, 40.0)
        self.assertEqual(raised.exception.code, "boxtal_parcel_point")
        delivery = self.service.checkout_delivery(account, {
            "offer_code": "MONR-CpourToi", "address": dict(ADDRESS),
            "parcel_point": {"code": "PP-42", "name": "Tabac de la Gare", "street": "3 avenue de la Gare",
                             "postal_code": "69002", "city": "Lyon"},
        }, 40.0)
        self.assertEqual(delivery["mode"], "relay")
        self.assertEqual(delivery["fee"], 4.90)
        self.assertIn("Tabac de la Gare", ecommerce_boxtal.address_label(delivery))

    def test_checkout_domicile_adresse_incomplete_refusee(self):
        account = self.ready()
        with self.assertRaises(BoxtalError):
            self.service.checkout_delivery(account, {
                "offer_code": "POFR-ColissimoAccess", "address": {**ADDRESS, "street": ""},
            }, 40.0)

    def test_parcel_points_par_offre(self):
        account = self.ready()
        result = run(self.service.parcel_points(account, "MONR-CpourToi", "69002", "Lyon", "12 rue Victor Hugo"))
        # Paramètres exacts de GET /v3.2/parcel-point-by-shipping-offer :
        # offre choisie, sens ARRIVAL, pays obligatoire. Rechercher par
        # réseau avec le préfixe transporteur (searchNetworks=MONR) renvoyait
        # une liste vide sans erreur en sandbox le 18/12/2026, car les
        # réseaux Boxtal se nomment MONR_NETWORK, etc.
        self.assertEqual(self.api.parcel_params["shippingOfferCode"], "MONR-CpourToi")
        self.assertEqual(self.api.parcel_params["operationType"], "ARRIVAL")
        self.assertEqual(self.api.parcel_params["countryIsoCode"], "FR")
        self.assertEqual(self.api.parcel_params["postalCode"], "69002")
        self.assertEqual(self.api.parcel_params["city"], "Lyon")
        self.assertEqual(self.api.parcel_params["street"], "12 rue Victor Hugo")
        self.assertNotIn("searchNetworks", self.api.parcel_params)
        self.assertNotIn("network", self.api.parcel_params)
        self.assertEqual(result["points"][0]["code"], "PP-42")
        self.assertEqual(result["points"][0]["name"], "Tabac de la Gare")
        self.assertEqual(result["points"][0]["street"], "3 avenue de la Gare")
        self.assertEqual(result["points"][0]["postal_code"], "69002")
        self.assertEqual(result["points"][0]["city"], "Lyon")
        with self.assertRaises(BoxtalError):
            run(self.service.parcel_points(account, "POFR-ColissimoAccess", "69002", "Lyon"))

    def test_detail_refus_boxtal_lisible(self):
        # Le détail de validation Boxtal doit remonter au lieu du message
        # générique « Boxtal a refusé cette demande ».
        data = {"errors": [{"code": "RequestValidationException", "field": "countryIsoCode", "message": "missing value"}]}
        self.assertEqual(ecommerce_boxtal._detail(data), "countryIsoCode : missing value")
        self.assertEqual(ecommerce_boxtal._error_code(data), "RequestValidationException")
        self.assertEqual(ecommerce_boxtal._detail([{"message": "refus"}]), "refus")
        self.assertIsNone(ecommerce_boxtal._detail({"code": "X"}))

    def test_paiement_a_la_livraison_conserve_avec_boxtal(self):
        account = {**self.account, "ecommerce_pay_on_delivery": True}
        # Activé par le commerçant, le paiement à la livraison reste proposé à domicile
        # avec Boxtal ; retiré en point relais et pour Denkma, où personne n'encaisse.
        account.update({"ecommerce_stripe_enabled": True, "ecommerce_stripe_charges_enabled": True})
        with unittest.mock.patch.dict(os.environ, {"STRIPE_CONNECT_ENABLED": "1"}):
            boxtal_options = ecommerce_payment.public_options(account, denkma_delivery=False)
            relay_options = ecommerce_payment.public_options(account, relay_delivery=True)
            denkma_options = ecommerce_payment.public_options(account, denkma_delivery=True)
        self.assertTrue(boxtal_options["on_delivery"])
        self.assertFalse(relay_options["on_delivery"])
        self.assertFalse(denkma_options["on_delivery"])

    # --- Expédition ------------------------------------------------------------------------

    def test_ship_idempotent_et_etiquette(self):
        account = self.ready()
        order = self.make_order(account)
        delivery = run(self.service.ship(account, order, {}))
        self.assertEqual(delivery["boxtal_order_id"], "bxt-1")
        self.assertEqual(delivery["status"], "label_created")
        self.assertEqual(delivery["label_price"], 6.42)
        self.assertEqual(delivery["label_url"], "https://labels.example/bxt-1.pdf")
        payload = self.api.shipments["bxt-1"]
        # Schéma réel Boxtal v3.1 : shippingOfferCode + shipment, jamais
        # l'ancienne structure inventée offerCode/sender/recipient/parcel,
        # refusée en sandbox le 18/12/2026.
        self.assertNotIn("offerCode", payload)
        self.assertNotIn("sender", payload)
        self.assertNotIn("parcel", payload)
        self.assertEqual(payload["shippingOfferCode"], "POFR-ColissimoAccess")
        self.assertEqual(payload["labelType"], "PDF_10x15")
        shipment = payload["shipment"]
        self.assertEqual(shipment["externalId"], "WEB-1")
        self.assertEqual(shipment["fromAddress"]["type"], "BUSINESS")
        self.assertEqual(shipment["fromAddress"]["contact"]["company"], "Boutique Marie")
        self.assertEqual(shipment["fromAddress"]["contact"]["phone"], "+33612345678")
        self.assertEqual(shipment["fromAddress"]["location"]["countryIsoCode"], "FR")
        self.assertEqual(shipment["toAddress"]["type"], "RESIDENTIAL")
        self.assertEqual(shipment["toAddress"]["location"]["postalCode"], "69002")
        self.assertEqual(shipment["toAddress"]["contact"]["phone"], "+33698765432")
        package = shipment["packages"][0]
        self.assertEqual(package["type"], "PARCEL")
        self.assertEqual(package["value"], {"value": 40.0, "currency": "EUR"})
        self.assertEqual(package["content"], {"id": "CAT1", "description": "Vêtements"})
        self.assertEqual((package["length"], package["width"], package["height"]), (30, 20, 10))
        self.assertNotIn("pickupPointCode", shipment)
        again = run(self.service.ship(account, self.fresh_order(), {}))
        self.assertEqual(again["boxtal_order_id"], "bxt-1")
        self.assertEqual(self.api.calls.count("create_shipping_order"), 1)

    def test_lecture_enveloppe_content_reelle(self):
        # Création/lecture, documents, suivi et webhook aux formes réelles.
        parsed = ecommerce_boxtal.parse_shipping_order({"content": {
            "id": "bxt-reel", "status": "CREATED",
            "deliveryPriceExclTax": {"value": 3.51, "currency": "EUR"},
            "shipment": {
                "externalId": "eord_abc123",
                "packages": [{"value": {"value": 1200.0, "currency": "EUR"}}],
            },
        }})
        self.assertEqual(parsed["boxtal_order_id"], "bxt-reel")
        self.assertEqual(parsed["external_id"], "eord_abc123")
        # Prix du transport, jamais la valeur déclarée du colis.
        self.assertEqual(parsed["label_price"], 3.51)

        self.assertEqual(
            ecommerce_boxtal.parse_document({"content": [
                {"type": "CUSTOMS", "format": "PDF_A4", "url": "https://labels.example/autre.pdf"},
                {"type": "LABEL", "format": "PDF_10x15", "url": "https://labels.example/etiquette.pdf"},
            ]}, "PDF_10x15"),
            "https://labels.example/etiquette.pdf",
        )

        tracking = ecommerce_boxtal.parse_shipping_order({"content": [{
            "trackingNumber": "TRK-REEL",
            "packageTrackingUrl": "https://suivi.example/TRK-REEL",
            "history": [{"status": "CREATED"}, {"status": "IN_TRANSIT"}],
        }]})
        self.assertEqual(tracking["tracking_code"], "TRK-REEL")
        self.assertEqual(tracking["tracking_url"], "https://suivi.example/TRK-REEL")
        self.assertEqual(tracking["boxtal_status"], "IN_TRANSIT")

        webhook = ecommerce_boxtal.parse_shipping_order({
            "shippingOrderId": "bxt-reel",
            "shipmentExternalId": "eord_abc123",
            "documents": [{"type": "LABEL", "format": "PDF_A4", "url": "https://labels.example/doc.pdf"}],
            "trackings": [{
                "trackingNumber": "TRK9",
                "packageTrackingUrl": "https://suivi.example/TRK9",
                "history": [{"status": "DELIVERED"}],
            }],
        })
        self.assertEqual(webhook["boxtal_order_id"], "bxt-reel")
        self.assertEqual(webhook["external_id"], "eord_abc123")
        self.assertEqual(webhook["label_url"], "https://labels.example/doc.pdf")
        self.assertEqual(webhook["tracking_code"], "TRK9")
        self.assertEqual(webhook["boxtal_status"], "DELIVERED")

    def test_identifiant_jamais_reference_externe(self):
        # Régression WEB-20261219-94477 : la référence commerçant présente
        # dans content ne doit pas être stockée comme numéro Boxtal, sinon
        # PDF/suivi/annulation renvoient ShippingOrderNotFoundException.
        parsed = ecommerce_boxtal.parse_shipping_order({
            "id": "bxt-vrai",
            "content": {
                "reference": "WEB-20261219-94477",
                "shipment": {"id": "shipment-interne", "externalId": "WEB-20261219-94477"},
            },
        })
        self.assertEqual(parsed["boxtal_order_id"], "bxt-vrai")
        self.assertEqual(parsed["external_id"], "WEB-20261219-94477")
        sans_id = ecommerce_boxtal.parse_shipping_order({"content": {
            "reference": "WEB-20261219-94477",
            "shipment": {"externalId": "WEB-20261219-94477"},
        }})
        self.assertIsNone(sans_id["boxtal_order_id"])
        refusal = ecommerce_boxtal._refusal(
            422, "ShippingOrderNotFoundException", "ShippingOrderNotFoundException")
        self.assertEqual((refusal.status, refusal.code), (404, "boxtal_not_found"))

    def test_environnement_fige_et_creation_relu(self):
        account = self.ready()
        order = self.make_order(account)
        delivery = run(self.service.ship(account, order, {}))
        self.assertEqual(delivery["boxtal_environment"], "sandbox")
        self.assertEqual(delivery["boxtal_external_id"], "WEB-1")
        self.assertIn("shipping_order", self.api.calls)
        # Même si la connexion passe ensuite en production, la relecture de
        # cette expédition sandbox reste sur la sandbox.
        access, secret, environment = self.service._credentials_for(
            account, {"boxtal_environment": "sandbox"})
        self.assertEqual(environment, "sandbox")

    def test_creation_introuvable_a_la_relecture_non_annoncee_prete(self):
        account = self.ready()
        order = self.make_order(account)
        self.api.fail["shipping_order"] = BoxtalError(
            404, "boxtal_not_found", "ShippingOrderNotFoundException")
        delivery = run(self.service.ship(account, order, {}))
        self.assertEqual(delivery["status"], "label_uncertain")
        self.assertEqual(delivery["boxtal_order_id"], "bxt-1")
        self.assertIsNone(delivery["label_url"])
        # Annulation introuvable : non confirmée, jamais « done ».
        self.api.fail["cancel_shipping_order"] = BoxtalError(
            404, "boxtal_not_found", "ShippingOrderNotFoundException")
        delivery = run(self.service.cancel_shipment(account, self.fresh_order()))
        self.assertEqual(delivery["cancel_state"], "pending")
        self.assertNotEqual(delivery["status"], "cancelled")

    def test_ship_succes_sans_numero_bloque_toute_recreation(self):
        account = self.ready()
        order = self.make_order(account)
        self.api.create_response = {"content": {"status": "CREATED"}}
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.ship(account, order, {}))
        self.assertEqual(raised.exception.code, "boxtal_label_uncertain")
        delivery = self.fresh_order()["delivery"]
        self.assertEqual(delivery["status"], "label_uncertain")
        self.assertIsNone(delivery["boxtal_order_id"])
        # Même si Boxtal répondrait maintenant correctement, aucun second achat.
        self.api.create_response = None
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.ship(account, self.fresh_order(), {}))
        self.assertEqual(raised.exception.code, "boxtal_label_uncertain")
        self.assertEqual(self.api.calls.count("create_shipping_order"), 1)
        # L'annulation ne doit pas annoncer un succès sans numéro connu.
        delivery = run(self.service.cancel_shipment(account, self.fresh_order()))
        self.assertEqual(delivery["status"], "label_uncertain")
        self.assertEqual(delivery["cancel_state"], "refused")

    def test_ship_reponse_perdue_bloque_et_refus_certain_reessayable(self):
        account = self.ready()
        order = self.make_order(account)
        self.api.fail["create_shipping_order"] = BoxtalError(422, "boxtal_refused", "Adresse refusée.")
        with self.assertRaises(BoxtalError):
            run(self.service.ship(account, order, {}))
        self.assertEqual(self.fresh_order()["delivery"]["status"], "pending")

        self.api.fail["create_shipping_order"] = BoxtalError(503, "boxtal_unreachable", "Boxtal ne répond pas.")
        with self.assertRaises(BoxtalError):
            run(self.service.ship(account, self.fresh_order(), {}))
        self.assertEqual(self.fresh_order()["delivery"]["status"], "label_uncertain")
        del self.api.fail["create_shipping_order"]
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.ship(account, self.fresh_order(), {}))
        self.assertEqual(raised.exception.code, "boxtal_label_uncertain")
        self.assertEqual(self.api.calls.count("create_shipping_order"), 2)

    def test_ship_ancien_etat_sans_numero_bloque(self):
        # État produit avant le correctif : statut remis en attente alors que
        # Boxtal avait répondu en succès sans numéro lisible.
        account = self.ready()
        order = self.make_order(account)
        delivery = dict(order["delivery"])
        delivery["error"] = "Boxtal n'a pas renvoyé le numéro d'expédition. Vérifiez dans votre compte Boxtal avant de réessayer, pour ne pas acheter deux étiquettes."
        run(self.db.ecommerce_orders.update_one(
            {"order_id": "eord_abc123"}, {"$set": {"delivery": delivery}}))
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.ship(account, self.fresh_order(), {}))
        self.assertEqual(raised.exception.code, "boxtal_label_uncertain")
        self.assertNotIn("create_shipping_order", self.api.calls)

    def test_ship_relais_pickup_point_code(self):
        account = self.ready()
        order = self.make_order(account, choice={
            "offer_code": "MONR-CpourToi", "address": dict(ADDRESS),
            "parcel_point": {"code": "PP-42", "name": "Tabac", "street": "3 avenue",
                             "postal_code": "69002", "city": "Lyon"},
        })
        run(self.service.ship(account, order, {"weight_kg": 2.0}))
        payload = self.api.shipments["bxt-1"]
        self.assertEqual(payload["shippingOfferCode"], "MONR-CpourToi")
        self.assertEqual(payload["shipment"]["pickupPointCode"], "PP-42")
        self.assertEqual(payload["shipment"]["packages"][0]["weight"], 2.0)

    def test_refus_boxtal_detaille(self):
        # Format réel des refus de validation Boxtal : liste code/champ/message.
        detail = ecommerce_boxtal._detail([
            {"code": "RequestValidationException",
             "field": "shipment.pickupPointCode", "message": "missing value"},
            {"code": "RequestValidationException",
             "field": "shipment.packages[0].value", "message": "must not be null"},
        ])
        self.assertEqual(
            detail,
            "shipment.pickupPointCode : missing value ; "
            "shipment.packages[0].value : must not be null",
        )
        refusal = ecommerce_boxtal._refusal(400, detail, "RequestValidationException")
        self.assertIn("shipment.pickupPointCode : missing value", refusal.message)
        # Sans détail lisible : statut et code affichés, jamais le générique seul.
        bare = ecommerce_boxtal._refusal(422, None, "SomeCode")
        self.assertIn("statut 422", bare.message)
        self.assertIn("code SomeCode", bare.message)
        self.assertNotEqual(bare.message, "Boxtal a refusé cette demande.")

    def test_ship_commande_non_confirmee_refuse(self):
        account = self.ready()
        order = self.make_order(account, status="pending")
        with self.assertRaises(BoxtalError):
            run(self.service.ship(account, order, {}))

    def test_ship_etiquette_pas_prete_ne_bloque_pas(self):
        account = self.ready()
        self.api.label_ready = False
        order = self.make_order(account)
        delivery = run(self.service.ship(account, order, {}))
        self.assertIsNone(delivery["label_url"])
        self.assertEqual(run(self.service.label(account, self.fresh_order())), {"label_url": None})
        self.api.label_ready = True
        result = run(self.service.label(account, self.fresh_order()))
        self.assertEqual(result["label_url"], "https://labels.example/bxt-1.pdf")

    def test_refresh_delivered_convertit(self):
        account = self.ready()
        order = self.make_order(account)
        run(self.service.ship(account, order, {}))
        self.api.tracking_status = "DELIVERED"
        delivery = run(self.service.refresh(account, self.fresh_order()))
        self.assertEqual(delivery["status"], "delivered")
        self.assertEqual(delivery["tracking_code"], "TRK1")
        self.assertEqual(delivery["tracking_url"], "https://suivi.example/TRK1")
        self.assertEqual(delivery["label_price"], 6.42)
        self.assertEqual(self.delivered, ["eord_abc123"])

    def test_suivi_client_email_etapes_utiles_sans_doublon(self):
        account = self.ready()
        order = self.make_order(account)
        sent = []

        async def on_tracking(order_doc, delivery):
            sent.append((delivery["status"], delivery.get("tracking_code"), delivery.get("tracking_url")))
            return True

        self.service.on_tracking = on_tracking
        run(self.service.ship(account, order, {}))
        # La création Boxtal ne renvoie pas encore le numéro : aucun e-mail vide.
        self.assertEqual(sent, [])
        delivery = run(self.service.refresh(account, self.fresh_order()))
        self.assertEqual(sent, [("in_transit", "TRK1", "https://suivi.example/TRK1")])
        run(self.service.refresh(account, self.fresh_order()))
        self.assertEqual(len(sent), 1)
        self.api.tracking_status = "AVAILABLE_FOR_PICKUP"
        delivery = run(self.service.refresh(account, self.fresh_order()))
        self.assertEqual(delivery["status"], "available_pickup")
        self.assertEqual(sent[-1][0], "available_pickup")
        self.api.tracking_status = "DELIVERED"
        run(self.service.refresh(account, self.fresh_order()))
        self.assertEqual([item[0] for item in sent], ["in_transit", "available_pickup", "delivered"])
        state = ecommerce_payment.public_state(self.fresh_order())
        self.assertEqual(state["delivery"]["tracking_code"], "TRK1")
        self.assertEqual(state["delivery"]["tracking_url"], "https://suivi.example/TRK1")
        self.assertNotIn("label_url", state["delivery"])
        self.assertNotIn("boxtal_order_id", state["delivery"])

    def test_cancel_done_refused_pending(self):
        account = self.ready()
        order = self.make_order(account)
        run(self.service.ship(account, order, {}))
        delivery = run(self.service.cancel_shipment(account, self.fresh_order()))
        self.assertEqual(delivery["cancel_state"], "done")
        self.assertEqual(delivery["status"], "cancelled")

        run(self.db.ecommerce_orders.update_one(
            {"order_id": "eord_abc123"},
            {"$set": {"delivery.status": "label_created", "delivery.cancel_state": None}}))
        self.api.fail["cancel_shipping_order"] = BoxtalError(422, "boxtal_refused", "Colis déjà déposé.")
        delivery = run(self.service.cancel_shipment(account, self.fresh_order()))
        self.assertEqual(delivery["cancel_state"], "refused")
        self.assertEqual(delivery["status"], "label_created")

        self.api.fail["cancel_shipping_order"] = BoxtalError(503, "boxtal_unreachable", "Injoignable.")
        delivery = run(self.service.cancel_shipment(account, self.fresh_order()))
        self.assertEqual(delivery["cancel_state"], "pending")

    def test_cancel_order_sans_etiquette_sans_appel(self):
        account = self.ready()
        order = self.make_order(account)
        delivery = run(self.service.cancel_order(account, order))
        self.assertEqual(delivery["status"], "pending")
        self.assertNotIn("cancel_shipping_order", self.api.calls)

    def test_return_domicile_commercant_idempotent(self):
        account = self.ready()
        order = self.make_order(account, choice={
            "offer_code": "MONR-CpourToi", "address": dict(ADDRESS),
            "parcel_point": {"code": "PP-42", "name": "Tabac", "street": "3 avenue",
                             "postal_code": "69002", "city": "Lyon"},
        })
        delivery = run(self.service.return_shipment(account, order, {}))
        self.assertEqual(delivery["return"]["boxtal_order_id"], "bxt-1")
        payload = self.api.shipments["bxt-1"]
        self.assertEqual(payload["shipment"]["externalId"], "WEB-1-return")
        # Commande relais : retour à domicile du commerçant, offre domicile activée.
        self.assertEqual(payload["shippingOfferCode"], "POFR-ColissimoAccess")
        self.assertEqual(payload["shipment"]["toAddress"]["location"]["city"], "Paris")
        self.assertEqual(payload["shipment"]["toAddress"]["type"], "BUSINESS")
        self.assertEqual(payload["shipment"]["fromAddress"]["location"]["city"], "Lyon")
        self.assertEqual(payload["shipment"]["fromAddress"]["type"], "RESIDENTIAL")
        again = run(self.service.return_shipment(account, self.fresh_order(), {}))
        self.assertEqual(again["return"]["boxtal_order_id"], "bxt-1")
        self.assertEqual(self.api.calls.count("create_shipping_order"), 1)

    def test_return_succes_sans_numero_bloque_toute_recreation(self):
        account = self.ready()
        order = self.make_order(account)
        run(self.service.ship(account, order, {}))
        self.api.create_response = {"content": {"status": "CREATED"}}
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.return_shipment(account, self.fresh_order(), {}))
        self.assertEqual(raised.exception.code, "boxtal_label_uncertain")
        return_info = self.fresh_order()["delivery"]["return"]
        self.assertEqual(return_info["status"], "label_uncertain")
        self.assertIsNone(return_info["boxtal_order_id"])
        self.api.create_response = None
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.return_shipment(account, self.fresh_order(), {}))
        self.assertEqual(raised.exception.code, "boxtal_label_uncertain")
        # Un seul achat d'expédition et une seule tentative de retour.
        self.assertEqual(self.api.calls.count("create_shipping_order"), 2)

    # --- Webhooks ----------------------------------------------------------------------------

    def hook(self):
        stored = self.fresh_account()["ecommerce_boxtal"]
        return stored["hook_id"], self.api.webhook_secret

    def signed(self, secret, payload, encoding="hex"):
        raw = json.dumps(payload).encode("utf-8")
        digest = hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).digest()
        if encoding == "hex":
            signature = digest.hex()
        elif encoding == "upper":
            signature = "sha256=" + digest.hex().upper()
        else:
            signature = base64.b64encode(digest).decode("ascii")
        return raw, signature

    def test_webhook_document_et_tracking_idempotent(self):
        account = self.ready()
        order = self.make_order(account)
        run(self.service.ship(account, order, {}))
        hook_id, secret = self.hook()
        raw, signature = self.signed(secret, {
            "id": "evt-1", "type": "DOCUMENT_CREATED",
            "payload": {
                "shippingOrderId": "bxt-1",
                "shipmentExternalId": "WEB-1",
                "documents": [{"type": "LABEL", "format": "PDF_10x15",
                               "url": "https://labels.example/doc.pdf"}],
            },
        })
        result = run(self.service.handle_event(hook_id, signature, raw))
        self.assertTrue(result["handled"])
        self.assertEqual(self.fresh_order()["delivery"]["label_url"], "https://labels.example/doc.pdf")
        duplicate = run(self.service.handle_event(hook_id, signature, raw))
        self.assertTrue(duplicate["duplicate"])

        raw, signature = self.signed(secret, {
            "id": "evt-2", "type": "TRACKING_CHANGED",
            "payload": {
                "shippingOrderId": "bxt-1",
                "shipmentExternalId": "WEB-1",
                "trackings": [{
                    "trackingNumber": "TRK9",
                    "packageTrackingUrl": "https://suivi.example/TRK9",
                    "history": [{"status": "IN_TRANSIT"}, {"status": "DELIVERED"}],
                }],
            },
        }, encoding="base64")
        run(self.service.handle_event(hook_id, signature, raw))
        delivery = self.fresh_order()["delivery"]
        self.assertEqual(delivery["status"], "delivered")
        self.assertEqual(delivery["tracking_code"], "TRK9")
        self.assertEqual(delivery["tracking_url"], "https://suivi.example/TRK9")
        self.assertEqual(self.delivered, ["eord_abc123"])

    def test_webhook_reconcilie_etiquette_incertaine_sans_recreation(self):
        account = self.ready()
        order = self.make_order(account)
        self.api.create_response = {"content": {"status": "CREATED"}}
        with self.assertRaises(BoxtalError):
            run(self.service.ship(account, order, {}))
        self.assertEqual(self.fresh_order()["delivery"]["status"], "label_uncertain")
        hook_id, secret = self.hook()
        raw, signature = self.signed(secret, {
            "id": "evt-reconciliation", "type": "DOCUMENT_CREATED",
            "payload": {
                "shippingOrderId": "bxt-retrouve",
                "shipmentExternalId": "eord_abc123",
                "documents": [{"type": "LABEL", "format": "PDF_10x15",
                               "url": "https://labels.example/retrouvee.pdf"}],
            },
        })
        self.assertTrue(run(self.service.handle_event(hook_id, signature, raw))["handled"])
        delivery = self.fresh_order()["delivery"]
        self.assertEqual(delivery["boxtal_order_id"], "bxt-retrouve")
        self.assertEqual(delivery["status"], "label_created")
        self.assertEqual(delivery["label_url"], "https://labels.example/retrouvee.pdf")
        self.assertIsNone(delivery["error"])
        self.assertEqual(self.api.calls.count("create_shipping_order"), 1)

    def test_webhook_signature_invalide_et_commande_inconnue(self):
        account = self.ready()
        self.make_order(account)
        hook_id, secret = self.hook()
        raw, _ = self.signed(secret, {"id": "evt-x", "type": "TRACKING_CHANGED", "data": {}})
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.handle_event(hook_id, "signature-fausse", raw))
        self.assertEqual(raised.exception.status, 401)
        raw, signature = self.signed(secret, {
            "id": "evt-y", "type": "TRACKING_CHANGED",
            "data": {"externalId": "eord_inconnue", "status": "DELIVERED"},
        }, encoding="upper")
        self.assertEqual(run(self.service.handle_event(hook_id, signature, raw)), {"handled": False})

    def test_webhook_ferme_sans_secret(self):
        self.ready()
        hook_id, secret = self.hook()
        stored = self.fresh_account()["ecommerce_boxtal"]
        stored.pop("webhook_secret")
        run(self.db.business_accounts.update_one(
            {"account_id": "acct_1"}, {"$set": {"ecommerce_boxtal": stored}}))
        raw, signature = self.signed(secret, {"id": "evt-1", "type": "TRACKING_CHANGED", "data": {}})
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.handle_event(hook_id, signature, raw))
        self.assertEqual(raised.exception.code, "boxtal_webhook_closed")

    def test_verify_signature_encodages(self):
        raw = b'{"type":"TRACKING_CHANGED"}'
        digest = hmac.new(b"secret", raw, hashlib.sha256).digest()
        self.assertTrue(verify_signature("secret", digest.hex(), raw))
        self.assertTrue(verify_signature("secret", "sha256=" + digest.hex().upper(), raw))
        self.assertTrue(verify_signature("secret", base64.b64encode(digest).decode(), raw))
        self.assertFalse(verify_signature("secret", digest.hex(), b"autre"))
        self.assertFalse(verify_signature("", digest.hex(), raw))

    # --- Action requise -------------------------------------------------------------------------

    def test_action_required_exclut_boxtal_en_cours(self):
        query = ecommerce_payment.action_required_query()
        from fake_mongo import matches

        ready_with_label = {"status": "ready", "delivery": {"provider": "boxtal", "boxtal_order_id": "bxt-1", "status": "label_created"}}
        ready_without_label = {"status": "ready", "delivery": {"provider": "boxtal", "boxtal_order_id": None, "status": "pending"}}
        ready_denkma = {"status": "ready", "delivery": {"provider": "denkma"}}
        ready_manual = {"status": "ready", "delivery": None}
        self.assertFalse(matches(ready_with_label, query))
        self.assertTrue(matches(ready_without_label, query))
        self.assertFalse(matches(ready_denkma, query))
        self.assertTrue(matches(ready_manual, query))

    # --- Catalogue étendu et politique plateforme (admin) ------------------------

    def test_catalogue_etendu_defauts_v1(self):
        codes = [offer["code"] for offer in ecommerce_boxtal.OFFERS_CATALOG]
        self.assertEqual(len(codes), len(set(codes)))
        self.assertGreaterEqual(len(codes), 30)
        for carrier in ("UPS", "DHL", "FedEx", "TNT", "Colis Privé", "La Poste"):
            self.assertTrue(any(offer["carrier"] == carrier for offer in ecommerce_boxtal.OFFERS_CATALOG), carrier)
        policy = run(self.service.platform_offers_policy())
        self.assertEqual({code for code, on in policy.items() if on},
                         set(ecommerce_boxtal.DEFAULT_PLATFORM_OFFER_CODES))
        view = run(self.service.platform_offers_admin_view())
        self.assertEqual(len(view["offers"]), len(codes))
        ups = next(offer for offer in view["offers"] if offer["code"] == "UPSE-Standard")
        self.assertFalse(ups["enabled"])
        self.assertFalse(ups["default_enabled"])

    def test_offre_non_activee_admin_non_choisissable(self):
        self.connect()
        with self.assertRaises(BoxtalError) as raised:
            self.configure(offers=["UPSE-Standard"])
        self.assertEqual(raised.exception.code, "boxtal_offer_platform_disabled")
        # Une fois activée dans l'admin, le commerçant peut la choisir.
        run(self.service.set_platform_offer("UPSE-Standard", True, "admin_1"))
        status = self.configure(offers=["UPSE-Standard"])
        self.assertEqual(status["effective_offers"], ["UPSE-Standard"])
        catalog = {offer["code"]: offer for offer in status["offers_catalog"]}
        self.assertTrue(catalog["UPSE-Standard"]["platform_enabled"])
        self.assertFalse(catalog["DHLE-DomesticExpress"]["platform_enabled"])
        options = self.service.public_options(
            self.fresh_account(), run(self.service.platform_offers_policy()))
        self.assertEqual([option["offer_code"] for option in options["options"]], ["UPSE-Standard"])

    def test_offre_coupee_admin_absente_vitrine_et_checkout(self):
        self.ready()
        run(self.service.set_platform_offer("POFR-ColissimoAccess", False, "admin_1"))
        policy = run(self.service.platform_offers_policy())
        account = self.fresh_account()
        # Le choix du commerçant est conservé, mais l'offre coupée disparaît.
        self.assertIn("POFR-ColissimoAccess", self.service.status(account, policy)["offers"])
        options = self.service.public_options(account, policy)
        self.assertEqual([option["offer_code"] for option in options["options"]], ["MONR-CpourToi"])
        with self.assertRaises(BoxtalError) as raised:
            self.service.checkout_delivery(account, {
                "offer_code": "POFR-ColissimoAccess", "mode": "home",
                "address": dict(ADDRESS), "parcel_point": None,
            }, 40.0, policy)
        self.assertEqual(raised.exception.code, "boxtal_offer")
        # Enregistrer d'autres réglages reste possible avec l'offre verrouillée choisie.
        status = self.configure()
        self.assertEqual(status["effective_offers"], ["MONR-CpourToi"])
        # Réactivation : le choix conservé ressert sans nouveau geste du commerçant.
        run(self.service.set_platform_offer("POFR-ColissimoAccess", True, "admin_1"))
        policy = run(self.service.platform_offers_policy())
        options = self.service.public_options(self.fresh_account(), policy)
        self.assertEqual({option["offer_code"] for option in options["options"]},
                         {"MONR-CpourToi", "POFR-ColissimoAccess"})

    def test_toutes_offres_choisies_coupee_boxtal_non_propose(self):
        self.ready()
        run(self.service.set_platform_offer("MONR-CpourToi", False, "admin_1"))
        run(self.service.set_platform_offer("POFR-ColissimoAccess", False, "admin_1"))
        policy = run(self.service.platform_offers_policy())
        account = self.fresh_account()
        self.assertFalse(self.service.offered(account, policy))
        self.assertIn("offers", self.service.missing(account, policy))
        self.assertFalse(self.service.public_options(account, policy)["available"])

    def test_admin_derniere_offre_et_offre_inconnue(self):
        for code in sorted(ecommerce_boxtal.DEFAULT_PLATFORM_OFFER_CODES)[:-1]:
            run(self.service.set_platform_offer(code, False, "admin_1"))
        last = sorted(ecommerce_boxtal.DEFAULT_PLATFORM_OFFER_CODES)[-1]
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.set_platform_offer(last, False, "admin_1"))
        self.assertEqual(raised.exception.code, "last_platform_boxtal_offer")
        with self.assertRaises(BoxtalError) as raised:
            run(self.service.set_platform_offer("XXXX-Inconnue", True, "admin_1"))
        self.assertEqual(raised.exception.code, "boxtal_offer_unknown")
        view = run(self.service.platform_offers_admin_view())
        self.assertEqual(view["updated_by"], "admin_1")
        self.assertIsNotNone(view["updated_at"])

    # --- Tarifs Boxtal de référence (affichage commerçant) -----------------------

    def test_tarifs_reference_publics_coherents(self):
        expected = {
            "MONR-CpourToi": [(0.25, 3.04), (0.5, 3.14), (1, 3.51), (2, 4.90)],
            "CHRP-Chrono2ShopDirect": [(0.25, 2.99), (0.5, 3.10), (1, 3.66), (2, 4.63)],
            "CHRP-ChronoShoptoShop": [(0.25, 2.99), (0.5, 3.10), (1, 3.66), (2, 4.63)],
            "POFR-ColissimoPickupStation": [(0.25, 4.82), (0.5, 5.00), (1, 5.11), (2, 6.16), (5, 8.95)],
            "COPR-CoprRelaisRelaisNat": [(0.25, 3.70), (1, 4.26)],
            "POFR-ColissimoAccess": [(0.25, 6.87), (0.5, 7.73), (1, 8.62), (2, 10.49), (5, 12.54)],
            "POFR-ColissimoExpert": [(0.25, 7.92), (0.5, 8.79), (1, 9.67), (2, 11.53), (5, 13.58)],
            "MONR-DomicileFrance": [(0.25, 5.10), (0.5, 5.55), (1, 6.33), (1.5, 7.26), (3, 8.54),
                                    (4, 10.25), (6, 11.11), (8, 13.67), (15, 17.09), (20, 28.21)],
        }
        for code, bands in expected.items():
            rates = ecommerce_boxtal.reference_rates(code)
            self.assertEqual([(r["max_weight_kg"], r["price_ht"]) for r in rates], bands, code)
            weights = [r["max_weight_kg"] for r in rates]
            prices = [r["price_ht"] for r in rates]
            self.assertEqual(weights, sorted(weights), code)
            self.assertEqual(prices, sorted(prices), code)
            self.assertTrue(all(price > 0 for price in prices), code)
        # Colis Privé relais : bornes publiques seulement, signalé partiel.
        self.assertTrue(ecommerce_boxtal.reference_rates_partial("COPR-CoprRelaisRelaisNat"))
        self.assertFalse(ecommerce_boxtal.reference_rates_partial("MONR-CpourToi"))

    def test_tarifs_reference_non_publics_explicites(self):
        # Aucun tarif public : None explicite, jamais un prix inventé. Chrono
        # Relais (express) ne reçoit pas les tarifs éco Shop2Shop.
        for code in ("CHRP-ChronoRelais", "CHRP-Chrono18", "SOGP-RelaisColis",
                     "UPSE-Standard", "DHLE-DomesticExpress", "LPFR-LettreSuivieNational"):
            self.assertIsNone(ecommerce_boxtal.reference_rates(code), code)
            self.assertFalse(ecommerce_boxtal.reference_rates_partial(code), code)
        priced = {offer["code"] for offer in ecommerce_boxtal.OFFERS_CATALOG
                  if ecommerce_boxtal.reference_rates(offer["code"]) is not None}
        self.assertEqual(len(priced), 8)

    def test_status_expose_tarifs_reference_et_meta(self):
        status = self.service.status(self.account)
        catalog = {offer["code"]: offer for offer in status["offers_catalog"]}
        self.assertEqual(catalog["MONR-CpourToi"]["reference_rates"][2],
                         {"max_weight_kg": 1, "price_ht": 3.51})
        self.assertIsNone(catalog["CHRP-ChronoRelais"]["reference_rates"])
        self.assertTrue(catalog["COPR-CoprRelaisRelaisNat"]["reference_rates_partial"])
        self.assertFalse(catalog["MONR-CpourToi"]["reference_rates_partial"])
        meta = status["reference_rates_meta"]
        self.assertEqual(meta["tax"], "HT")
        self.assertTrue(meta["indicative"])
        self.assertEqual(meta["as_of"], "2026-11")
        self.assertEqual(meta["review_by"], "2027-01")
        self.assertTrue(any("boxtal.com" in source for source in meta["sources"]))
        self.assertEqual(meta["official_url"], "https://www.boxtal.com/fr/fr/tarifs-expedition")
        self.assertEqual(meta["official_grid_pdf_url"],
                         "https://resource.boxtal.com/documents/tarifs/tarifs-boxtal.pdf")


if __name__ == "__main__":
    unittest.main()
