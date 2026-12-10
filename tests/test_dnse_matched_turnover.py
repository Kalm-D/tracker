import importlib.util
import unittest
from datetime import datetime, timezone
from pathlib import Path

spec=importlib.util.spec_from_file_location('turnover',Path(__file__).resolve().parents[1]/'tracker-tools/dnse_matched_turnover.py')
M=importlib.util.module_from_spec(spec)
spec.loader.exec_module(M)

class ProfileTest(unittest.TestCase):
    def setUp(self):
        self.row={'symbol':'Z01','time':'2026-12-09','boardId':'G1','price':21.35,'accumulatedVol':500,'buyVol':200,'sellVol':250,'unknownVol':50}
    def test_weighted_exact_cash_does_not_use_closing_price(self):
        self.assertEqual(M.aggregate({'volumeProfile':[self.row,{**self.row,'price':21.4}]},'Z01','2026-12-09'),(21375000,1000))
    def test_reject_wrong_key_or_scope_and_duplicate_price(self):
        for patch in ({'boardId':'T1'},{'time':'2026-12-08'},{'symbol':'Z02'},{'unknownVol':0},{'price':'NaN'}):
            with self.assertRaises(ValueError):
                M.aggregate({'volumeProfile':[{**self.row,**patch}]},'Z01','2026-12-09')
        with self.assertRaises(ValueError):
            M.aggregate({'volumeProfile':[self.row,self.row]},'Z01','2026-12-09')
        self.assertIsNone(M.aggregate({'volumeProfile':[]},'Z01','2026-12-09'))
    def test_must_be_closed_and_fresh_signature_fields(self):
        now=datetime(2026,12,9,7,30,tzinfo=timezone.utc)
        with self.assertRaises(ValueError):
            M.require_closed('2026-12-09',now)
        M.require_closed('2026-12-08',now)
        h=M.auth_headers('fake_test_key','fixture-secret','/price/Z01/trades/volume-profile',now,'0'*32)
        self.assertEqual(h['X-Aux-Date'],h['Date'])
        self.assertIn('nonce="'+'0'*32+'"',h['X-Signature'])
        self.assertNotIn('fixture-secret',h['X-Signature'])
