"""Régression : aucun fond de caisse inventé à l'ouverture.

Le champ mobile/web était pré-rempli à 20 000 FCFA : un appui sur
« Ouvrir la caisse » enregistrait un fond que l'utilisateur n'avait pas
saisi. L'ouverture exige désormais un montant explicite (0 accepté), et
une ouverture sans vente peut être annulée sans clôture Z.
"""
import os
import re
import sys
import unittest

os.environ.setdefault("USE_MOCK_DB", "true")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-only-123456")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import server  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

REPO = os.path.join(os.path.dirname(__file__), "..")


def read(rel):
    with open(os.path.join(REPO, rel), encoding="utf-8") as fh:
        return fh.read()


class CashSessionOpeningTest(unittest.TestCase):
    def test_no_prefilled_opening_cash_mobile_or_web(self):
        for rel in (
            "frontend/components/RestaurantZClosureCard.tsx",
            "web-app/src/components/RestaurantZClosurePanel.tsx",
        ):
            src = read(rel)
            self.assertNotIn("useState('20000')", src, rel)
            self.assertIn("useState('')", src, rel)
            self.assertIn("cancelCashSessionOpening", src, rel)

    def test_open_and_cancel_routes_exist(self):
        paths = {
            (getattr(r, "path", None), m)
            for r in server.api_router.routes
            for m in (getattr(r, "methods", None) or set())
        }
        self.assertIn(("/api/restaurant/cash-session/open", "POST"), paths)
        self.assertIn(("/api/restaurant/cash-session/cancel-opening", "POST"), paths)

    def test_unauthenticated_open_is_401(self):
        res = TestClient(server.app).post(
            "/api/restaurant/cash-session/open", json={"service_label": "Journée"}
        )
        self.assertEqual(res.status_code, 401)

    def test_backend_requires_explicit_opening_cash(self):
        src = read("backend/server.py")
        self.assertIn('body.get("opening_cash") is None', src)
        self.assertNotIn('float(body.get("opening_cash", 0))', src)
        # Annulation refusée dès qu'une vente existe.
        self.assertRegex(src, re.compile(r'sales_count"\] > 0'))


if __name__ == "__main__":
    unittest.main()
