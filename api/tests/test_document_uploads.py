"""Legacy .doc extraction and replacing a document by uploading the same filename."""

import asyncio
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from app.core.exceptions import ValidationError
from app.features.documents import service
from app.services.document_processing import extract_text_from_file, validate_file_type
from app.services.rag import document_processor

LEGACY_DOC = (Path(__file__).parent / "fixtures" / "legacy.doc").read_bytes()


def test_legacy_doc_text_is_extracted():
    assert validate_file_type("prices.doc", "application/msword")
    text = asyncio.run(extract_text_from_file(LEGACY_DOC, "prices.doc", "application/msword"))
    assert "A root canal costs 320 EUR. Café, naïve, €5, “quotes”, Привет." in text
    assert "Cleaning\t70 EUR\nCrown\t690 EUR" in text
    assert "our site" in text and "HYPERLINK" not in text


@pytest.mark.parametrize("content", [b"", b"not a word file", LEGACY_DOC[:3000]])
def test_unreadable_doc_is_rejected_before_anything_is_replaced(monkeypatch, content):
    save = MagicMock()
    monkeypatch.setattr(service, "save_document", save)
    with pytest.raises(ValidationError):
        asyncio.run(service.upload_document("company", content, "prices.doc", "application/msword"))
    save.assert_not_called()


def test_new_text_is_stored_before_the_previous_version_is_removed(monkeypatch):
    calls = MagicMock()
    calls.delete.return_value = True
    monkeypatch.setattr(document_processor, "get_company_vector_store", lambda _: calls.store)
    monkeypatch.setattr(document_processor, "delete_document_vectors", calls.delete)
    monkeypatch.setattr(document_processor, "update_document_embeddings_status", calls.status)

    assert asyncio.run(document_processor.process_company_document("company", "new text", "doc"))

    assert [call[0] for call in calls.mock_calls] == ["store.add_texts", "delete", "status"]
    upload_id = calls.store.add_texts.call_args.kwargs["metadatas"][0]["upload_id"]
    calls.delete.assert_called_once_with("company", "doc", keep_upload_id=upload_id)


def test_previous_version_is_kept_when_storing_new_text_fails(monkeypatch):
    store, delete = MagicMock(), MagicMock()
    store.add_texts.side_effect = RuntimeError("unavailable")
    monkeypatch.setattr(document_processor, "get_company_vector_store", lambda _: store)
    monkeypatch.setattr(document_processor, "delete_document_vectors", delete)
    monkeypatch.setattr(document_processor, "update_document_embeddings_status", MagicMock())

    assert not asyncio.run(document_processor.process_company_document("company", "new text", "doc"))
    delete.assert_not_called()
