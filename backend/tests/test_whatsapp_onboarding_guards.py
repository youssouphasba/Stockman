import asyncio
import os
import sys
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017/stockman_test")
os.environ.setdefault("DB_NAME", "stockman_test")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-unit-tests-1234567890")

import whatsapp_stockman  # noqa: E402


def test_normalize_phone_deduplicates_doubled_country_calling_codes():
    assert whatsapp_stockman.normalize_phone("+2202209424600", "GM") == "2209424600"
    assert whatsapp_stockman.normalize_phone("+2202209424600") == "2209424600"
    assert whatsapp_stockman.normalize_phone("2202209424600", "GM") == "2209424600"
    assert whatsapp_stockman.normalize_phone("+221221771234567", "SN") == "221771234567"
    assert whatsapp_stockman.normalize_phone("+22322374334008", "ML") == "22374334008"
    assert whatsapp_stockman.normalize_phone("77 123 45 67", "SN") == "221771234567"
    assert whatsapp_stockman.normalize_phone("06 12 34 56 78", "FR") == "33612345678"


def test_is_otp_code_request_detection():
    assert whatsapp_stockman.is_otp_code_request("Envoie mon code") is True
    assert whatsapp_stockman.is_otp_code_request("Je n'ai pas reçu le code") is True
    assert whatsapp_stockman.is_otp_code_request("code OTP") is True
    assert whatsapp_stockman.is_otp_code_request("Send my code") is True
    assert whatsapp_stockman.is_otp_code_request("STOP") is False
    assert whatsapp_stockman.is_otp_code_request("Bonjour") is False


def test_send_template_deduplicates_welcome_per_phone():
    async def _run():
        fake_db = SimpleNamespace(
            whatsapp_customer_optouts=SimpleNamespace(find_one=AsyncMock(return_value=None)),
            whatsapp_deliveries=SimpleNamespace(
                find_one=AsyncMock(return_value={"_id": "already_sent_welcome"}),
            ),
        )
        svc = whatsapp_stockman.WhatsAppStockmanService(fake_db)
        svc.get_settings = AsyncMock(return_value={"enabled": True, "global_daily_cap": 500, "per_user_daily_cap": 7, "marketing_activation_cap": 3})
        svc.is_configured = MagicMock(return_value=True)
        svc.consent_allows = MagicMock(return_value="22374334008")
        svc._caps_allow = AsyncMock(return_value=None)

        res = await svc.send_template(
            {"user_id": "user_2", "name": "Ousmane Diallo", "phone": "+22374334008"},
            "welcome",
            "account_created",
        )
        assert res["status"] == "skipped"
        assert res["reason"] == "already_sent_to_phone"

    asyncio.run(_run())


def test_auto_reply_otp_request_issues_email_otp_and_guides_sms_users():
    async def _run():
        fake_db = SimpleNamespace(
            whatsapp_customer_optouts=SimpleNamespace(find_one=AsyncMock(return_value=None)),
            whatsapp_messages=SimpleNamespace(find_one=AsyncMock(return_value=None)),
        )
        issuer = AsyncMock(return_value="482910")
        svc = whatsapp_stockman.WhatsAppStockmanService(fake_db, otp_code_issuer=issuer)
        svc.get_settings = AsyncMock(return_value={"enabled": True})
        svc.is_configured = MagicMock(return_value=True)
        svc.send_text = AsyncMock(return_value={"message_id": "wam_1"})

        # Case 1: email verification pending -> issues OTP and replies with code
        await svc._auto_reply_otp_request(
            {"conversation_id": "conv_1"},
            {
                "user_id": "u_email",
                "name": "Ousmane",
                "email": "ousmane@example.com",
                "language": "fr",
                "required_verification": "email",
                "is_email_verified": False,
            },
            "22374334008",
            datetime.now(timezone.utc),
        )
        issuer.assert_awaited_once()
        sent_text = svc.send_text.await_args.args[1]
        assert "482910" in sent_text

        # Case 2: phone SMS verification pending -> explains SMS comes from app, not WhatsApp
        svc.send_text.reset_mock()
        await svc._auto_reply_otp_request(
            {"conversation_id": "conv_2"},
            {
                "user_id": "u_phone",
                "name": "Miral",
                "email": "miral@example.com",
                "language": "fr",
                "required_verification": "phone",
                "is_phone_verified": False,
            },
            "2209424600",
            datetime.now(timezone.utc),
        )
        sent_sms_text = svc.send_text.await_args.args[1]
        assert "SMS" in sent_sms_text
        assert "+2209424600" in sent_sms_text

    asyncio.run(_run())
