"""
OpenAI-compatible server for the fine-tuned Qwen3-4B support model (MLX + LoRA adapter).

Runs on an Apple-silicon laptop. The deployed API reaches it through a tunnel
(see README.md in this folder) and talks to it like any OpenAI endpoint.

Environment:
  LOCAL_LLM_API_KEY      required. Bearer token the API must send. Use a long random value.
  LOCAL_LLM_BASE_MODEL   default mlx-community/Qwen3-4B-4bit
  LOCAL_LLM_ADAPTER      default ./adapter (the LoRA adapter shipped in this folder)
  LOCAL_LLM_NAME         default qwen3-4b-support-ft (model name reported by the API)
  HOST / PORT            default 127.0.0.1 / 8765
"""
import hmac
import json
import os
import queue
import sys
import threading
import time
import uuid
from typing import Any, Dict, List, Optional

import uvicorn
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel

HERE = os.path.dirname(os.path.abspath(__file__))
API_KEY = os.environ.get("LOCAL_LLM_API_KEY", "")
BASE_MODEL = os.environ.get("LOCAL_LLM_BASE_MODEL", "mlx-community/Qwen3-4B-4bit")
ADAPTER = os.environ.get("LOCAL_LLM_ADAPTER", os.path.join(HERE, "adapter"))
MODEL_NAME = os.environ.get("LOCAL_LLM_NAME", "qwen3-4b-support-ft")
MAX_PROMPT_TOKENS = 8000
MAX_NEW_TOKENS = 1024

app = FastAPI(title="Local fine-tuned model server")
_jobs: "queue.Queue[Dict[str, Any]]" = queue.Queue()
_ready = threading.Event()
_load_error: Optional[str] = None


# --------------------------------------------------------------------------
# Worker thread: MLX GPU streams are thread-bound, so the model is loaded and
# every generation runs on this one thread. Requests are served one at a time.
# --------------------------------------------------------------------------
def _worker() -> None:
    global _load_error
    try:
        from mlx_lm import load, stream_generate
        from mlx_lm.sample_utils import make_sampler
        model, tok = load(BASE_MODEL, adapter_path=ADAPTER)
    except Exception as e:  # pragma: no cover
        _load_error = str(e)
        _ready.set()
        return
    _ready.set()
    while True:
        job = _jobs.get()
        out: "queue.Queue" = job["out"]
        try:
            prompt = tok.apply_chat_template(
                job["messages"], add_generation_prompt=True, tokenize=False, enable_thinking=False
            )
            n_prompt = len(tok.encode(prompt))
            if n_prompt > MAX_PROMPT_TOKENS:
                out.put(("error", f"Prompt too long ({n_prompt} tokens, limit {MAX_PROMPT_TOKENS})."))
                continue
            sampler = make_sampler(temp=job["temperature"], top_p=job["top_p"])
            n_gen = 0
            reason = "stop"
            for r in stream_generate(model, tok, prompt=prompt, max_tokens=job["max_tokens"], sampler=sampler):
                if job["cancelled"].is_set():
                    break
                n_gen = r.generation_tokens
                reason = r.finish_reason or reason
                if r.text:
                    out.put(("text", r.text))
            out.put(("end", {"prompt_tokens": n_prompt, "completion_tokens": n_gen,
                             "finish_reason": "length" if reason == "length" else "stop"}))
        except Exception as e:
            out.put(("error", str(e)))


class Message(BaseModel):
    role: str
    content: Any = ""


class ChatRequest(BaseModel):
    messages: List[Message]
    model: Optional[str] = None
    temperature: Optional[float] = 0.7
    top_p: Optional[float] = 1.0
    max_tokens: Optional[int] = None
    max_completion_tokens: Optional[int] = None
    stream: Optional[bool] = False


def _text(content: Any) -> str:
    if isinstance(content, list):  # OpenAI "content parts"
        return "".join(p.get("text", "") for p in content if isinstance(p, dict))
    return "" if content is None else str(content)


def _check_auth(authorization: Optional[str]) -> None:
    token = (authorization or "").removeprefix("Bearer ").strip()
    if not API_KEY or not hmac.compare_digest(token.encode(), API_KEY.encode()):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")


def _submit(req: ChatRequest):
    if not _ready.is_set():
        raise HTTPException(status_code=503, detail="Model is still loading")
    if _load_error:
        raise HTTPException(status_code=500, detail=f"Model failed to load: {_load_error}")
    out: "queue.Queue" = queue.Queue()
    cancelled = threading.Event()
    max_tokens = min(req.max_tokens or req.max_completion_tokens or 512, MAX_NEW_TOKENS)
    _jobs.put({
        "messages": [{"role": m.role, "content": _text(m.content)} for m in req.messages],
        "temperature": 0.7 if req.temperature is None else req.temperature,
        "top_p": 1.0 if req.top_p is None else req.top_p,
        "max_tokens": max_tokens, "out": out, "cancelled": cancelled,
    })
    return out, cancelled


def _chunk(cid: str, created: int, delta: Dict[str, Any], finish: Optional[str] = None) -> str:
    body = {"id": cid, "object": "chat.completion.chunk", "created": created, "model": MODEL_NAME,
            "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}
    return f"data: {json.dumps(body)}\n\n"


@app.get("/health")
def health():
    return {"status": "ok" if _ready.is_set() and not _load_error else "loading",
            "model": MODEL_NAME, "error": _load_error}


@app.get("/v1/models")
def models(authorization: Optional[str] = Header(None)):
    _check_auth(authorization)
    return {"object": "list", "data": [{"id": MODEL_NAME, "object": "model", "owned_by": "local"}]}


@app.post("/v1/chat/completions")
def chat_completions(req: ChatRequest, authorization: Optional[str] = Header(None)):
    _check_auth(authorization)
    out, cancelled = _submit(req)
    cid, created = f"chatcmpl-{uuid.uuid4().hex[:24]}", int(time.time())

    if req.stream:
        def gen():
            try:
                yield _chunk(cid, created, {"role": "assistant", "content": ""})
                while True:
                    kind, val = out.get()
                    if kind == "text":
                        yield _chunk(cid, created, {"content": val})
                    elif kind == "end":
                        yield _chunk(cid, created, {}, val["finish_reason"])
                        yield "data: [DONE]\n\n"
                        return
                    else:
                        yield f"data: {json.dumps({'error': {'message': val}})}\n\n"
                        return
            finally:
                cancelled.set()  # client went away -> stop generating
        return StreamingResponse(gen(), media_type="text/event-stream")

    parts: List[str] = []
    while True:
        kind, val = out.get()
        if kind == "text":
            parts.append(val)
        elif kind == "end":
            return JSONResponse({
                "id": cid, "object": "chat.completion", "created": created, "model": MODEL_NAME,
                "choices": [{"index": 0, "message": {"role": "assistant", "content": "".join(parts)},
                             "finish_reason": val["finish_reason"]}],
                "usage": {"prompt_tokens": val["prompt_tokens"], "completion_tokens": val["completion_tokens"],
                          "total_tokens": val["prompt_tokens"] + val["completion_tokens"]}})
        else:
            raise HTTPException(status_code=500, detail=val)


def main() -> None:
    if len(API_KEY) < 16:
        sys.exit("Set LOCAL_LLM_API_KEY to a random value of at least 16 characters "
                 "(e.g. export LOCAL_LLM_API_KEY=$(openssl rand -hex 24)).")
    threading.Thread(target=_worker, daemon=True).start()
    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8765")))


if __name__ == "__main__":
    main()
