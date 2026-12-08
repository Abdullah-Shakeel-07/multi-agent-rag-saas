# multi-agent-rag-saas

A multi-tenant SaaS for document-backed chatbots. Businesses manage their knowledge base, conversations, analytics, and appointment availability in the admin dashboard. Customers can chat and book appointments through an embeddable widget.

## Prerequisites

- Python 3.12 for the FastAPI backend
- Node.js and npm for the Next.js admin
- A Supabase project and API keys for Pinecone, Cohere, and Groq

## Run the backend

From the repository root, open a terminal and run these commands.

```sh
cd api
test -f .env || cp .env.example .env
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

Set these values in `api/.env`. Keep credentials in your local backend environment file.

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_KEY` | The project's server-side service-role key |
| `JWT_SECRET_KEY` | A random secret. Generate one with `openssl rand -hex 32`. |
| `PINECONE_API_KEY` | Your Pinecone API key |
| `COHERE_API_KEY` | Your Cohere API key |
| `GROQ_API_KEY` | Required for chat with the default model |
| `DEEPGRAM_API_KEY` | Optional; enables microphone transcription in the chatbot and embed preview |

The [backend example](api/.env.example) also lists optional Google sign-in and Lemon Squeezy settings. If you set `CORS_ALLOWED_ORIGINS`, include `http://localhost:3000` for the local admin.

For a **new Supabase project**, run [`001_initial_schema.sql`](api/migrations/001_initial_schema.sql) and then [`002_appointments.sql`](api/migrations/002_appointments.sql) in the Supabase SQL Editor. For an existing project, apply only migrations it still needs.

With the virtual environment active and your terminal in `api/`, start the server.

```sh
python -m uvicorn app.main:app --reload --port 8000 --env-file .env
```

- [API health check](http://localhost:8000/health)
- [Interactive API docs](http://localhost:8000/docs)

## Run the frontend

From the repository root, open a second terminal and run these commands.

```sh
cd admin
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The admin connects to `http://localhost:8000` by default. To use a different API URL or enable Google sign-in, copy [`admin/.env.example`](admin/.env.example) to `admin/.env.local` and set `NEXT_PUBLIC_API_URL` or `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. The Google client ID must match `GOOGLE_CLIENT_ID` in the backend. Restart the frontend after editing its environment file.

## Try the app

1. Register or sign in to a company account.
2. Upload sample business text in **AI Studio** and publish the chatbot in **Settings**.
3. Open **Embed Widget** to test chat in the preview.
4. To test booking, set weekly hours and turn on online booking under **Appointments → Availability**. Book a time through the widget, then check the appointment in the calendar or table.

## Optional: fine-tuned local model

A fine-tuned Qwen3-4B (**Qwen3-4B-FT** in AI Studio) can run on a Mac and connect to the deployed site through a tunnel. See [local-model/README.md](local-model/README.md) for the run commands.

See the [API layout](api/README.md) and [admin layout](admin/README.md) for source directories.
