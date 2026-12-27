import hashlib,hmac,os,sys,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
os.environ['JWT_SECRET']='test-secret'
from services import wave_service
import ecommerce_payment, restaurant_payments, mobile_money_platform
def test_secret_roundtrip():
    box=wave_service.SecretBox(); assert box.open(box.seal('wave_sn_prod_x'))=='wave_sn_prod_x'
def test_signature():
    raw=b'{"type":"checkout.session.completed"}'; t=str(int(time.time())); sig=hmac.new(b'secret',t.encode()+raw,hashlib.sha256).hexdigest()
    assert wave_service.verify_signature('secret',f't={t},v1={sig}',raw)
    assert not wave_service.verify_signature('secret',f't={t},v1=bad',raw)
def test_options_senegal_only():
    acc={'country_code':'SN','currency':'XOF','ecommerce_wave_api_key_encrypted':'x'}
    opts=restaurant_payments.payment_options(acc,mobile_money_offered=True)
    assert opts['wave']['qr_available'] is True
    assert ecommerce_payment.public_options(acc)['wallets'][0]['has_qr_api'] is True
    fr={'country_code':'FR','currency':'EUR','ecommerce_wave_api_key_encrypted':'x'}
    assert ecommerce_payment.mobile_money_offered(fr,'wave') is False
