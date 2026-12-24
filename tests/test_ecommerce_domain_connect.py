import asyncio
import base64
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import ecommerce_domain_connect as dc  # noqa: E402


def make_keypair():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode()
    return key, pem


class FakeResponse:
    def __init__(self, status_code, payload):
        self.status_code = status_code
        self._payload = payload
        self.content = json.dumps(payload).encode()

    def json(self):
        return self._payload


class FakeClient:
    """Réponses simulées des endpoints Domain Connect d'un fournisseur."""

    def __init__(self, *, settings_status=200, template_status=200,
                 provider_id="cloudflare.com"):
        self.settings_status = settings_status
        self.template_status = template_status
        self.provider_id = provider_id
        self.urls = []

    async def get(self, url, headers=None):
        self.urls.append(url)
        if url.endswith("/settings"):
            return FakeResponse(self.settings_status, {
                "providerId": self.provider_id,
                "providerName": "Cloudflare",
                "urlSyncUX": "https://dash.cloudflare.com/domainconnect",
                "urlAPI": "https://api.cloudflare.com/client/v4/dns/domainconnect",
            })
        return FakeResponse(self.template_status, {"providerId": "stockman.pro"})


def run(coro):
    return asyncio.run(coro)


async def public_host(_host):
    return True


TXT_ANSWERS = [{"data": '"api.cloudflare.com/client/v4/dns/domainconnect"'}]


class SigningTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key, cls.pem = make_keypair()
        cls.env = {
            "DOMAIN_CONNECT_SERVICE_ID": "storefront",
            # Railway stocke souvent le PEM sur une ligne avec des \n littéraux.
            "DOMAIN_CONNECT_PRIVATE_KEY": cls.pem.replace("\n", "\\n"),
            "DOMAIN_CONNECT_LIVE_PROVIDERS": "cloudflare.com",
        }

    def test_signed_url_sig_last_and_verifies(self):
        url = dc.build_apply_url(
            "https://dash.cloudflare.com/domainconnect", "maboutique.com", env=self.env)
        self.assertIsNotNone(url)
        self.assertTrue(url.startswith(
            "https://dash.cloudflare.com/domainconnect/v2/domainTemplates/"
            "providers/stockman.pro/services/storefront/apply?"))
        query = urlsplit(url).query
        signed, signature = query.rsplit("&sig=", 1)
        # sig est le dernier paramètre ; key=_dck1 est dans la partie signée.
        self.assertTrue(signed.endswith("&key=_dck1"))
        self.assertIn("domain=maboutique.com", signed)
        self.assertIn("redirect_uri=https%3A%2F%2Fapp.stockman.pro%2F%3Fdomain_connect%3Dreturn", signed)
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import padding

        self.key.public_key().verify(
            base64.b64decode(unquote(signature)), signed.encode(),
            padding.PKCS1v15(), hashes.SHA256())

    def test_www_normalized_to_apex(self):
        url = dc.build_apply_url(
            "https://dash.cloudflare.com/domainconnect", "www.maboutique.com", env=self.env)
        self.assertIn("domain=maboutique.com", url)

    def test_no_link_without_service_or_key(self):
        base = "https://dash.cloudflare.com/domainconnect"
        # Poser seulement le service donnerait un lien non signé refusé.
        self.assertIsNone(dc.build_apply_url(base, "maboutique.com", env={
            "DOMAIN_CONNECT_SERVICE_ID": "storefront"}))
        self.assertIsNone(dc.build_apply_url(base, "maboutique.com", env={
            "DOMAIN_CONNECT_PRIVATE_KEY": self.pem}))
        self.assertIsNone(dc.build_apply_url(base, "maboutique.com", env={
            "DOMAIN_CONNECT_SERVICE_ID": "autre",
            "DOMAIN_CONNECT_PRIVATE_KEY": self.pem}))
        self.assertIsNone(dc.build_apply_url(base, "maboutique.com", env={
            "DOMAIN_CONNECT_SERVICE_ID": "storefront",
            "DOMAIN_CONNECT_PRIVATE_KEY": "pas-une-cle"}))
        self.assertFalse(dc.configured({"DOMAIN_CONNECT_SERVICE_ID": "storefront"}))
        self.assertTrue(dc.configured(self.env))

    def test_subdomain_never_applies_apex_template(self):
        self.assertIsNone(dc.build_apply_url(
            "https://dash.cloudflare.com/domainconnect",
            "boutique.maboutique.com", env=self.env))
        self.assertFalse(dc.is_apex_domain("boutique.maboutique.com"))
        self.assertTrue(dc.is_apex_domain("maboutique.com"))
        self.assertTrue(dc.is_apex_domain("www.maboutique.com"))
        self.assertTrue(dc.is_apex_domain("maboutique.com.sn"))

    def test_non_https_base_refused(self):
        self.assertIsNone(dc.build_apply_url(
            "http://dash.cloudflare.com/domainconnect", "maboutique.com", env=self.env))


class DiscoveryTests(unittest.TestCase):
    env = {"DOMAIN_CONNECT_LIVE_PROVIDERS": "cloudflare.com"}

    def discover(self, client, env=None):
        async def answers(_name, _type):
            return TXT_ANSWERS

        with patch.object(dc, "_host_is_public", public_host):
            return run(dc.discover(client, "maboutique.com",
                                   env=self.env if env is None else env, doh_answers=answers))

    def test_template_served_by_live_provider(self):
        result = self.discover(FakeClient())
        self.assertTrue(result["detected"])
        self.assertTrue(result["template_supported"])
        self.assertEqual(result["url_sync_ux"], "https://dash.cloudflare.com/domainconnect")
        self.assertIsNone(result["fallback_reason"])

    def test_provider_not_live_no_button(self):
        # Modèle servi à un compte de test seulement : pas de bouton tant que
        # le fournisseur n'est pas déclaré en production.
        result = self.discover(FakeClient(), env={})
        self.assertFalse(result["template_supported"])
        self.assertEqual(result["fallback_reason"], dc.FALLBACK_PROVIDER_NOT_LIVE)

    def test_template_not_onboarded(self):
        result = self.discover(FakeClient(template_status=404))
        self.assertFalse(result["template_supported"])
        self.assertEqual(result["fallback_reason"], dc.FALLBACK_TEMPLATE_UNSUPPORTED)

    def test_no_domainconnect_record(self):
        async def answers(_name, _type):
            return []

        result = run(dc.discover(FakeClient(), "maboutique.com",
                                 env=self.env, doh_answers=answers))
        self.assertFalse(result["detected"])
        self.assertEqual(result["fallback_reason"], dc.FALLBACK_NO_PROVIDER)

    def test_parse_txt(self):
        self.assertEqual(dc.parse_domainconnect_txt(TXT_ANSWERS),
                         "api.cloudflare.com/client/v4/dns/domainconnect")
        self.assertIsNone(dc.parse_domainconnect_txt([{"data": '"pas un hote"'}]))
        self.assertIsNone(dc.parse_domainconnect_txt([]))


class TemplateFileTests(unittest.TestCase):
    def test_template_matches_signed_flow(self):
        path = ROOT / "backend" / "docs" / "domain-connect" / "stockman.pro.storefront.json"
        template = json.loads(path.read_text())
        self.assertEqual(template["providerId"], "stockman.pro")
        self.assertEqual(template["serviceId"], "storefront")
        self.assertEqual(template["syncPubKeyDomain"], "stockman.pro")
        self.assertEqual(template["syncRedirectDomain"], "app.stockman.pro")
        self.assertIs(template["syncBlock"], False)
        self.assertIs(template["hostRequired"], False)
        records = {(r["type"], r["host"]): r["pointsTo"] for r in template["records"]}
        self.assertEqual(records[("A", "@")], "76.76.21.21")
        self.assertEqual(records[("CNAME", "www")], "cname.vercel-dns.com")


if __name__ == "__main__":
    unittest.main()
