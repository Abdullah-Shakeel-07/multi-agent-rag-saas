# Local fine-tuned model (Qwen3-4B + LoRA)

The fine-tuned support model runs on an Apple-silicon Mac and is exposed to the deployed API through a tunnel.
The API sees it as the chat model **Qwen3-4B-FT** (pick it in **AI Studio → Language Model**).

```
deployed API  ──HTTPS + bearer token──▶  tunnel  ──▶  this laptop: server.py (MLX, adapter/)
```

## One-time setup (laptop)

```sh
cd local-model
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
brew install cloudflared          # tunnel client, free, no account needed
```

The first start downloads the 4-bit base model (about 2.5 GB). The LoRA adapter is already in `adapter/`.

## Run it (two terminals, laptop plugged in)

**Terminal 1: model server**

```sh
cd local-model && source .venv/bin/activate
export LOCAL_LLM_API_KEY=$(openssl rand -hex 24)
echo "$LOCAL_LLM_API_KEY"          # copy this value, the API needs the same one
caffeinate -i python server.py     # listens on 127.0.0.1:8765
```

**Terminal 2: tunnel**

```sh
cloudflared tunnel --url http://127.0.0.1:8765
```

It prints a URL like `https://random-words.trycloudflare.com`.

If you already use ngrok, this works too (needs your ngrok auth token set up once):

```sh
ngrok http 8765
```

Use the `https://...ngrok...` forwarding URL it shows.

Shortcut for local development: `./start.sh` starts the server and reads the token from `../api/.env` (`LOCAL_LLM_API_KEY`), so the API and the model always share one token.

## Point the deployed API at it

Set these environment variables on the deployed API (for example in Railway) and restart it:

| Variable | Value |
| --- | --- |
| `LOCAL_LLM_BASE_URL` | the tunnel URL from terminal 2 |
| `LOCAL_LLM_API_KEY` | the token from terminal 1 |
| `LOCAL_LLM_MODEL` | optional, defaults to `qwen3-4b-support-ft` |

Then choose **Qwen3-4B Support (fine-tuned)** in AI Studio (model choice is a Pro-plan setting).

A quick tunnel gets a **new URL every time you restart it**, so update `LOCAL_LLM_BASE_URL` each time.
For a fixed URL use a named Cloudflare tunnel on your own domain.

## Run it only on your laptop (no tunnel)

In `api/.env`:

```
LOCAL_LLM_BASE_URL=http://127.0.0.1:8765
LOCAL_LLM_API_KEY=<the token from terminal 1>
```

## Check it works

```sh
curl localhost:8765/health
curl -s -H "Authorization: Bearer $LOCAL_LLM_API_KEY" -H "Content-Type: application/json" \
  localhost:8765/v1/chat/completions \
  -d '{"messages":[{"role":"user","content":"I want my money back for order 123"}],"max_tokens":80}'
```

## Notes

- **Security.** Every request needs the bearer token, and `/health` is the only open route. Keep the token secret and stop the tunnel when you are not demoing.
- **Offline behaviour.** If the laptop is asleep or the tunnel is down, the chat shows "The local AI model is offline" and does not hang. Choose another model in AI Studio.
- **One request at a time.** The server queues requests, so it suits demos, not production traffic.
- **Quality.** The model was fine-tuned for support triage (intent and category). See [results/RESULTS.md](results/RESULTS.md) (tables and charts): it is strong there, but on knowledge-base answers it was weaker than the base Qwen3-4B in a small check, so treat it as a demo model.
