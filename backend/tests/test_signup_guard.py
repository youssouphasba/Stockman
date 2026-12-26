import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import signup_guard
UA="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile"
class SignupGuardTests(unittest.TestCase):
    def assess(self, **kw):
        base=dict(name="Wallace Pittman", email="wallacepittman.84297@gmail.com", phone=None, country_code="FR", user_agent=UA)
        base.update(kw); return signup_guard.assess_signup(**base)
    def test_generated_gmail_without_phone_requires_verification(self):
        r=self.assess(); self.assertEqual(r["decision"],"verify_phone"); self.assertIn("missing_phone",r["reasons"])
    def test_generated_gmail_with_coherent_phone_not_blocked(self):
        r=self.assess(phone="+33612345678"); self.assertEqual(r["decision"],"allow")
    def test_generated_gmail_burst_blocked(self):
        self.assertEqual(self.assess(same_source_last_hour=4)["decision"],"block")
    def test_generated_gmail_automation_blocked(self):
        self.assertEqual(self.assess(user_agent="HeadlessChrome")["decision"],"block")
    def test_honeypot_blocked(self):
        self.assertEqual(self.assess(email="marie@boutique.fr",phone="+33612345678",honeypot="x")["decision"],"block")
    def test_normal_signup_allowed(self):
        self.assertEqual(self.assess(name="Marie",email="marie@boutique.fr",phone="+33612345678")["decision"],"allow")
if __name__=="__main__": unittest.main()
