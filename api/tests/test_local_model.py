"""
Tests for the fine-tuned local model provider (Qwen3-4B-FT served from a laptop).
"""

import pytest

from app.features.auth.service import VALID_MODELS
from app.services.rag import providers
from app.services.rag.providers import ALL_MODELS, LOCAL_MODEL_ID, create_llm, usable_model
from app.services.rag.streaming import _check_api_key


@pytest.fixture
def local_settings(monkeypatch):
    monkeypatch.setattr(providers.settings, "local_llm_base_url", "https://abc.trycloudflare.com")
    monkeypatch.setattr(providers.settings, "local_llm_api_key", "x" * 32)
    monkeypatch.setattr(providers.settings, "local_llm_model", "qwen3-4b-support-ft")


@pytest.fixture
def no_local_settings(monkeypatch):
    monkeypatch.setattr(providers.settings, "local_llm_base_url", None)
    monkeypatch.setattr(providers.settings, "local_llm_api_key", None)


class TestRegistration:
    def test_model_is_listed(self):
        assert LOCAL_MODEL_ID == "Qwen3-4B-FT"
        assert LOCAL_MODEL_ID in ALL_MODELS

    def test_model_is_selectable_in_settings(self):
        assert LOCAL_MODEL_ID in VALID_MODELS


class TestCreateLlm:
    def test_builds_openai_compatible_client(self, local_settings):
        llm = create_llm(LOCAL_MODEL_ID)
        assert llm.model_name == "qwen3-4b-support-ft"
        assert str(llm.openai_api_base) == "https://abc.trycloudflare.com/v1"
        assert llm.max_retries == 0  # fail fast when the laptop is off

    def test_base_url_with_v1_and_trailing_slash_is_normalised(self, local_settings, monkeypatch):
        monkeypatch.setattr(providers.settings, "local_llm_base_url", "https://abc.example.com/v1/")
        assert str(create_llm(LOCAL_MODEL_ID).openai_api_base) == "https://abc.example.com/v1"

    def test_missing_key_raises(self, no_local_settings):
        with pytest.raises(ValueError, match="LOCAL_LLM_API_KEY"):
            create_llm(LOCAL_MODEL_ID)

    def test_missing_url_raises(self, local_settings, monkeypatch):
        monkeypatch.setattr(providers.settings, "local_llm_base_url", None)
        with pytest.raises(ValueError, match="LOCAL_LLM_BASE_URL"):
            create_llm(LOCAL_MODEL_ID)


class TestApiKeyCheck:
    def test_unconfigured_returns_error(self, no_local_settings):
        assert "not configured" in _check_api_key(LOCAL_MODEL_ID)

    def test_configured_returns_none(self, local_settings):
        assert _check_api_key(LOCAL_MODEL_ID) is None


class TestUsableModel:
    def test_local_model_is_kept_without_an_openai_key(self, monkeypatch):
        monkeypatch.setattr(providers.settings, "openai_api_key", None)
        assert usable_model(LOCAL_MODEL_ID) == LOCAL_MODEL_ID

    def test_openai_model_still_falls_back_without_a_key(self, monkeypatch):
        monkeypatch.setattr(providers.settings, "openai_api_key", None)
        assert usable_model("GPT-4o") == "Llama-large"
