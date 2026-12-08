"""Sign-up email check, and which websites may call the API."""

import dns.resolver
import pytest

from app.core import email as email_module
from app.core.exceptions import ValidationError
from app.features.auth import service
from app.main import DashboardCORSMiddleware, PublicWidgetCORSMiddleware
from starlette.applications import Starlette
from starlette.responses import PlainTextResponse
from starlette.routing import Route
from starlette.testclient import TestClient


def test_sign_up_rejects_an_email_that_cannot_receive_mail(monkeypatch):
    monkeypatch.setattr(service, "accepts_mail", lambda _: False)
    with pytest.raises(ValidationError):
        service.register_company("Acme", "jane@asdf.asdf", "12345678")


def test_dns_outage_does_not_reject_an_email(monkeypatch):
    def timeout(*_args, **_kwargs):
        raise dns.resolver.NoNameservers

    monkeypatch.setattr(dns.resolver.Resolver, "resolve", timeout)
    assert email_module.accepts_mail("jane@gmail.com")
    assert not email_module.accepts_mail("jane@gmail")


def test_any_website_can_use_the_widget_but_not_the_dashboard_api():
    ok = lambda _: PlainTextResponse("ok")  # noqa: E731
    app = Starlette(routes=[Route("/public/chat", ok, methods=["POST"]), Route("/auth/verify", ok)])
    app.add_middleware(PublicWidgetCORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    app.add_middleware(DashboardCORSMiddleware, allow_origins=["https://dashboard.test"], allow_credentials=True)
    client = TestClient(app)
    shop = {"Origin": "https://shop.test"}
    preflight = {**shop, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"}

    assert client.options("/public/chat", headers=preflight).headers["access-control-allow-origin"] == "*"
    assert client.post("/public/chat", headers=shop).headers["access-control-allow-origin"] == "*"
    assert "access-control-allow-origin" not in client.get("/auth/verify", headers=shop).headers
    dashboard = client.get("/auth/verify", headers={"Origin": "https://dashboard.test"})
    assert dashboard.headers["access-control-allow-origin"] == "https://dashboard.test"
