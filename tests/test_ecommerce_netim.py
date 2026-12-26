import asyncio
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from ecommerce_netim import (  # noqa: E402
    NetimClient, NetimError, clean_domain, extension_of, guard_open,
    low_balance_alert, normalize_settings, purchase, quote, renew, search,
    validate_transfer_request,
)


def run(coro):
    return asyncio.run(coro)


OPEN = normalize_settings({
    "enabled": True,
    "opened": {"com": {"FR": True, "SN": True}, "fr": {"FR": True}, "sn": {"SN": True}},
    "service_fees": {"com": {"FR": 5, "SN": 5}, "fr": {"FR": 4}, "sn": {"SN": 6}},
    "low_balance_threshold": 50,
})


class FakeNetim:
    def __init__(self, *, available=True, fail_register=False):
        self.available = available
        self.fail_register = fail_register
        self.calls = []

    async def check(self, domain):
        self.calls.append(("check", domain))
        return self.available

    async def price(self, domain):
        return {"registration": 12.52, "renewal": 12.52}

    async def create_contact(self, contact, *, owner):
        return "owner-1" if owner else "admin-1"

    async def register(self, domain, *, owner_id, admin_id, nameservers=None, duration=1):
        if self.fail_register:
            raise RuntimeError("registry refused")
        self.calls.append(("register", domain, owner_id))
        return {"status": "ok"}

    async def renew(self, domain, *, duration=1):
        self.calls.append(("renew", domain))
        return {"status": "ok"}


class SettingsTests(unittest.TestCase):
    def test_closed_by_default(self):
        settings = normalize_settings(None)
        self.assertFalse(settings["enabled"])
        with self.assertRaises(NetimError) as ctx:
            guard_open(settings, "maboutique.com", "FR")
        self.assertEqual(ctx.exception.code, "domain_purchase_closed")

    def test_quote_separates_cost_and_fee(self):
        offer = quote("maboutique.com", "FR", 12.52, OPEN, renewal_cost=12.52)
        self.assertEqual(offer["registrar_cost"], 12.52)
        self.assertEqual(offer["service_fee"], 5.0)
        self.assertEqual(offer["total"], 17.52)
        self.assertEqual(offer["renewal_total"], 17.52)

    def test_extensions_and_cleaning(self):
        self.assertEqual(extension_of("maboutique.com.sn"), "com.sn")
        self.assertEqual(clean_domain(" MaBoutique.FR "), "maboutique.fr")
        with self.assertRaises(NetimError):
            clean_domain("maboutique.xyz")

    def test_low_balance(self):
        self.assertTrue(low_balance_alert(10, OPEN))
        self.assertFalse(low_balance_alert(100, OPEN))
        self.assertFalse(low_balance_alert(None, OPEN))


class FlowTests(unittest.TestCase):
    def test_search_closed_makes_no_call(self):
        client = FakeNetim()
        self.assertEqual(run(search(client, normalize_settings(None), "maboutique", "FR")), [])
        self.assertEqual(client.calls, [])

    def test_search_open_extensions_only(self):
        results = run(search(FakeNetim(), OPEN, "maboutique.fr", "FR"))
        self.assertEqual([r["domain"] for r in results], ["maboutique.com", "maboutique.fr"])
        self.assertEqual(results[0]["quote"]["total"], 17.52)

    def test_purchase_registers_after_payment(self):
        paid = []
        async def capture(offer):
            paid.append(offer["total"])
            return "pay-1"
        async def refund(ref, offer):
            paid.append(("refund", ref))
        client = FakeNetim()
        result = run(purchase(client, OPEN, domain="maboutique.com", country="FR",
                              contact={"name": "Test"}, capture_payment=capture,
                              refund_payment=refund))
        self.assertEqual(result["status"], "registered")
        self.assertEqual(paid, [17.52])
        self.assertIn(("register", "maboutique.com", "owner-1"), client.calls)

    def test_purchase_refunds_on_registration_failure(self):
        refunds = []
        async def capture(offer):
            return "pay-2"
        async def refund(ref, offer):
            refunds.append(ref)
        with self.assertRaises(NetimError) as ctx:
            run(purchase(FakeNetim(fail_register=True), OPEN, domain="maboutique.com",
                         country="FR", contact={}, capture_payment=capture,
                         refund_payment=refund))
        self.assertEqual(ctx.exception.code, "registration_failed_refunded")
        self.assertEqual(refunds, ["pay-2"])

    def test_sn_goes_to_validation_without_payment(self):
        async def capture(offer):
            raise AssertionError("aucun paiement avant validation .sn")
        async def refund(ref, offer):
            raise AssertionError("aucun remboursement attendu")
        result = run(purchase(FakeNetim(), OPEN, domain="maboutique.sn", country="SN",
                              contact={}, capture_payment=capture, refund_payment=refund))
        self.assertEqual(result["status"], "validation_pending")

    def test_renew_closed_guard(self):
        async def capture(offer):
            return "pay-3"
        async def refund(ref, offer):
            pass
        with self.assertRaises(NetimError):
            run(renew(FakeNetim(), normalize_settings(None), domain="maboutique.com",
                      country="FR", capture_payment=capture, refund_payment=refund))


class ClientEnvTests(unittest.TestCase):
    def test_from_env_requires_credentials(self):
        self.assertIsNone(NetimClient.from_env({}))

    def test_ote_environment_defaults_to_ote_endpoint(self):
        env = {"NETIM_RESELLER_ID": "AA001", "NETIM_API_PASSWORD": "secret",
               "NETIM_ENVIRONMENT": "ote"}
        client = NetimClient.from_env(env)
        self.assertEqual(client.base_url, "https://oterest.netim.com/1.0")
        env["NETIM_ENVIRONMENT"] = "production"
        client = NetimClient.from_env(env)
        self.assertEqual(client.base_url, "https://rest.netim.com/1.0")

    def test_http_ote_refused_without_flag(self):
        env = {"NETIM_RESELLER_ID": "AA001", "NETIM_API_PASSWORD": "secret",
               "NETIM_API_BASE_URL": "http://ote.example/1.0"}
        self.assertIsNone(NetimClient.from_env(env))
        env["NETIM_ALLOW_HTTP_OTE"] = "true"
        client = NetimClient.from_env(env)
        self.assertIsNotNone(client)
        self.assertEqual(client.environment, "ote")

    def test_http_oterest_normalized_to_https(self):
        # Configuration Railway du 23 déc. 2026 : URL http explicite.
        env = {"NETIM_RESELLER_ID": "AA001", "NETIM_API_PASSWORD": "secret",
               "NETIM_ENVIRONMENT": "ote",
               "NETIM_API_BASE_URL": "http://oterest.netim.com/1.0/",
               "NETIM_ALLOW_HTTP_OTE": "1"}
        client = NetimClient.from_env(env)
        self.assertEqual(client.base_url, "https://oterest.netim.com/1.0")


class _FlakyResponse:
    def __init__(self, status_code=200, payload=None):
        self.status_code = status_code
        self._payload = payload or {}
        self.content = b"{}"

    def json(self):
        return self._payload


class _FlakyTransport:
    """Échoue en transport N fois, puis répond. Compte les appels."""

    def __init__(self, failures, payload):
        self.failures = failures
        self.payload = payload
        self.calls = 0

    def factory(self, **_kwargs):
        return self

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False

    async def request(self, method, path, json=None, headers=None):
        self.calls += 1
        if self.calls <= self.failures:
            raise ConnectionError("empty reply")
        return _FlakyResponse(200, self.payload)


class SessionRetryTests(unittest.TestCase):
    def test_session_retries_on_transport_failure(self):
        transport = _FlakyTransport(2, {"access_token": "tok"})
        client = NetimClient("AA001", "secret", client_factory=transport.factory)
        self.assertEqual(run(client._session_id()), "tok")
        self.assertEqual(transport.calls, 3)

    def test_session_gives_up_after_three_attempts(self):
        transport = _FlakyTransport(99, {})
        client = NetimClient("AA001", "secret", client_factory=transport.factory)
        with self.assertRaises(NetimError) as ctx:
            run(client._session_id())
        self.assertEqual(ctx.exception.code, "netim_unavailable")
        self.assertEqual(transport.calls, 3)

    def test_register_never_replayed(self):
        transport = _FlakyTransport(99, {})
        client = NetimClient("AA001", "secret", client_factory=transport.factory)
        client._session = "tok"
        with self.assertRaises(NetimError):
            run(client.register("maboutique.fr", owner_id="o", admin_id="a"))
        self.assertEqual(transport.calls, 1)


if __name__ == "__main__":
    unittest.main()


class OrdersAndConnectTests(unittest.TestCase):
    def test_reminders_60_30_7(self):
        from datetime import datetime, timedelta, timezone
        from ecommerce_netim import reminders_due
        expires = datetime(2027, 1, 1, tzinfo=timezone.utc)
        self.assertEqual(reminders_due(expires, now=expires - timedelta(days=61)), [])
        self.assertEqual(reminders_due(expires, now=expires - timedelta(days=60)), [60])
        self.assertEqual(reminders_due(expires, now=expires - timedelta(days=7)), [60, 30, 7])
        self.assertEqual(reminders_due(expires, now=expires - timedelta(days=7),
                                       already_sent=[60, 30]), [7])
        self.assertEqual(reminders_due(expires, now=expires + timedelta(days=1)), [])

    def test_invoice_separates_registrar_and_fee(self):
        from ecommerce_netim import invoice_payload
        invoice = invoice_payload({"domain": "maboutique.com", "status": "registered",
                                   "quote": {"registrar_cost": 12.52, "service_fee": 5.0,
                                             "total": 17.52, "renewal_total": 17.52,
                                             "currency": "EUR"}})
        self.assertEqual([line["amount"] for line in invoice["lines"]], [12.52, 5.0])
        self.assertEqual(invoice["total"], 17.52)

    def test_domain_connect_needs_declared_service_and_key(self):
        from ecommerce_netim import domain_connect_apply_url, parse_domainconnect_txt
        self.assertEqual(parse_domainconnect_txt([{"data": '"dc.provider.example"'}]),
                         "dc.provider.example")
        self.assertIsNone(parse_domainconnect_txt([]))
        # Service seul, sans clé : le lien serait non signé et refusé, aucun lien.
        self.assertIsNone(domain_connect_apply_url(
            "https://dc.provider.example", "maboutique.com", service_id="storefront"))
        self.assertIsNone(domain_connect_apply_url(
            "https://dc.provider.example", "maboutique.com", service_id=""))

    def test_cgv_clause_mentions_intermediary_and_refund(self):
        from ecommerce_netim import CGV_CLAUSE
        self.assertIn("intermédiaire", CGV_CLAUSE)
        self.assertIn("remboursé automatiquement", CGV_CLAUSE)
        self.assertIn("à valider", CGV_CLAUSE)


class OteTestTests(unittest.TestCase):
    def test_normalize_contact_netim_format(self):
        from ecommerce_netim import normalize_contact
        body = normalize_contact({
            "firstName": "Youssoupha", "lastName": "Ba", "bodyName": "Stockman Pro",
            "email": "contact@stockman.pro", "address1": "19 Rue de Vez",
            "zipCode": "60800", "city": "Crepy-en-Valois", "country": "FR",
            "phone": "07 59 21 41 93",
        })
        self.assertEqual(body["bodyForm"], "ORG")
        self.assertEqual(body["country"], "FR")
        self.assertEqual(body["phone"], "+33 759214193")
        self.assertEqual(body["language"], "FR")
        for key in ("area", "fax", "tmName", "companyNumber", "vatNumber",
                    "birthDate", "idNumber", "additional"):
            self.assertIn(key, body)

    def test_create_contact_wraps_struct_contact(self):
        import json as _json
        sent = {}

        class Resp:
            status_code = 200
            content = b'"YB123"'
            def json(self):
                return "YB123"

        class FakeHttp:
            def __init__(self, **kw):
                pass
            async def __aenter__(self):
                return self
            async def __aexit__(self, *a):
                return False
            async def request(self, method, path, json=None, headers=None):
                sent["path"] = path
                sent["body"] = json
                return Resp()

        client = NetimClient("BY124", "secret", environment="ote",
                             client_factory=lambda **kw: FakeHttp())
        client._session = "session-test"
        contact_id = run(client.create_contact(
            {"firstName": "Youssoupha", "lastName": "Ba", "country": "FR",
             "email": "contact@stockman.pro"}, owner=True))
        self.assertEqual(contact_id, "YB123")
        self.assertEqual(sent["path"], "/contact/")
        self.assertIn("contact", sent["body"])
        self.assertEqual(sent["body"]["contact"]["isOwner"], 1)
        self.assertEqual(sent["body"]["contact"]["country"], "FR")

    def test_ote_test_full_flow_fake_client(self):
        from ecommerce_netim import ote_test

        class FakeOte(FakeNetim):
            environment = "ote"
            base_url = "https://oterest.netim.com/1.0"
            registered = False

            async def _session_id(self):
                return "session-test"

            async def check(self, domain):
                return not self.registered

            async def register(self, domain, *, owner_id, admin_id, nameservers=None, duration=1):
                self.registered = True
                return {"status": "ok"}

        result = run(ote_test(FakeOte(), domain="stockman-test-1234.fr",
                              contact={"firstName": "Test", "lastName": "Stockman"}))
        self.assertTrue(result["ok"], result["steps"])
        steps = {s["step"]: s["ok"] for s in result["steps"]}
        self.assertTrue(steps["session"])
        self.assertTrue(steps["contact_enregistrement"])
        self.assertTrue(steps["echec_remboursement"])
        self.assertTrue(steps["renouvellement"])

    def test_ote_test_refuses_production(self):
        from ecommerce_netim import ote_test

        class FakeProd(FakeNetim):
            environment = "production"
            base_url = "https://rest.netim.com/1.0"

        with self.assertRaises(NetimError):
            run(ote_test(FakeProd(), domain="stockman-test-1234.fr", contact={}))

    def test_validate_owner_contact_rejects_incomplete_and_splits_name(self):
        from ecommerce_netim import validate_owner_contact

        with self.assertRaises(NetimError) as ctx:
            validate_owner_contact({}, owner_doc={"name": "Awa Diallo", "email": "awa@example.com"}, country="SN")
        self.assertEqual(ctx.exception.code, "incomplete_contact")
        self.assertIn("adresse", ctx.exception.message)

        ok = validate_owner_contact(
            {"address1": "12 Rue Carnot", "zipCode": "10000", "city": "Dakar"},
            owner_doc={"name": "Awa Diallo", "email": "awa@example.com", "phone": "771234567"},
            country="SN",
        )
        self.assertEqual(ok["firstName"], "Awa")
        self.assertEqual(ok["lastName"], "Diallo")
        self.assertEqual(ok["phone"], "+221 771234567")

    def test_add_years_safe_handles_leap_day(self):
        from datetime import datetime, timezone
        from ecommerce_netim import add_years_safe

        leap = datetime(2028, 2, 29, 12, 0, tzinfo=timezone.utc)
        nxt = add_years_safe(leap, 1)
        self.assertEqual((nxt.year, nxt.month, nxt.day), (2029, 2, 28))

    def test_configure_stockman_dns_calls_zone_endpoint(self):
        calls = []

        class FakeDnsClient(NetimClient):
            async def _call(self, method, path, *, body=None):
                calls.append((method, path, body))
                return {"status": "ok"}

        client = FakeDnsClient("RES", "pwd", environment="ote")
        res = run(client.configure_stockman_dns("maboutique.fr", [
            {"type": "A", "name": "@", "value": "76.76.21.21"},
            {"type": "CNAME", "name": "www", "value": "cname.vercel-dns.com"},
        ]))
        self.assertTrue(res["ok"])
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0][1], "/domain/maboutique.fr/zone/")
        self.assertEqual(calls[0][2]["subdomain"], "")
        self.assertEqual(calls[1][2]["subdomain"], "www")
        self.assertEqual(calls[1][2]["value"], "cname.vercel-dns.com.")


class TransferRequestTests(unittest.TestCase):
    def test_transfer_out_only_for_domain_registered_here(self):
        closed = normalize_settings(None)
        # Droit de sortie indépendant de l'interrupteur de vente.
        self.assertEqual(
            validate_transfer_request(closed, "Maboutique.com", "out", "FR",
                                      registered_domains=["maboutique.com"]),
            "maboutique.com")
        with self.assertRaises(NetimError) as ctx:
            validate_transfer_request(closed, "autre.com", "out", "FR",
                                      registered_domains=["maboutique.com"])
        self.assertEqual(ctx.exception.status, 403)
        self.assertEqual(ctx.exception.code, "domain_transfer_not_registered_here")

    def test_transfer_in_requires_open_extension(self):
        with self.assertRaises(NetimError) as ctx:
            validate_transfer_request(normalize_settings(None), "maboutique.com", "in", "FR")
        self.assertEqual(ctx.exception.code, "domain_purchase_closed")
        self.assertEqual(
            validate_transfer_request(OPEN, "maboutique.com", "in", "FR"),
            "maboutique.com")
        # Extension non ouverte pour ce pays : refusée aussi.
        with self.assertRaises(NetimError):
            validate_transfer_request(OPEN, "maboutique.sn", "in", "FR")

    def test_transfer_in_rejects_domain_already_here_and_bad_input(self):
        with self.assertRaises(NetimError) as ctx:
            validate_transfer_request(OPEN, "maboutique.com", "in", "FR",
                                      registered_domains=["maboutique.com"])
        self.assertEqual(ctx.exception.status, 409)
        with self.assertRaises(NetimError):
            validate_transfer_request(OPEN, "maboutique.com", "sideways", "FR")
        with self.assertRaises(NetimError):
            validate_transfer_request(OPEN, "pas-un-domaine", "in", "FR")
