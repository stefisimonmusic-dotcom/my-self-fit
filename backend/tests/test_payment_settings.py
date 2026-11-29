# Iteration 7: admin Payment settings (Razorpay TEST keys) rejection paths + iteration-6 fixes
# Only rejection paths are exercised: nothing must be saved into app_settings.
import os
import uuid

import pytest
import requests
from bson import ObjectId

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
ADMIN = {"email": "admin@projectself.app", "password": "Admin@12345"}
DEMO = {"email": "demo@projectself.app", "password": "Demo@12345"}
SECRET_WORDS = ["secret_enc", "webhook_enc", "key_secret", "\"webhook_secret\""]


def login(creds):
    r = requests.post(f"{BASE}/api/auth/login", json=creds, timeout=30)
    if r.status_code != 200:
        pytest.skip(f"login failed {creds['email']}: {r.status_code}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def admin_h():
    return login(ADMIN)


@pytest.fixture(scope="module")
def demo_h():
    return login(DEMO)


@pytest.fixture(scope="module")
def baseline(admin_h):
    return requests.get(f"{BASE}/api/admin/billing/config", headers=admin_h, timeout=30).json()


# --- GET config ---
class TestGetConfig:
    def test_admin_get_config_shape(self, admin_h):
        r = requests.get(f"{BASE}/api/admin/billing/config", headers=admin_h, timeout=30)
        assert r.status_code == 200
        d = r.json()
        # iteration 8: config split into test/live sections
        for k in ["mode", "checkout_available", "webhook_path", "test", "live"]:
            assert k in d, k
        for k in ["source", "key_id_hint", "has_secret", "has_webhook_secret", "env_locked"]:
            assert k in d["test"], k
        assert d["mode"] == "unconfigured"
        assert d["test"]["source"] is None and d["test"]["key_id_hint"] is None
        assert d["test"]["has_secret"] is False and d["checkout_available"] is False
        assert d["webhook_path"] == "/api/razorpay/webhook"
        for w in SECRET_WORDS:
            assert w not in r.text

    def test_demo_get_config_forbidden(self, demo_h):
        assert requests.get(f"{BASE}/api/admin/billing/config", headers=demo_h, timeout=30).status_code == 403

    def test_unauth_get_config(self):
        assert requests.get(f"{BASE}/api/admin/billing/config", timeout=30).status_code in (401, 403)


# --- POST config rejections ---
class TestSaveConfigRejections:
    def post(self, h, body):
        return requests.post(f"{BASE}/api/admin/billing/config", headers=h, json=body, timeout=40)

    def test_live_key_rejected(self, admin_h, baseline):
        r = self.post(admin_h, {"key_id": "rzp_live_TESTabcdef1234", "key_secret": "TEST_secret_x"})
        assert r.status_code == 422
        assert "Live keys can't be saved here" in r.json()["detail"]

    def test_non_test_prefix_rejected(self, admin_h, baseline):
        r = self.post(admin_h, {"key_id": "abc_TEST_123", "key_secret": "TEST_secret_x"})
        assert r.status_code == 422
        assert "rzp_test_" in r.json()["detail"]

    def test_key_id_without_secret(self, admin_h, baseline):
        r = self.post(admin_h, {"key_id": "rzp_test_TESTabcdef1234"})
        assert r.status_code == 422
        assert "both" in r.json()["detail"].lower()

    def test_secret_without_key_id(self, admin_h, baseline):
        r = self.post(admin_h, {"key_secret": "TEST_secret_only"})
        assert r.status_code == 422

    def test_invalid_test_keys_rejected_by_razorpay(self, admin_h, baseline):
        r = self.post(admin_h, {"key_id": "rzp_test_TESTfake" + uuid.uuid4().hex[:6], "key_secret": "TEST_" + uuid.uuid4().hex})
        assert r.status_code == 422, r.text
        assert "Razorpay rejected these keys" in r.json()["detail"]

    def test_too_long_key_id(self, admin_h, baseline):
        r = self.post(admin_h, {"key_id": "rzp_test_" + "x" * 80, "key_secret": "s"})
        assert r.status_code == 422

    def test_demo_cannot_save(self, demo_h):
        r = self.post(demo_h, {"key_id": "rzp_test_TESTabcdef1234", "key_secret": "TEST_x"})
        assert r.status_code == 403

    def test_nothing_saved_after_failures(self, admin_h, baseline):
        d = requests.get(f"{BASE}/api/admin/billing/config", headers=admin_h, timeout=30).json()
        assert d["mode"] == "unconfigured" and d["test"]["key_id_hint"] is None and d["test"]["has_secret"] is False
        assert d.get("updated_at") == baseline.get("updated_at")
        p = requests.get(f"{BASE}/api/billing/plans", timeout=30).json()
        assert p["checkout_available"] is False and p["key_id"] is None
        assert p["unavailable_reason"] == "Payments are not set up yet."

    def test_no_audit_entry_for_rejections(self, admin_h):
        a = requests.get(f"{BASE}/api/admin/billing/audit", headers=admin_h, timeout=30).json()
        assert not any(x["action"] in ("update_payment_settings", "update_test_payment_settings") for x in a)


# --- Iteration 6 fixes ---
class TestIteration6Fixes:
    def test_revoke_unknown_user_404(self, admin_h):
        r = requests.post(f"{BASE}/api/admin/billing/revoke-grants/{ObjectId()}", headers=admin_h, timeout=30)
        assert r.status_code == 404

    def test_revoke_invalid_id_404(self, admin_h):
        r = requests.post(f"{BASE}/api/admin/billing/revoke-grants/not-a-user", headers=admin_h, timeout=30)
        assert r.status_code == 404

    def test_webhook_non_json_400(self):
        r = requests.post(f"{BASE}/api/razorpay/webhook", data=b"not json {", headers={"X-Razorpay-Signature": "abc"}, timeout=30)
        assert r.status_code == 400

    def test_webhook_bad_sig_400(self):
        r = requests.post(f"{BASE}/api/razorpay/webhook", json={"event": "subscription.activated"},
                          headers={"X-Razorpay-Signature": "deadbeef"}, timeout=30)
        assert r.status_code == 400

    def test_demo_membership_complimentary(self, demo_h):
        m = requests.get(f"{BASE}/api/billing/me", headers=demo_h, timeout=30).json()
        assert m["tier"] == "pro" and m["source"] == "complimentary"

    def test_subscribe_503(self, demo_h):
        r = requests.post(f"{BASE}/api/billing/subscribe", headers=demo_h, json={"plan": "monthly"}, timeout=30)
        assert r.status_code == 503 and r.json()["detail"] == "Payments are not set up yet."
