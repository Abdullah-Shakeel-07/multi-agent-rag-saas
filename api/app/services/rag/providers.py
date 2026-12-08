"""
LLM, embedding, and API key management.

Consolidates provider initialization — creates LLM instances, embedding
functions, and validates that required API keys are present.
"""

import logging
from typing import Dict, List

from langchain_cohere import CohereEmbeddings
from langchain_groq import ChatGroq

from app.core.config import settings

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Model mapping
# ---------------------------------------------------------------------------

GROQ_MODEL_MAP: Dict[str, str] = {
    # Groq shut down the Llama 3.x models on 2026-08-16; the old names are kept
    # (they are stored in companies.default_model) and mapped to the replacements.
    "Llama-instant": "openai/gpt-oss-20b",
    "Llama-large": "openai/gpt-oss-120b",
    "GPT-OSS-120B": "openai/gpt-oss-120b",
    "GPT-OSS-20B": "openai/gpt-oss-20b",
    "Groq": "openai/gpt-oss-20b",  # legacy alias
}

GROQ_MODELS = set(GROQ_MODEL_MAP.keys())

# Fine-tuned Qwen3-4B (LoRA) served from the project's laptop through local-model/server.py.
LOCAL_MODEL_ID = "Qwen3-4B-FT"
LOCAL_MODELS = {LOCAL_MODEL_ID}

ALL_MODELS: List[str] = [
    "Llama-instant", "Llama-large", "GPT-OSS-120B", "GPT-OSS-20B",
    "GPT-4o-mini", "GPT-4o", "GPT-4.1", "GPT-4.1-mini", LOCAL_MODEL_ID,
]


def get_available_models() -> List[str]:
    return list(ALL_MODELS)


# ---------------------------------------------------------------------------
# API key helpers — thin wrappers kept for readability in callers
# ---------------------------------------------------------------------------

def _require(value, name: str) -> str:
    if not value:
        raise ValueError(f"{name} API key is not set in environment variables.")
    return value


def get_groq_api_key() -> str:
    return settings.groq_api_key or ""

def get_openai_api_key() -> str:
    return settings.openai_api_key or ""


def usable_model(llm_model: str) -> str:
    """Use the default Groq model when an OpenAI model is selected but no OpenAI key is set."""
    key = get_openai_api_key()
    if (
        llm_model in ALL_MODELS
        and llm_model not in GROQ_MODELS
        and llm_model not in LOCAL_MODELS  # the local model needs no OpenAI key
        and (not key or key.startswith("your-"))
    ):
        logger.warning("OPENAI_API_KEY is not set; using Llama-large instead of %s", llm_model)
        return "Llama-large"
    return llm_model


def get_pinecone_api_key() -> str:
    return settings.pinecone_api_key or ""


def local_llm_configured() -> bool:
    return bool(settings.local_llm_base_url and settings.local_llm_api_key)


def _local_llm_base_url() -> str:
    """Tunnel origin from settings, normalised to end in /v1 (the OpenAI-compatible root)."""
    url = _require(settings.local_llm_base_url, "LOCAL_LLM_BASE_URL").rstrip("/")
    return url if url.endswith("/v1") else url + "/v1"


# ---------------------------------------------------------------------------
# Embedding factory
# ---------------------------------------------------------------------------

def create_embedding_function() -> CohereEmbeddings:
    """Create Cohere embeddings function."""
    _require(settings.cohere_api_key, "Cohere")
    return CohereEmbeddings(
        model=settings.embedding_model, cohere_api_key=settings.cohere_api_key
    )


# ---------------------------------------------------------------------------
# LLM factory
# ---------------------------------------------------------------------------

def create_llm(llm_model: str = "Llama-instant"):
    """Create a language model instance for the given model name."""
    if llm_model in GROQ_MODEL_MAP:
        key = _require(settings.groq_api_key, "Groq")
        return ChatGroq(
            model=GROQ_MODEL_MAP[llm_model], api_key=key, temperature=0.7
        )

    if llm_model == LOCAL_MODEL_ID:
        key = _require(settings.local_llm_api_key, "LOCAL_LLM_API_KEY")
        from langchain_openai import ChatOpenAI
        # The laptop may be asleep or the tunnel down: fail fast instead of hanging a chat.
        return ChatOpenAI(
            model=settings.local_llm_model, base_url=_local_llm_base_url(), api_key=key,
            temperature=0.7, timeout=90, max_retries=0,
        )

    if llm_model == "GPT-4o-mini":
        key = _require(settings.openai_api_key, "OpenAI")
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model="gpt-4o-mini", api_key=key, temperature=0.7)

    if llm_model == "GPT-4o":
        key = _require(settings.openai_api_key, "OpenAI")
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model="gpt-4o", api_key=key, temperature=0.7)

    if llm_model == "GPT-4.1":
        key = _require(settings.openai_api_key, "OpenAI")
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model="gpt-4.1", api_key=key, temperature=0.7)

    if llm_model == "GPT-4.1-mini":
        key = _require(settings.openai_api_key, "OpenAI")
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model="gpt-4.1-mini", api_key=key, temperature=0.7)

    raise ValueError(
        f"Model '{llm_model}' not available. Available: {', '.join(ALL_MODELS)}"
    )
