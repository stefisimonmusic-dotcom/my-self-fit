# Iteration 8: admin dashboard billing endpoints + private beta (invite-only sign-up)
# Creates TEST users/invites only (exact emails written to /tmp/iter8_test_emails.txt for cleanup).
import os
import uuid

import pytest
import requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
ADMIN = {"email": "admin@projectself.app", "password": "Admin@12345"}
DEMO = {"email": "demo@projectself.app", "password": "Demo@12345"}
SECRET_WORDS = ["secret_enc", "webhook_enc", "key_secret", "\"webhook_secret\""]


def login(creds):
    r = requests.post(f"{BASE}/api/auth/login", json=creds, timeout=30)
    if r.status_code != 200:
        pytest.skip(f"login failed {creds['email']}: {r.status_code}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


def new_email(tag):
    e = f"test_{tag}_{uuid.uuid4().hex[:8]}@example.com"
    with open("/tmp/iter8_test_emails.txt", "a") as f:
        f.write(e + "\n")
    return e


def register(email):
    return requests.post(f"{BASE}/api/auth/register", json={"email": email, "name": "TEST_Beta", "password": "Test@12345"}, timeout=30)


@pytest.fixture(scope="module")
def admin_h():
    return login(ADMIN)


@pytest.fixture(scope="module")
def demo_h():
    return login(DEMO)


ADMIN_ENDPOINTS = [
    ("get", "/api/admin/billing/summary", None),
    ("get", "/api/admin/billing/users", None),
    ("get", "/api/admin/billing/audit", None),
    ("get", "/api/admin/billing/config", None),
    ("get", "/api/admin/billing/payments", None),
    ("post", "/api/admin/billing/config", {"key_id": "", "key_secret": "", "webhook_secret": ""}),
    ("post", "/api/admin/billing/test-connection", {"mode": "test"}),
    ("post", "/api/admin/billing/live", {"enabled": False}),
    ("post", "/api/admin/billing/grant", {"user_id": "0" * 24, "days": 1, "reason": "TEST_x"}),
    ("post", "/api/admin/billing/revoke-grants/" + "0" * 24, None),
    ("get", "/api/admin/beta", None),
    ("post", "/api/admin/beta/settings", {"invite_only": True}),
    ("post", "/api/admin/beta/invites", {"email": "test_noauth@example.com", "grant_days": 0}),
    ("post", "/api/admin/beta/invites/test_noauth@example.com/revoke", None),
]


# Admin auth: 403 for regular user, 401 without token
class TestAdminAuth:
    @pytest.mark.parametrize("method,path,body", ADMIN_ENDPOINTS)
    def test_demo_forbidden_and_anon_unauthorized(self, demo_h, method, path, body):
        r = getattr(requests, method)(f"{BASE}{path}", json=body, headers=demo_h, timeout=30)
        assert r.status_code == 403, f"demo {path}: {r.status_code} {r.text[:100]}"
        r2 = getattr(requests, method)(f"{BASE}{path}", json=body, timeout=30)
        assert r2.status_code == 401, f"anon {path}: {r2.status_code} {r2.text[:100]}"

    @pytest.mark.parametrize("path", ["/api/admin/billing/summary", "/api/admin/billing/users", "/api/admin/billing/audit",
                                      "/api/admin/billing/config", "/api/admin/billing/payments", "/api/admin/beta"])
    def test_admin_get_ok(self, admin_h, path):
        r = requests.get(f"{BASE}{path}", headers=admin_h, timeout=60)
        assert r.status_code == 200, r.text[:200]


# Private beta flow
class TestBeta:
    def test_status_invite_only(self):
        r = requests.get(f"{BASE}/api/beta/status", timeout=30)
        assert r.status_code == 200 and r.json()["invite_only"] is True

    def test_unapproved_register_403(self):
        r = register(new_email("unappr"))
        assert r.status_code == 403
        assert "private beta" in r.json()["detail"].lower()

    def test_approve_with_days_register_gets_pro(self, admin_h):
        email = new_email("beta30")
        r = requests.post(f"{BASE}/api/admin/beta/invites", json={"email": email.upper(), "grant_days": 30, "note": "TEST_note"},
                          headers=admin_h, timeout=30)
        assert r.status_code == 200, r.text
        assert r.json()["email"] == email and r.json()["grant_days"] == 30
        dup = requests.post(f"{BASE}/api/admin/beta/invites", json={"email": email, "grant_days": 5}, headers=admin_h, timeout=30)
        assert dup.status_code == 409
        reg = register(email)
        assert reg.status_code == 200, reg.text
        me = requests.get(f"{BASE}/api/billing/me", headers={"Authorization": f"Bearer {reg.json()['token']}"}, timeout=30).json()
        assert me["tier"] == "pro" and me["source"] == "complimentary", me
        inv = [i for i in requests.get(f"{BASE}/api/admin/beta", headers=admin_h, timeout=30).json()["invites"] if i["email"] == email]
        assert inv and inv[0]["used_at"] and inv[0]["user_id"]

    def test_approve_zero_days_is_starter(self, admin_h):
        email = new_email("beta0")
        assert requests.post(f"{BASE}/api/admin/beta/invites", json={"email": email, "grant_days": 0}, headers=admin_h, timeout=30).status_code == 200
        reg = register(email)
        assert reg.status_code == 200, reg.text
        me = requests.get(f"{BASE}/api/billing/me", headers={"Authorization": f"Bearer {reg.json()['token']}"}, timeout=30).json()
        assert me["tier"] == "starter", me

    def test_revoke_unused_blocks_register(self, admin_h):
        email = new_email("betarev")
        assert requests.post(f"{BASE}/api/admin/beta/invites", json={"email": email, "grant_days": 0}, headers=admin_h, timeout=30).status_code == 200
        rv = requests.post(f"{BASE}/api/admin/beta/invites/{email}/revoke", headers=admin_h, timeout=30)
        assert rv.status_code == 200 and rv.json()["revoked"] is True
        assert requests.post(f"{BASE}/api/admin/beta/invites/{email}/revoke", headers=admin_h, timeout=30).status_code == 404
        assert register(email).status_code == 403
        # re-approve after revoke works (no 409)
        re = requests.post(f"{BASE}/api/admin/beta/invites", json={"email": email, "grant_days": 0}, headers=admin_h, timeout=30)
        assert re.status_code == 200, re.text
        requests.post(f"{BASE}/api/admin/beta/invites/{email}/revoke", headers=admin_h, timeout=30)

    def test_invalid_invite_payloads(self, admin_h):
        for body in [{"email": "bad", "grant_days": 0}, {"email": "test_x@example.com", "grant_days": 400},
                     {"email": "test_x@example.com", "grant_days": -1}]:
            assert requests.post(f"{BASE}/api/admin/beta/invites", json=body, headers=admin_h, timeout=30).status_code == 422

    def test_invite_only_off_then_on(self, admin_h):
        email = new_email("open")
        try:
            off = requests.post(f"{BASE}/api/admin/beta/settings", json={"invite_only": False}, headers=admin_h, timeout=30)
            assert off.status_code == 200 and off.json()["invite_only"] is False
            assert requests.get(f"{BASE}/api/beta/status", timeout=30).json()["invite_only"] is False
            assert register(email).status_code == 200
        finally:
            on = requests.post(f"{BASE}/api/admin/beta/settings", json={"invite_only": True}, headers=admin_h, timeout=30)
            assert on.status_code == 200 and on.json()["invite_only"] is True
        assert requests.get(f"{BASE}/api/beta/status", timeout=30).json()["invite_only"] is True
        assert register(new_email("closed")).status_code == 403

    def test_audit_entries(self, admin_h):
        acts = {a["action"] for a in requests.get(f"{BASE}/api/admin/billing/audit", headers=admin_h, timeout=30).json()}
        for a in ["beta_approve", "beta_revoke", "beta_invite_only_off", "beta_invite_only_on"]:
            assert a in acts, a


# Payment settings: config / test connection / live switch
class TestPaymentConfig:
    def test_config_shape_no_secrets(self, admin_h):
        r = requests.get(f"{BASE}/api/admin/billing/config", headers=admin_h, timeout=30)
        d = r.json()
        assert set(["test", "live", "mode", "webhook_path"]) <= set(d)
        assert isinstance(d["test"]["has_secret"], bool) and isinstance(d["live"]["has_secret"], bool)
        assert isinstance(d["live"]["enabled"], bool)
        for w in SECRET_WORDS:
            assert w not in r.text

    def test_connection_test_mode(self, admin_h):
        r = requests.post(f"{BASE}/api/admin/billing/test-connection", json={"mode": "test"}, headers=admin_h, timeout=60)
        assert r.status_code == 200, r.text
        d = r.json()
        keys = [c for c in d["checks"] if c["name"] == "API keys saved"]
        assert keys and keys[0]["ok"] is False and d["ok"] is False
        for w in SECRET_WORDS:
            assert w not in r.text
        acts = [a for a in requests.get(f"{BASE}/api/admin/billing/audit", headers=admin_h, timeout=30).json()
                if a["action"] == "payment_connection_test"]
        assert acts and acts[0]["details"]["mode"] == "test"

    def test_live_wrong_confirm_422(self, admin_h):
        r = requests.post(f"{BASE}/api/admin/billing/live", json={"enabled": True, "confirm": "nope"}, headers=admin_h, timeout=30)
        assert r.status_code == 422

    def test_live_correct_confirm_409(self, admin_h):
        r = requests.post(f"{BASE}/api/admin/billing/live", json={"enabled": True, "confirm": "ENABLE LIVE"}, headers=admin_h, timeout=60)
        assert r.status_code == 409, r.text
        assert "API keys saved" in r.json()["detail"]

    def test_live_disable_ok(self, admin_h):
        r = requests.post(f"{BASE}/api/admin/billing/live", json={"enabled": False}, headers=admin_h, timeout=30)
        assert r.status_code == 200
        assert r.json()["mode"] in ("test", "unconfigured") and r.json()["live"]["enabled"] is False

    def test_live_key_rejected(self, admin_h):
        r = requests.post(f"{BASE}/api/admin/billing/config", json={"key_id": "rzp_live_abc123", "key_secret": "x"},
                          headers=admin_h, timeout=30)
        assert r.status_code == 422


# Payments + summary
class TestPaymentsSummary:
    def test_payments_shape(self, admin_h):
        d = requests.get(f"{BASE}/api/admin/billing/payments", headers=admin_h, timeout=30).json()
        for k in ["payments", "subscriptions", "refunds", "unmatched_failures"]:
            assert isinstance(d[k], list), k

    def test_summary_fields(self, admin_h):
        d = requests.get(f"{BASE}/api/admin/billing/summary", headers=admin_h, timeout=60).json()
        for k in ["starter", "pro_total", "pro_monthly", "pro_annual", "complimentary", "revenue_total", "refunded_total"]:
            assert k in d and isinstance(d[k], (int, float)), k
        assert d["starter"] + d["pro_total"] == d["users"]
