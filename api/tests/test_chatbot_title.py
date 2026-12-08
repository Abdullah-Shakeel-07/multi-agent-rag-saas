"""
The widget header must show the company name (not the URL slug) when no custom title is set.
"""

from unittest.mock import MagicMock

import pytest

from app.features.auth import repository


def _db_returning(row):
    db = MagicMock()
    query = db.table.return_value.select.return_value.eq.return_value.eq.return_value
    query.execute.return_value.data = [row]
    return db


def _row(**overrides):
    row = {
        "company_id": "c1", "name": "Umar Azhar", "slug": "umar-azhar",
        "chatbot_title": None, "chatbot_description": None, "published_at": None,
        "settings": {}, "plan": "free", "stripe_subscription_status": None, "subscription_ends_at": None,
    }
    row.update(overrides)
    return row


@pytest.mark.parametrize("empty", [None, ""])
def test_empty_title_defaults_to_company_name(monkeypatch, empty):
    monkeypatch.setattr(repository, "db", _db_returning(_row(chatbot_title=empty)))
    assert repository.get_published_company_info("umar-azhar")["chatbot_title"] == "Umar Azhar"


def test_custom_title_is_kept(monkeypatch):
    monkeypatch.setattr(repository, "db", _db_returning(_row(chatbot_title="Ask Umar")))
    assert repository.get_published_company_info("umar-azhar")["chatbot_title"] == "Ask Umar"


def test_slug_is_used_only_when_there_is_no_name(monkeypatch):
    monkeypatch.setattr(repository, "db", _db_returning(_row(name=None)))
    assert repository.get_published_company_info("umar-azhar")["chatbot_title"] == "umar-azhar"
