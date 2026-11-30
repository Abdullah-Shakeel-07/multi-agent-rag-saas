"""Public voice input keeps the Deepgram key on the server."""

from unittest.mock import Mock

from app.features.public import router as public_router


def test_transcribe_audio(client, monkeypatch):
    monkeypatch.setattr(public_router.service, "get_chatbot_info_by_slug", lambda slug: {"company_id": "company"})
    monkeypatch.setattr(public_router.settings, "deepgram_api_key", "test-key")
    upstream = Mock()
    upstream.json.return_value = {"results": {"channels": [{"alternatives": [{"transcript": "Hello there."}]}]}}
    post = Mock(return_value=upstream)
    monkeypatch.setattr(public_router.requests, "post", post)

    response = client.post(
        "/public/chatbot/test-company/transcribe",
        content=b"audio-data",
        headers={"Content-Type": "audio/webm"},
    )

    assert response.status_code == 200
    assert response.json() == {"transcript": "Hello there."}
    assert post.call_args.kwargs["headers"]["Authorization"] == "Token test-key"
    assert post.call_args.kwargs["data"] == b"audio-data"


def test_transcribe_rejects_invalid_audio_without_upstream_call(client, monkeypatch):
    monkeypatch.setattr(public_router.service, "get_chatbot_info_by_slug", lambda slug: {"company_id": "company"})
    monkeypatch.setattr(public_router.settings, "deepgram_api_key", "test-key")
    post = Mock()
    monkeypatch.setattr(public_router.requests, "post", post)

    unsupported = client.post(
        "/public/chatbot/test-company/transcribe", content=b"audio-data",
        headers={"Content-Type": "text/plain"},
    )
    oversized = client.post(
        "/public/chatbot/test-company/transcribe", content=b"x" * (public_router.MAX_AUDIO_BYTES + 1),
        headers={"Content-Type": "audio/webm"},
    )

    assert unsupported.status_code == 415
    assert oversized.status_code == 413
    post.assert_not_called()
