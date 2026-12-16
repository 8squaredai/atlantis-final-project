#!/bin/bash
# Asks for the keys this project needs and saves them in .env.local (local only, never committed).
# Later the same names go into Vercel: Project → Settings → Environment Variables.
# Press Enter to keep the value shown in [brackets]. Secret answers are hidden while you type.

cd "$(dirname "$0")" || exit 1
ENV_FILE=".env.local"

# Keep values from an earlier run as the defaults.
old() { [ -f "$ENV_FILE" ] && grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2-; }

ask() { # name, question, default, secret(yes/no)
  local name="$1" question="$2" def="$3" secret="$4" val shown
  [ -n "$(old "$name")" ] && def="$(old "$name")"
  if [ "$secret" = yes ]; then
    shown=""; [ -n "$def" ] && shown=" [keep saved value]"
    printf "%s%s: " "$question" "$shown"; read -rs val; echo
  else
    shown=""; [ -n "$def" ] && shown=" [$def]"
    printf "%s%s: " "$question" "$shown"; read -r val
  fi
  [ -z "$val" ] && val="$def"
  eval "$name=\$val"
}

echo "Atlantis final project · local environment setup"
echo "-------------------------------------------------"
ask SUPABASE_URL             "Supabase project URL" "https://bfngqqkfqvxhpvsaytdn.supabase.co" no
ask SUPABASE_PUBLISHABLE_KEY "Supabase publishable key (public, read-only)" "sb_publishable_yTJ9vJWyyK9gPGvnZnbPLw__dj5gPmO" no
ask SUPABASE_SECRET_KEY      "Supabase secret key (Dashboard → Project Settings → API Keys → Secret keys, starts with sb_secret_)" "" yes
ask CLAUDE_API_KEY           "Anthropic API key (starts with sk-ant-)" "" yes
ask N8N_WEBHOOK_URL          "n8n webhook URL (Production URL of the Atlantis visit agent webhook)" "" no
ask N8N_WEBHOOK_SECRET       "n8n webhook secret (n8n credential 'Atlantis webhook secret'; or run ./new-n8n-secret.sh)" "" yes
ask SALES_USERNAME           "Sales page username" "" no
ask SALES_PASSWORD           "Sales page password (choose a strong one)" "" yes
ask ACTION_LAB_URL           "Course action-lab URL (Session 3 actions, leave empty if none yet)" "" no

SALES_SESSION_SECRET="$(old SALES_SESSION_SECRET)"
umask 077
cat > "$ENV_FILE" <<EOF
SUPABASE_URL=$SUPABASE_URL
SUPABASE_PUBLISHABLE_KEY=$SUPABASE_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY=$SUPABASE_SECRET_KEY
CLAUDE_API_KEY=$CLAUDE_API_KEY
N8N_WEBHOOK_URL=$N8N_WEBHOOK_URL
N8N_WEBHOOK_SECRET=$N8N_WEBHOOK_SECRET
ACTION_LAB_URL=$ACTION_LAB_URL
SALES_USERNAME=$SALES_USERNAME
SALES_PASSWORD=$SALES_PASSWORD
SALES_SESSION_SECRET=${SALES_SESSION_SECRET:-$(openssl rand -hex 32)}
EOF
chmod 600 "$ENV_FILE"

echo
echo "Saved $(pwd)/$ENV_FILE"
for n in SUPABASE_URL SUPABASE_PUBLISHABLE_KEY SUPABASE_SECRET_KEY CLAUDE_API_KEY N8N_WEBHOOK_URL N8N_WEBHOOK_SECRET ACTION_LAB_URL SALES_USERNAME SALES_PASSWORD SALES_SESSION_SECRET; do
  v="$(old "$n")"; if [ -n "$v" ]; then echo "  ✓ $n"; else echo "  – $n (empty)"; fi
done
