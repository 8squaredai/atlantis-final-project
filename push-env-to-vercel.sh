#!/bin/bash
# Copies the keys from .env.local into the linked Vercel project (production), without printing them.
# Secret keys are stored as "sensitive" (Vercel never shows them again). Re-run after changing .env.local.
cd "$(dirname "$0")" || exit 1
[ -f .env.local ] && [ -f .vercel/project.json ] || { echo "Need .env.local and a linked Vercel project (npx vercel link)."; exit 1; }
SENSITIVE="SUPABASE_SECRET_KEY CLAUDE_API_KEY N8N_WEBHOOK_SECRET SALES_PASSWORD SALES_SESSION_SECRET"

grep -E '^[A-Z0-9_]+=' .env.local | while IFS= read -r line; do
  name="${line%%=*}"; value="${line#*=}"
  case "$name" in VERCEL_*) continue ;; esac
  if [ -z "$value" ]; then echo "  – $name (empty, skipped)"; continue; fi
  flag=""; case " $SENSITIVE " in *" $name "*) flag="--sensitive" ;; esac
  # Update the value if the variable exists; otherwise add it.
  if printf '%s' "$value" | npx --yes vercel@latest env update "$name" --environment production --yes >/dev/null 2>&1 \
     || printf '%s' "$value" | npx --yes vercel@latest env add "$name" --environment production $flag >/dev/null 2>&1; then
    echo "  ✓ $name${flag:+ (sensitive)}"
  else
    echo "  ✗ $name could not be added"
  fi
done
