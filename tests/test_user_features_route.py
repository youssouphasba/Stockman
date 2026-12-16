"""Régression : GET /api/user/features doit être servi par get_user_features.

Le bloc C avait inséré des helpers entre le décorateur de la route et la
fonction : la route pointait sur _enforce_restaurant_service_rules, répondait
422, et le mobile retombait en interface boutique pour les restaurants.
"""
import os
import sys
import unittest

os.environ.setdefault("USE_MOCK_DB", "true")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import server  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


class UserFeaturesRouteTest(unittest.TestCase):
    def test_route_endpoint_is_get_user_features(self):
        matches = [
            route for route in server.api_router.routes
            if getattr(route, "path", None) == "/api/user/features"
            and "GET" in (getattr(route, "methods", None) or set())
        ]
        self.assertEqual(len(matches), 1)
        self.assertIs(matches[0].endpoint, server.get_user_features)

    def test_unauthenticated_is_401_not_422(self):
        res = TestClient(server.app).get("/api/user/features")
        self.assertEqual(res.status_code, 401)


if __name__ == "__main__":
    unittest.main()
