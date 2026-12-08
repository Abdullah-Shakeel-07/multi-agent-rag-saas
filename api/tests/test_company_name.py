"""Changing the company name the chatbot uses."""

from unittest.mock import MagicMock

import pytest

from app.core.exceptions import ValidationError
from app.features.auth import service
from app.services import rag


def test_company_name_can_be_changed(monkeypatch):
    save, clear = MagicMock(), MagicMock()
    monkeypatch.setattr(service, "get_company_by_id", lambda _: {"plan": "free"})
    monkeypatch.setattr(service, "db_batch_update_settings", save)
    monkeypatch.setattr(rag, "clear_company_rag_chain_cache", clear)

    service.batch_update_settings("company", name="  BrightSmile Dental ")
    save.assert_called_once_with(company_id="company", name="BrightSmile Dental")
    clear.assert_called_once_with("company")

    with pytest.raises(ValidationError):
        service.batch_update_settings("company", name="   ")
