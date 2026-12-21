import asyncio
import pathlib
import sys
import unittest

BACKEND = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import platform_modules  # noqa: E402


class FakeCollection:
    def __init__(self, doc=None):
        self.doc = doc

    async def find_one(self, *_args, **_kwargs):
        return self.doc


class FakeDb:
    def __init__(self, policy=None):
        self.platform_settings = FakeCollection(policy)


class Bloc2Test(unittest.TestCase):
    def test_supplier_portal_follows_global_switch(self):
        platform_modules.invalidate_cache()
        access = asyncio.run(platform_modules.access_for_account(
            FakeDb({"modules": {"suppliers": {"default": False}}}),
            None, None, None, role="supplier",
        ))
        self.assertFalse(access["suppliers"])
        platform_modules.invalidate_cache()
        access = asyncio.run(platform_modules.access_for_account(
            FakeDb({"modules": {"suppliers": {"default": True}}}),
            None, None, None, role="supplier",
        ))
        self.assertTrue(access["suppliers"])

    def test_security_rules_present_in_source(self):
        server = (BACKEND / "server.py").read_text(encoding="utf-8")
        orange = (BACKEND / "routes" / "orange_money.py").read_text(encoding="utf-8")
        self.assertIn('/auth/password-reset/request', server)
        self.assertIn('/auth/password-reset/confirm', server)
        self.assertIn('password_reset_token_digest', server)
        # Regression crash production 21 dec. 2026 : les modeles doivent etre
        # definis avant les routes, sinon FastAPI leve NameError a l'import.
        self.assertLess(server.index('class PasswordResetRequest(BaseModel):'), server.index('/auth/password-reset/request'))
        self.assertLess(server.index('class PasswordResetConfirm(BaseModel):'), server.index('/auth/password-reset/confirm'))
        self.assertRegex(server, r'get_ecommerce_stats[\s\S]{0,200}require_permission\("accounting", "read"\)')
        self.assertNotIn('_allowed_origins = list(set(_allowed_origins + _localhost_origins))', server)
        self.assertIn('idem:{tenant_key}:', server)
        self.assertIn('mobile_money_offered(account_doc)', orange)
        self.assertIn('uniquement pour les boutiques au Sénégal en XOF', orange)


if __name__ == "__main__":
    unittest.main()
