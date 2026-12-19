import asyncio
import base64
import hashlib
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ["STOCKMAN_PUBLIC_ORIGIN"] = "https://app.stockman.pro"
os.environ["STOCKMAN_WEB_ORIGIN"] = "https://app.stockman.pro"

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import ai_connector  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402

REDIRECT = "https://client.example/callback"
VERIFIER = "verificateur-pkce-stockman-1234567890-abcdefghij"
CHALLENGE = base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).decode().rstrip("=")


class AiConnectorTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDatabase()
        self.merchant = SimpleNamespace(
            user_id="owner1", parent_user_id=None, account_id="acc1", role="shopkeeper",
            account_roles=["org_admin"], store_ids=["store1", "store2"], active_store_id="store1",
            is_demo=False, business_name="Boutique Une", currency="XOF", email="owner@example.com", name="Owner",
        )
        self.admin = SimpleNamespace(
            user_id="admin1", parent_user_id=None, account_id=None, role="superadmin",
            account_roles=[], store_ids=[], active_store_id=None, is_demo=False,
            email="admin@example.com", name="Admin",
        )
        self.current = self.merchant
        self.created_products = []

        async def require_auth(_request):
            return self.current

        async def require_superadmin(user):
            if user.role != "superadmin":
                raise HTTPException(status_code=403, detail="Interdit")
            return user

        async def rebuild_user(user_id, store_id, owner_id):
            self.assertEqual((user_id, owner_id), ("owner1", "owner1"))
            return SimpleNamespace(**{**self.merchant.__dict__, "active_store_id": store_id})

        async def create_product(_user, payload):
            self.created_products.append(payload)
            doc = {"product_id": "prod_new", "user_id": "owner1", "store_id": "store1", **payload}
            await self.db.products.insert_one(doc)
            return doc

        async def unused(*_args, **_kwargs):
            raise AssertionError("callback inattendu")

        async def admin_audit(_admin, _action, _payload):
            return None

        ai_connector.configure(
            self.db,
            require_auth=require_auth,
            require_superadmin=require_superadmin,
            is_org_admin=lambda user: user.role == "superadmin" or "org_admin" in user.account_roles,
            get_owner_id=lambda user: user.parent_user_id or user.user_id,
            rebuild_user=rebuild_user,
            create_product=create_product,
            update_product=unused,
            adjust_inventory=unused,
            create_customer=unused,
            update_customer=unused,
            update_order_status=unused,
            update_storefront=unused,
            refresh_denkma=unused,
            denkma_is_connected=lambda account: bool((account.get("ecommerce_denkma") or {}).get("connected")),
            admin_audit=admin_audit,
        )
        app = FastAPI()
        app.include_router(ai_connector.router)
        self.client = TestClient(app, raise_server_exceptions=False)
        asyncio.run(self.seed())

    async def seed(self):
        await self.db.stores.insert_many([
            {"store_id": "store1", "user_id": "owner1", "name": "Boutique Une"},
            {"store_id": "store2", "user_id": "owner1", "name": "Boutique Deux"},
        ])
        await self.db.business_accounts.insert_one({
            "account_id": "acc1", "owner_user_id": "owner1", "currency": "XOF",
            "ecommerce_slug": "boutique-une", "ecommerce_enabled": True,
            "ecommerce_site_name": "Boutique Une", "ecommerce_denkma": {"connected": False},
            "stripe_secret": "ne-doit-jamais-sortir",
        })
        await self.db.products.insert_many([
            {"product_id": "prod1", "user_id": "owner1", "store_id": "store1", "name": "Riz", "quantity": 4, "selling_price": 500, "is_active": True},
            {"product_id": "prod2", "user_id": "owner1", "store_id": "store2", "name": "Autre boutique", "quantity": 9, "is_active": True},
            {"product_id": "prod3", "user_id": "owner2", "store_id": "store1", "name": "Autre commerçant", "quantity": 9, "is_active": True},
        ])

    def enable(self):
        asyncio.run(self.db.platform_settings.update_one(
            {"key": "ai_connector"}, {"$set": {"key": "ai_connector", "enabled": True}}, upsert=True,
        ))

    def register(self, scopes="products:read products:write sales:read"):
        response = self.client.post("/api/oauth/register", json={
            "client_name": "Client IA de test",
            "redirect_uris": [REDIRECT],
            "scope": scopes,
        })
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()["client_id"]

    def authorize_params(self, client_id, scopes="products:read products:write"):
        return {
            "client_id": client_id,
            "redirect_uri": REDIRECT,
            "response_type": "code",
            "code_challenge": CHALLENGE,
            "code_challenge_method": "S256",
            "scope": scopes,
            "state": "etat-123",
            "resource": "https://app.stockman.pro/api/mcp",
        }

    def consent_and_token(self, scopes="products:read products:write", approved=None):
        client_id = self.register(scopes)
        params = self.authorize_params(client_id, scopes)
        response = self.client.post("/api/ai-connector/oauth/consent", json={
            **params,
            "store_id": "store1",
            "approved_scopes": approved or scopes.split(),
            "approved": True,
        })
        self.assertEqual(response.status_code, 200, response.text)
        query = parse_qs(urlparse(response.json()["redirect_url"]).query)
        self.assertEqual(query["state"], ["etat-123"])
        token = self.client.post("/api/oauth/token", data={
            "grant_type": "authorization_code",
            "client_id": client_id,
            "code": query["code"][0],
            "code_verifier": VERIFIER,
            "redirect_uri": REDIRECT,
            "resource": "https://app.stockman.pro/api/mcp",
        })
        self.assertEqual(token.status_code, 200, token.text)
        return client_id, query["code"][0], token.json()

    def test_platform_switch_closed_by_default(self):
        response = self.client.post("/api/oauth/register", json={"redirect_uris": [REDIRECT]})
        self.assertEqual(response.status_code, 503)
        status = self.client.get("/api/ai-connector/status")
        self.assertEqual(status.status_code, 200)
        self.assertFalse(status.json()["enabled"])
        self.assertEqual(status.json()["mcp_url"], "https://app.stockman.pro/api/mcp")

    def test_discovery_metadata(self):
        resource = self.client.get("/.well-known/oauth-protected-resource/api/mcp").json()
        self.assertEqual(resource["resource"], "https://app.stockman.pro/api/mcp")
        self.assertEqual(resource["authorization_servers"], ["https://app.stockman.pro/api/oauth"])
        server = self.client.get("/.well-known/oauth-authorization-server").json()
        self.assertEqual(server["code_challenge_methods_supported"], ["S256"])
        self.assertEqual(server["token_endpoint"], "https://app.stockman.pro/api/oauth/token")

    def test_redirect_uri_exact_and_pkce_required(self):
        self.enable()
        client_id = self.register()
        params = self.authorize_params(client_id)
        params["redirect_uri"] = REDIRECT + "/autre"
        self.assertEqual(self.client.get("/api/oauth/authorize", params=params, follow_redirects=False).status_code, 400)
        params = self.authorize_params(client_id)
        params["code_challenge_method"] = "plain"
        response = self.client.get("/api/oauth/authorize", params=params, follow_redirects=False)
        self.assertEqual(response.status_code, 302)
        self.assertIn("error=invalid_request", response.headers["location"])

    def test_consent_code_one_use_and_store_isolation(self):
        self.enable()
        client_id, code, tokens = self.consent_and_token()
        replay = self.client.post("/api/oauth/token", data={
            "grant_type": "authorization_code", "client_id": client_id, "code": code,
            "code_verifier": VERIFIER, "redirect_uri": REDIRECT,
            "resource": "https://app.stockman.pro/api/mcp",
        })
        self.assertEqual(replay.status_code, 400)
        headers = {"Authorization": f"Bearer {tokens['access_token']}"}
        result = self.client.post("/api/ai-connector/tools/search_products", headers=headers, json={})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual([item["product_id"] for item in result.json()["products"]], ["prod1"])
        self.assertNotIn("ne-doit-jamais-sortir", result.text)

    def test_scope_denial_write_confirmation_and_idempotence(self):
        self.enable()
        _client_id, _code, tokens = self.consent_and_token(
            scopes="products:read products:write", approved=["products:read"],
        )
        headers = {"Authorization": f"Bearer {tokens['access_token']}"}
        denied = self.client.post(
            "/api/ai-connector/tools/create_product", headers=headers,
            json={"name": "Huile", "confirm": True},
        )
        self.assertEqual(denied.status_code, 403)

        _client_id, _code, tokens = self.consent_and_token()
        headers = {"Authorization": f"Bearer {tokens['access_token']}"}
        unconfirmed = self.client.post(
            "/api/ai-connector/tools/create_product", headers=headers, json={"name": "Huile"},
        )
        self.assertEqual(unconfirmed.status_code, 400)
        payload = {"name": "Huile", "selling_price": 1000, "confirm": True, "idempotency_key": "creation-1"}
        first = self.client.post("/api/ai-connector/tools/create_product", headers=headers, json=payload)
        second = self.client.post("/api/ai-connector/tools/create_product", headers=headers, json=payload)
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(second.json(), first.json())
        self.assertEqual(len(self.created_products), 1)
        calls = self.db.ai_connector_calls.docs
        self.assertTrue(any(call["status"] == "denied" for call in calls))
        self.assertNotIn(tokens["access_token"], str(calls))

    def test_refresh_rotation_reuse_revokes_connection(self):
        self.enable()
        client_id, _code, tokens = self.consent_and_token()
        refreshed = self.client.post("/api/oauth/token", data={
            "grant_type": "refresh_token", "client_id": client_id,
            "refresh_token": tokens["refresh_token"],
        })
        self.assertEqual(refreshed.status_code, 200, refreshed.text)
        reuse = self.client.post("/api/oauth/token", data={
            "grant_type": "refresh_token", "client_id": client_id,
            "refresh_token": tokens["refresh_token"],
        })
        self.assertEqual(reuse.status_code, 400)
        headers = {"Authorization": f"Bearer {refreshed.json()['access_token']}"}
        self.assertEqual(
            self.client.post("/api/ai-connector/tools/search_products", headers=headers, json={}).status_code,
            401,
        )

    def test_merchant_revocation_and_mcp_protocol(self):
        self.enable()
        _client_id, _code, tokens = self.consent_and_token()
        headers = {"Authorization": f"Bearer {tokens['access_token']}"}
        initialized = self.client.post("/api/mcp", headers=headers, json={
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2025-06-18"},
        })
        self.assertEqual(initialized.json()["result"]["protocolVersion"], "2025-06-18")
        listed = self.client.post("/api/mcp", headers=headers, json={
            "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {},
        })
        self.assertEqual(
            {tool["name"] for tool in listed.json()["result"]["tools"]},
            {"search_products", "get_product", "create_product", "update_product"},
        )
        connections = self.client.get("/api/ai-connector/connections").json()["connections"]
        self.assertEqual(len(connections), 1)
        revoked = self.client.delete(f"/api/ai-connector/connections/{connections[0]['connection_id']}")
        self.assertEqual(revoked.status_code, 200)
        self.assertEqual(
            self.client.post("/api/ai-connector/tools/search_products", headers=headers, json={}).status_code,
            401,
        )

    def test_admin_switch_superadmin_only_and_aggregates(self):
        self.current = self.merchant
        self.assertEqual(self.client.get("/api/admin/ai-connector").status_code, 403)
        self.current = self.admin
        opened = self.client.put("/api/admin/ai-connector", json={"enabled": True})
        self.assertEqual(opened.status_code, 200, opened.text)
        self.assertTrue(opened.json()["enabled"])
        self.assertEqual(opened.json()["connections_active"], 0)

    def test_expired_code_refused(self):
        self.enable()
        client_id = self.register()
        params = self.authorize_params(client_id)
        response = self.client.post("/api/ai-connector/oauth/consent", json={
            **params, "store_id": "store1",
            "approved_scopes": ["products:read"], "approved": True,
        })
        code = parse_qs(urlparse(response.json()["redirect_url"]).query)["code"][0]
        self.db.ai_oauth_codes.docs[0]["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=1)
        token = self.client.post("/api/oauth/token", data={
            "grant_type": "authorization_code", "client_id": client_id, "code": code,
            "code_verifier": VERIFIER, "redirect_uri": REDIRECT,
            "resource": "https://app.stockman.pro/api/mcp",
        })
        self.assertEqual(token.status_code, 400)


if __name__ == "__main__":
    unittest.main()
