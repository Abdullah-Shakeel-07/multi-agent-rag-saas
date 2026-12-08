#!/bin/sh
# Start the local fine-tuned model server. The token is read from ../api/.env (LOCAL_LLM_API_KEY),
# so the API and the model always use the same one. Stop it with Ctrl+C.
cd "$(dirname "$0")" || exit 1
. .venv/bin/activate
LOCAL_LLM_API_KEY=$(grep '^LOCAL_LLM_API_KEY=' ../api/.env | cut -d= -f2-)
export LOCAL_LLM_API_KEY
exec caffeinate -i python server.py
