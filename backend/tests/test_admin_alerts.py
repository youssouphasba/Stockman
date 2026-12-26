import asyncio, sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import admin_alerts
class Cursor:
    def __init__(self, rows): self.rows=rows
    def sort(self,*a): return self
    def limit(self,*a): return self
    async def to_list(self,*a): return self.rows
class Coll:
    def __init__(self, rows=None): self.rows=rows or []; self.inserted=[]
    async def find_one(self,*a,**k): return None
    def find(self,*a,**k): return Cursor(self.rows)
    async def count_documents(self,*a,**k): return 0
    async def insert_one(self,doc): self.inserted.append(doc)
    async def update_one(self,*a,**k): pass
class DB:
    def __init__(self): self.app_settings=Coll(); self.users=Coll(); self.admin_alert_deliveries=Coll()
class Notif:
    def __init__(self): self.email_calls=0; self.recipients=None
    async def send_email_notification(self,recipients,*a,**k):
        self.email_calls+=1; self.recipients=recipients; return self.email_calls>=3
    async def send_push_notification(self,*a,**k): return {"ok":False,"reason":"no_token"}
class AdminAlertsTests(unittest.TestCase):
    def test_signup_fallback_and_retry(self):
        db=DB(); notif=Notif(); svc=admin_alerts.AdminAlertService(db,notif)
        async def run():
            orig=admin_alerts.asyncio.sleep
            admin_alerts.asyncio.sleep=lambda *_: orig(0)
            try: return await svc.notify("signup","Nouvelle inscription","Corps",dedupe_key="signup:test")
            finally: admin_alerts.asyncio.sleep=orig
        result=asyncio.run(run())
        self.assertEqual(result["status"],"sent")
        self.assertEqual(notif.recipients,["contact@stockman.pro"])
        self.assertEqual(notif.email_calls,3)
        doc=db.admin_alert_deliveries.inserted[0]
        self.assertTrue(doc["fallback_email_used"]); self.assertEqual(doc["channels"]["email"]["attempts"],3)
if __name__=="__main__": unittest.main()
