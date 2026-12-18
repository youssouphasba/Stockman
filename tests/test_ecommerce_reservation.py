import asyncio
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import ecommerce_reservation as reservation  # noqa: E402
import ecommerce_sale  # noqa: E402
from fake_mongo import FakeDatabase  # noqa: E402


def run(coro):
    return asyncio.run(coro)


NOW = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)


class ReservationPolicyTests(unittest.TestCase):
    def test_defaults_and_bounds(self):
        self.assertEqual(reservation.settings_of({}), {"enabled": True, "unpaid_expiry_hours": 24})
        self.assertEqual(reservation.settings_of({"ecommerce_reservation_settings": {"unpaid_expiry_hours": 9999}})["unpaid_expiry_hours"], 168)
        with self.assertRaises(reservation.ReservationError):
            reservation.validate_settings({"unpaid_expiry_hours": 0}, {})
        with self.assertRaises(reservation.ReservationError):
            reservation.validate_settings({"unpaid_expiry_hours": 1.5}, {})
        self.assertEqual(
            reservation.validate_settings({"unpaid_expiry_hours": 48}, {}),
            {"enabled": True, "unpaid_expiry_hours": 48},
        )

    def test_expiry_by_payment_method(self):
        settings = {"enabled": True, "unpaid_expiry_hours": 24}
        self.assertEqual(reservation.expiry_for(settings, "wave", NOW), NOW + timedelta(hours=24))
        self.assertEqual(reservation.expiry_for(settings, "orange_money", NOW), NOW + timedelta(hours=24))
        # Stripe : plafond de 2 heures, sa session de paiement dure 30 minutes.
        self.assertEqual(reservation.expiry_for(settings, "stripe", NOW), NOW + timedelta(hours=2))
        self.assertEqual(
            reservation.expiry_for({"enabled": True, "unpaid_expiry_hours": 1}, "stripe", NOW),
            NOW + timedelta(hours=1),
        )
        # Paiement à la livraison et réservation coupée : jamais d'expiration automatique.
        self.assertIsNone(reservation.expiry_for(settings, "on_delivery", NOW))
        self.assertIsNone(reservation.expiry_for({"enabled": False, "unpaid_expiry_hours": 24}, "wave", NOW))

    def order(self, **overrides):
        base = {
            "status": "pending",
            "payment": {"method": "wave", "status": "awaiting"},
            "stock_reservation_expires_at": NOW - timedelta(minutes=1),
        }
        base.update(overrides)
        return base

    def test_only_unpaid_pending_orders_expire(self):
        self.assertTrue(reservation.is_expired(self.order(), NOW))
        self.assertFalse(reservation.is_expired(self.order(stock_reservation_expires_at=NOW + timedelta(hours=1)), NOW))
        # Ancienne commande sans échéance : jamais annulée après coup.
        self.assertFalse(reservation.is_expired(self.order(stock_reservation_expires_at=None), NOW))
        # Le client dit avoir payé : la réservation tient pendant la vérification du commerçant.
        self.assertFalse(reservation.is_expired(self.order(payment={"method": "wave", "status": "declared"}), NOW))
        self.assertFalse(reservation.is_expired(self.order(payment={"method": "wave", "status": "paid"}), NOW))
        # Prise en charge par le commerçant, paiement à la livraison, Stripe en confirmation différée.
        self.assertFalse(reservation.is_expired(self.order(status="confirmed"), NOW))
        self.assertFalse(reservation.is_expired(self.order(payment={"method": "on_delivery", "status": "awaiting"}), NOW))
        self.assertFalse(reservation.is_expired(
            self.order(payment={"method": "stripe", "status": "awaiting", "checkout_status": "processing"}), NOW))
        self.assertFalse(reservation.is_expired(self.order(sale_id="sale_1"), NOW))


class ReservationStockTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDatabase()
        run(self.db.products.insert_one({
            "product_id": "p1", "user_id": "u1", "store_id": "s1", "name": "Produit p1", "quantity": 1.0,
            "variants": [{"variant_id": "v1", "name": "Rouge", "quantity": 1.0},
                         {"variant_id": "v2", "name": "Bleu", "quantity": 0.0}],
        }))

    async def record(self, product, quantity, before, after):
        await self.db.stock_movements.insert_one({
            "source_type": "ecommerce_order", "source_id": product.get("_order_id"),
            "product_id": product["product_id"], "variant_id": product.get("variant_id"),
            "quantity": quantity, "released_at": None,
        })

    def recorder(self, order_id, source_type="ecommerce_order"):
        async def record(product, quantity, before, after):
            await self.db.stock_movements.insert_one({
                "source_type": source_type, "source_id": order_id,
                "product_id": product["product_id"], "variant_id": product.get("variant_id"),
                "quantity": quantity, "released_at": None,
            })
        return record

    def make_order(self, order_id, variant_id="v1", quantity=1):
        order = {
            "order_id": order_id, "user_id": "u1", "store_id": "s1", "status": "pending",
            "payment": {"method": "wave", "status": "awaiting"},
            "items": [{"product_id": "p1", "variant_id": variant_id, "quantity": quantity}],
        }
        run(self.db.ecommerce_orders.insert_one(dict(order)))
        return order

    def quantities(self):
        product = self.db.products.docs[0]
        return product["quantity"], {v["variant_id"]: v["quantity"] for v in product["variants"]}

    def reserve(self, order, expires_at=None):
        return ecommerce_sale.reserve(
            self.db, order, owner_id="u1", store_id="s1",
            record_movement=self.recorder(order["order_id"]), clock=lambda: NOW, expires_at=expires_at,
        )

    def test_two_orders_cannot_reserve_the_last_variant(self):
        first, second = self.make_order("eord_1"), self.make_order("eord_2")

        async def both():
            return await asyncio.gather(
                self.reserve(first, NOW + timedelta(hours=24)),
                self.reserve(second, NOW + timedelta(hours=24)),
                return_exceptions=True,
            )

        results = run(both())
        self.assertEqual(sorted(isinstance(r, ecommerce_sale.SaleError) for r in results), [False, True])
        # Le dernier article n'est sorti qu'une fois : produit et variante à zéro, jamais négatifs.
        self.assertEqual(self.quantities(), (0.0, {"v1": 0.0, "v2": 0.0}))
        self.assertEqual(len(self.db.stock_movements.docs), 1)

    def test_reserve_is_idempotent_and_expiry_release_restores_once(self):
        order = self.make_order("eord_1")
        run(self.reserve(order, NOW + timedelta(hours=24)))
        run(self.reserve(order, NOW + timedelta(hours=24)))
        self.assertEqual(self.quantities(), (0.0, {"v1": 0.0, "v2": 0.0}))
        stored = self.db.ecommerce_orders.docs[0]
        self.assertEqual(stored["stock_reservation_expires_at"], NOW + timedelta(hours=24))

        async def release():
            return await ecommerce_sale.release(
                self.db, stored, owner_id="u1", store_id="s1",
                record_return=self.recorder("eord_1", "ecommerce_release"), clock=lambda: NOW + timedelta(hours=25),
            )

        self.assertEqual(run(release()), 1)
        self.assertEqual(run(release()), 0)
        self.assertEqual(self.quantities(), (1.0, {"v1": 1.0, "v2": 0.0}))
        self.assertNotIn("stock_reservation_expires_at", self.db.ecommerce_orders.docs[0])

    def test_paid_reservation_converts_to_sale_without_second_decrement(self):
        order = self.make_order("eord_1")
        run(self.reserve(order, NOW + timedelta(hours=24)))
        # Paiement confirmé : l'échéance tombe, le stock ne bouge pas.
        run(self.reserve(order, None))
        self.assertEqual(self.quantities(), (0.0, {"v1": 0.0, "v2": 0.0}))
        self.assertIsNone(self.db.ecommerce_orders.docs[0]["stock_reservation_expires_at"])

        sales = []

        async def record_sale(sale_id, current, lines):
            sales.append(sale_id)
            await self.db.sales.insert_one({"sale_id": sale_id})

        stored = dict(self.db.ecommerce_orders.docs[0])
        done = run(ecommerce_sale.convert(
            self.db, stored, owner_id="u1", store_id="s1", record_sale=record_sale,
            record_movement=self.recorder("eord_1"), clock=lambda: NOW,
        ))
        self.assertEqual(done["status"], "delivered")
        self.assertEqual(self.quantities(), (0.0, {"v1": 0.0, "v2": 0.0}))
        self.assertEqual(len(sales), 1)
        self.assertEqual(len([m for m in self.db.stock_movements.docs if m.get("released_at") is None]), 1)


if __name__ == "__main__":
    unittest.main()
