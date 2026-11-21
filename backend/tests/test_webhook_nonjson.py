# Webhook: valid signature but non-JSON body -> 400 (reuses the isolated billing harness)
import hashlib
import hmac

from test_billing_flow import ctx  # noqa: F401


def test_signed_non_json_webhook_400(ctx):  # noqa: F811
    client = ctx[0]
    raw = b"this is not json {"
    sig = hmac.new(b"whsec_fake", raw, hashlib.sha256).hexdigest()
    r = client.post("/api/razorpay/webhook", content=raw, headers={"x-razorpay-signature": sig, "x-razorpay-event-id": "evt_nonjson"})
    assert r.status_code == 400
    assert r.json()["detail"] == "Invalid payload"
