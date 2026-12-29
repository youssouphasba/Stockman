import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017/stockman_test")
os.environ.setdefault("DB_NAME", "stockman_test")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-1234567890")

import server  # noqa: E402


def test_empty_store_returns_pending_neutral_health_score():
    products = [
        {
            "product_id": "p1",
            "has_variants": True,
            "purchase_price": 0,
            "variants": [
                {"variant_id": "v1", "quantity": 0, "purchase_price": 0},
                {"variant_id": "v2", "quantity": 0, "purchase_price": 0},
            ],
        }
    ]
    stock_val, p_costs, v_costs, has_cost = server._compute_product_stock_value_and_costs(products)
    assert stock_val == 0.0
    assert has_cost is False

    cur = server._extract_sales_health_metrics([], product_cost_map=p_costs, variant_cost_map=v_costs)
    prev = server._extract_sales_health_metrics([], product_cost_map=p_costs, variant_cost_map=v_costs)
    res = server._evaluate_business_health_components(
        current_metrics=cur,
        prev_metrics=prev,
        stock_value=stock_val,
        total_debt=0.0,
    )
    assert res["has_sufficient_data"] is False
    assert res["color"] == "neutral"
    assert res["grade"] == "en_attente"
    assert res["score"] == 0
    assert res["debt_points"] == 0
    assert res["trend_points"] == 0


def test_uncosted_imported_products_do_not_fake_100_percent_margin():
    products = [{"product_id": "p1", "quantity": 10, "purchase_price": 0}]
    stock_val, p_costs, v_costs, has_cost = server._compute_product_stock_value_and_costs(products)
    assert has_cost is False

    sales = [
        {
            "total_amount": 15000,
            "items": [{"product_id": "p1", "quantity": 3, "selling_price": 5000, "purchase_price": 0, "total": 15000}],
        }
    ]
    cur = server._extract_sales_health_metrics(sales, product_cost_map=p_costs, variant_cost_map=v_costs)
    prev = server._extract_sales_health_metrics([], product_cost_map=p_costs, variant_cost_map=v_costs)
    res = server._evaluate_business_health_components(
        current_metrics=cur,
        prev_metrics=prev,
        stock_value=stock_val,
        total_debt=0.0,
    )
    assert res["has_sufficient_data"] is True
    assert res["margin_has_cost_data"] is False
    assert res["margin_points"] == 0
    assert res["debt_points"] == 20
    assert res["trend_points"] == 21
    assert res["score"] == (
        res["margin_points"] + res["rotation_points"] + res["debt_points"] + res["trend_points"]
    )


def test_variant_stock_value_and_weighted_points_stay_within_bounds():
    products = [
        {
            "product_id": "p1",
            "has_variants": True,
            "purchase_price": 2000,
            "variants": [
                {"variant_id": "v1", "quantity": 5, "purchase_price": 3000},
                {"variant_id": "v2", "quantity": 3, "purchase_price": 4000},
            ],
        }
    ]
    stock_val, p_costs, v_costs, has_cost = server._compute_product_stock_value_and_costs(products)
    assert stock_val == 5 * 3000 + 3 * 4000
    assert has_cost is True

    sales_cur = [
        {
            "total_amount": 60000,
            "items": [{"product_id": "p1", "variant_id": "v1", "quantity": 10, "selling_price": 6000, "purchase_price": 3000, "total": 60000}],
        }
    ]
    sales_prev = [
        {
            "total_amount": 50000,
            "items": [{"product_id": "p1", "variant_id": "v1", "quantity": 10, "selling_price": 5000, "purchase_price": 3000, "total": 50000}],
        }
    ]
    cur = server._extract_sales_health_metrics(sales_cur, product_cost_map=p_costs, variant_cost_map=v_costs)
    prev = server._extract_sales_health_metrics(sales_prev, product_cost_map=p_costs, variant_cost_map=v_costs)
    res = server._evaluate_business_health_components(
        current_metrics=cur,
        prev_metrics=prev,
        stock_value=stock_val,
        total_debt=3000.0,
    )
    assert 0 <= res["margin_points"] <= 30
    assert 0 <= res["rotation_points"] <= 20
    assert 0 <= res["debt_points"] <= 20
    assert 0 <= res["trend_points"] <= 30
    assert res["margin_points"] == 30  # 50% margin -> 30/30
    assert res["has_previous_period"] is True
    assert res["score"] == (
        res["margin_points"] + res["rotation_points"] + res["debt_points"] + res["trend_points"]
    )


from starlette.requests import Request

def test_dashboard_prediction_empty_and_active_sales():
    async def _run():
        fake_user = SimpleNamespace(
            user_id="owner_test_1",
            role="shopkeeper",
            account_roles=["owner"],
            parent_user_id=None,
            active_store_id="store_test_1",
            store_ids=["store_test_1"],
            plan="enterprise",
            effective_plan="enterprise",
            created_at=datetime.now(timezone.utc),
        )
        fake_req = Request(
            {
                "type": "http",
                "method": "GET",
                "path": "/api/ai/dashboard-prediction",
                "headers": [],
                "client": ("127.0.0.1", 8000),
            }
        )

        def make_cursor(docs):
            cursor = MagicMock()
            cursor.to_list = AsyncMock(return_value=docs)
            return cursor

        fake_db = SimpleNamespace(
            stores=SimpleNamespace(find_one=AsyncMock(return_value={"created_at": datetime.now(timezone.utc)})),
            sales=SimpleNamespace(find=MagicMock()),
        )

        with (
            patch.object(server, "db", fake_db),
            patch.object(server, "ensure_enterprise_mobile_dashboard_advanced_allowed"),
            patch.object(server, "check_ai_limit", new=AsyncMock()),
            patch.object(server, "track_ai_usage", new=AsyncMock()),
            patch.object(server.ai_governance, "cache_get", return_value=None),
            patch.object(server.ai_governance, "cache_set"),
        ):
            # 1) Brand-new store with 0 sales -> insufficient confidence, 0 projected
            fake_db.sales.find = MagicMock(side_effect=[make_cursor([]), make_cursor([]), make_cursor([])])
            empty_pred = await server.ai_dashboard_prediction(fake_req, user=fake_user)
            assert empty_pred["has_sufficient_data"] is False
            assert empty_pred["confidence"] == "insufficient"
            assert empty_pred["projected_revenue"] == 0

            # 2) Store created 3 days ago with sales -> real non-zero projection!
            now = datetime.now(timezone.utc)
            three_days_ago = max(now - timedelta(days=2), now.replace(day=1, hour=0, minute=0, second=0, microsecond=0))
            month_sales = [
                {
                    "total_amount": 20000,
                    "created_at": three_days_ago,
                    "items": [{"product_id": "p1", "quantity": 2, "selling_price": 10000, "total": 20000}],
                },
                {
                    "total_amount": 30000,
                    "created_at": now,
                    "items": [{"product_id": "p1", "quantity": 3, "selling_price": 10000, "total": 30000}],
                },
            ]
            fake_db.stores.find_one = AsyncMock(return_value={"created_at": three_days_ago})
            fake_db.sales.find = MagicMock(side_effect=[make_cursor(month_sales), make_cursor([]), make_cursor([])])
            active_pred = await server.ai_dashboard_prediction(fake_req, user=fake_user)
            assert active_pred["has_sufficient_data"] is True
            assert active_pred["current_revenue"] == 50000
            assert active_pred["projected_revenue"] >= 50000
            assert active_pred["has_prev_month"] is False
            assert active_pred["confidence"] in ("low", "medium", "high")

    asyncio.run(_run())
