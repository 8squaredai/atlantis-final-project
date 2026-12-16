#!/bin/bash
# Makes a new random webhook secret for the Atlantis n8n agent, saves it in .env.local
# and copies it to the clipboard. Nothing secret is printed. N8N_WEBHOOK_URL is left as it is.
cd "$(dirname "$0")" || exit 1
ENV_FILE=".env.local"
SECRET="$(openssl rand -hex 32)" || exit 1

touch "$ENV_FILE"; chmod 600 "$ENV_FILE"
grep -vE '^N8N_WEBHOOK_SECRET=' "$ENV_FILE" > "$ENV_FILE.tmp"
{ cat "$ENV_FILE.tmp"; echo "N8N_WEBHOOK_SECRET=$SECRET"; } > "$ENV_FILE"
rm -f "$ENV_FILE.tmp"; chmod 600 "$ENV_FILE"

printf '%s' "$SECRET" | pbcopy
echo "✓ Saved a new N8N_WEBHOOK_SECRET in $(pwd)/$ENV_FILE"
echo "✓ The secret is in your clipboard. In n8n: Credentials → Create credential → Header Auth"
echo "    Credential name: Atlantis webhook secret"
echo "    Name:  X-Webhook-Secret"
echo "    Value: paste (Cmd+V), then Save"
