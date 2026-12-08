"""Emergent-managed transactional email (Resend proxy) + server-side templates."""
import os
import re
import ipaddress
import logging
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

EMAIL_BASE_URL = "https://integrations.emergentagent.com"


def _key():
    return os.environ["EMERGENT_EMAIL_KEY"]


def _from_name():
    return os.environ["EMAIL_FROM_NAME"]


_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = ("reply with your password", "reply with the code", "send your password", "cvv",
             "send us your password", "enter your password below", "confirm your card number",
             "your full card number", "seed phrase", "recovery phrase", "verify your card",
             "social security number", "confirm your bank details")
_HOSTISH = re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", re.I)


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)


def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)


class _EmailScan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls, self.anchors = set(), [], []
        self._href, self._text = None, []

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]
        if tag.lower() == "a":
            self._href = dict((k.lower(), v) for k, v in attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []


def _assert_safe_email(subject: str, html: str) -> None:
    scan = _EmailScan()
    scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email (G2)")
    body = f"{subject}\n{html}".lower()
    for p in _CRED_ASK:
        if p in body:
            raise ValueError(f"Email asks the recipient for credentials: {p!r} (G2)")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://"):
            raise ValueError(f"Email links/assets must be absolute https: {url!r} (G3)")
        host = urlparse(low).hostname or ""
        if not _host_ok(host) or urlparse(low).username is not None:
            raise ValueError(f"Shortened, numeric-host or credential-bearing URL: {url!r} (G3)")
    for href, text in scan.anchors:
        real = urlparse(href.strip().lower()).hostname or ""
        if not real:
            continue
        for m in _HOSTISH.finditer(text):
            if not _same_site(m.group(1).lower(), real):
                raise ValueError(f"Anchor text {m.group(1)!r} != real link host {real!r} (G3)")


async def send_email(*, to: str, subject: str, html: str) -> bool:
    """Returns True on success. Never raises — email failures must not break app flows."""
    try:
        _assert_safe_email(subject, html)
        payload = {"to": [to], "subject": subject, "html": html, "from_name": _from_name()}
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(f"{EMAIL_BASE_URL}/api/v1/email/send",
                                     headers={"X-Email-Key": _key()}, json=payload)
        if resp.status_code >= 400:
            try:
                data = resp.json()
            except ValueError:
                data = {}
            if data.get("code") in ("insufficient_credits", "integration_disabled", "daily_limit_reached"):
                logger.warning(f"Email paused: {data.get('code')}: {data.get('message', '')}")
            else:
                logger.error(f"Email send failed: {resp.status_code} {resp.text}")
            return False
        return True
    except Exception as e:
        logger.error(f"Email send error: {e}")
        return False


def _wrap(title: str, inner: str) -> str:
    brand = escape(_from_name())
    return (
        '<table role="presentation" width="100%" style="background:#101713;padding:32px 0">'
        '<tr><td align="center"><table role="presentation" width="520" style="background:#1A261F;border-radius:16px;'
        'padding:32px;font-family:Arial,sans-serif;color:#EDF3E9">'
        f'<tr><td style="font-size:13px;letter-spacing:2px;color:#A8D36B">{brand.upper()}</td></tr>'
        f'<tr><td style="font-size:22px;padding:12px 0 16px">{escape(title)}</td></tr>'
        f'<tr><td style="font-size:15px;line-height:1.6;color:#EDF3E9">{inner}</td></tr>'
        f'<tr><td style="font-size:12px;color:#889F90;padding-top:24px">Sent by {brand}. A little guidance. A lot of growth.<br>'
        'We never ask for your password by email.</td></tr>'
        '</table></td></tr></table>'
    )


def tpl_verify(name: str, code: str):
    return ("Your Project SELF verification code", _wrap(
        "Confirm your email",
        f"<p>Hi {escape(name)}, welcome to the Founding Beta.</p>"
        f"<p>Enter this code in the app to verify your email:</p>"
        f'<p style="font-size:32px;letter-spacing:8px;color:#A8D36B">{escape(code)}</p>'
        "<p>The code expires in 24 hours.</p>"))


def tpl_email_change(name: str, code: str):
    return ("Confirm your new Project SELF founder email", _wrap(
        "Confirm your new email",
        f"<p>Hi {escape(name)}, you asked to move the Project SELF founder admin account to this address.</p>"
        f'<p style="font-size:32px;letter-spacing:8px;color:#A8D36B">{escape(code)}</p>'
        "<p>Enter this code in Admin → Settings within 15 minutes. If this wasn't you, ignore this email.</p>"))


def tpl_trial_invite(name: str, link: str):
    return ("You're in: your Project SELF 7-day free trial", _wrap(
        "Your free trial is approved",
        f"<p>Hi {escape(name)}, your application for a 7-day Project SELF Pro trial has been approved.</p>"
        f'<p><a href="{escape(link)}" style="display:inline-block;background:#A8D36B;color:#101713;padding:12px 20px;border-radius:999px;text-decoration:none">Activate my trial</a></p>'
        "<p>Create your account with this email address (or sign in), verify your email, then start the trial. "
        "Your 7 days (168 hours) begin when you activate. No payment details needed, and you won't be charged.</p>"))


def tpl_trial_ending(name: str, link: str, ends_at):
    when = ends_at.strftime("%d %b %Y, %H:%M UTC")
    return ("Your Project SELF trial ends tomorrow", _wrap(
        "Your free trial ends in 24 hours",
        f"<p>Hi {escape(name)}, your 7-day Project SELF Pro trial ends on <strong>{escape(when)}</strong>.</p>"
        "<p>To keep your personalised plan, nutrition tracking, insights and the full Academy, choose a plan before then.</p>"
        f'<p><a href="{escape(link)}" style="display:inline-block;background:#A8D36B;color:#101713;padding:12px 20px;border-radius:999px;text-decoration:none">Choose my plan</a></p>'
        "<p>Pro Monthly is ₹399/month and Pro Annual is ₹2,999/year. If you don't choose a plan, nothing is charged. "
        "Your account and all your data stay saved, and you can upgrade any time.</p>"))


def tpl_login_code(name: str, code: str, minutes: int):
    hello = f"Hi {escape(name)}, here" if name else "Here"
    return ("Your Project SELF sign-in code", _wrap(
        "Your sign-in code",
        f"<p>{hello} is your one-time code for Project SELF:</p>"
        f'<p style="font-size:32px;letter-spacing:8px;color:#A8D36B">{escape(code)}</p>'
        f"<p>Enter it in the app within {minutes} minutes. Never share this code with anyone. "
        "If you didn't try to sign in, you can ignore this email.</p>"))


def tpl_intro_trial_ending(name: str, plan_name: str, price: str, per: str, first_charge_at, link: str, trial_label: str = "7-day free trial"):
    when = first_charge_at.strftime("%d %b %Y, %H:%M UTC")
    hello = f"Hi {escape(name)}, your" if name else "Your"
    return ("Your Project SELF free trial is ending soon", _wrap(
        "Your free trial ends soon",
        f"<p>{hello} {escape(trial_label)} of Project SELF ends soon.</p>"
        f"<p><strong>Your plan:</strong> {escape(plan_name)}<br/>"
        f"<strong>First charge:</strong> {escape(price)} on {escape(when)}<br/>"
        f"<strong>Then:</strong> {escape(price)} every {escape(per)} until you cancel</p>"
        "<p>Nothing to do if you'd like to continue: your plan starts automatically and everything stays unlocked.</p>"
        f'<p><a href="{escape(link)}" style="display:inline-block;background:#A8D36B;color:#101713;padding:12px 20px;border-radius:999px;text-decoration:none">Review or change my plan</a></p>'
        "<p>Changed your mind? Cancel on the Membership page before the first charge and you won't be charged anything. "
        "Your account and data stay saved either way.</p>"))


def tpl_reset(name: str, code: str):
    return ("Your Project SELF password reset code", _wrap(
        "Reset your password",
        f"<p>Hi {escape(name)}, we received a request to reset your password.</p>"
        f'<p style="font-size:32px;letter-spacing:8px;color:#A8D36B">{escape(code)}</p>'
        "<p>Enter this code in the app within 30 minutes. If you didn't request this, you can ignore this email.</p>"))


def tpl_welcome(name: str):
    return ("Welcome to Project SELF", _wrap(
        f"Welcome, {name}",
        "<p>Your email is verified. You're officially part of the Founding Beta.</p>"
        "<p>Next step: complete your fitness assessment in the app and we'll build a plan around your goals, "
        "your schedule and your equipment — with the WHY behind every choice.</p>"
        "<p>— Stefi Simon, Founder</p>"))


def tpl_reminder(name: str, title: str, focus: str, count: int):
    return (f"Today: {title}", _wrap(
        "Your workout is ready",
        f"<p>Hi {escape(name)}, today's session is <strong>{escape(title)}</strong> — {escape(focus)}.</p>"
        f"<p>{count} exercises. Open the app, tap Start, and log as you go. Small steps count.</p>"))


def tpl_review(name: str, done: int, planned: int, insight: str, focus: str):
    return ("Your weekly review", _wrap(
        "Week in review",
        f"<p>Hi {escape(name)}, here's your recap.</p>"
        f'<p style="font-size:28px;color:#A8D36B">{done} / {planned} sessions</p>'
        f"<p>{escape(insight)}</p>"
        f"<p><strong>Next week's focus:</strong> {escape(focus or 'Keep showing up.')}</p>"))
