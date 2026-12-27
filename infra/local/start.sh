#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "$0")/../.." && pwd)"
project="insightforge-demo-$(date +%s)-$$"
export INSIGHTFORGE_LOCAL_DATABASE_PASSWORD="$(node -e "process.stdout.write(require('node:crypto').randomBytes(24).toString('hex'))")"
pids=()
compose() { docker compose --project-name "$project" --file "$repo/infra/local/compose.yaml" "$@"; }
cleanup() {
  for pid in "${pids[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
  for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
  compose down --volumes >/dev/null
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ui_port="${INSIGHTFORGE_DEMO_UI_PORT:-5185}"
issuer_port="${INSIGHTFORGE_DEMO_ISSUER_PORT:-3086}"
export CORE_PORT="${INSIGHTFORGE_DEMO_API_PORT:-3085}"
export APP_ORIGIN="http://localhost:$ui_port" OIDC_ISSUER="http://127.0.0.1:$issuer_port"
export OIDC_CLIENT_ID=insightforge-local-demo
export OIDC_CLIENT_SECRET="$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")"
export INSIGHTFORGE_CORE_PROXY=http://127.0.0.1:$CORE_PORT
export INSIGHTFORGE_CORE_PROXY_USE_LOCAL_OVERRIDE=false
export VITE_INSIGHTFORGE_WORKSPACE=true
for port in "$ui_port" "$CORE_PORT" "$issuer_port"; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then
    printf 'Local demo port %s is already in use.\n' "$port" >&2
    exit 1
  fi
done
for model in gemma3:4b qwen3:4b; do
  ollama show "$model" >/dev/null 2>&1 || { printf 'The local demo needs Ollama model %s.\n' "$model" >&2; exit 1; }
done
compose up --detach --wait

database="$(compose port postgres 5432 | tail -1)"
export TEMPORAL_ADDRESS="$(compose port temporal 7233 | tail -1)"
storage="$(compose port object-store 4566 | tail -1)"
for address in "$database" "$TEMPORAL_ADDRESS" "$storage"; do
  [[ "$address" == 127.0.0.1:* ]] || { printf 'Expected loopback service addresses.\n' >&2; exit 1; }
done
export S3_ENDPOINT="http://$storage" S3_REPORT_BUCKET=insightforge-local
export AWS_REGION=us-east-1 AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test
unset AWS_SESSION_TOKEN
export TEMPORAL_NAMESPACE=default TEMPORAL_TASK_QUEUE=insightforge-local TEMPORAL_API_KEY=
export INSIGHTFORGE_LOCAL_DEMO=true WORLD_BANK_WDI_APPROVED=true OLLAMA_MODEL=gemma3:4b
tavily_key_file="${XDG_CONFIG_HOME:-$HOME/.config}/insightforge/tavily-key"
if [[ -z "${TAVILY_DISCOVERY_APPROVED:-}" && -r "$tavily_key_file" ]]; then
  TAVILY_DISCOVERY_APPROVED=true
  TAVILY_API_KEY="$(<"$tavily_key_file")"
fi
export BRAVE_DISCOVERY_APPROVED=false TAVILY_DISCOVERY_APPROVED="${TAVILY_DISCOVERY_APPROVED:-false}" ANTHROPIC_PRIVATE_REVIEW_APPROVED=false
if [[ "$TAVILY_DISCOVERY_APPROVED" == true && -z "${TAVILY_API_KEY:-}" ]]; then
  printf 'Tavily search was enabled, but no API key was supplied. Use a Free plan key with billing disabled.\n' >&2
  exit 1
fi

compose exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'
\getenv fixture_password POSTGRES_PASSWORD
CREATE ROLE insightforge_api LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'fixture_password';
CREATE ROLE insightforge_relay LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'fixture_password';
CREATE ROLE insightforge_worker LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'fixture_password';
SQL
database_url() { printf 'postgresql://%s:%s@%s/postgres' "$1" "$INSIGHTFORGE_LOCAL_DATABASE_PASSWORD" "$database"; }
export DATABASE_URL="$(database_url insightforge_api)"
export WORKER_DATABASE_URL="$(database_url insightforge_worker)"
export RELAY_DATABASE_URL="$(database_url insightforge_relay)"

cd "$repo/backend"
MIGRATION_DATABASE_URL="$(database_url postgres)" npm run db:migrate
npm run build
node --input-type=module - <<'JS'
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
const client = new S3Client({ region: process.env.AWS_REGION, endpoint: process.env.S3_ENDPOINT, forcePathStyle: true, maxAttempts: 8,
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' } });
try { await client.send(new CreateBucketCommand({ Bucket: process.env.S3_REPORT_BUCKET })); }
finally { client.destroy(); }
JS

node "$repo/infra/local/oidc-issuer.mjs" & pids+=("$!")
for attempt in {1..20}; do
  if curl -fsS --max-time 2 "$OIDC_ISSUER/.well-known/openid-configuration" >/dev/null 2>&1; then break; fi
  if [[ "$attempt" == 20 ]]; then printf 'The local issuer did not start.\n' >&2; exit 1; fi
  sleep 1
done
TAVILY_API_KEY="${TAVILY_API_KEY:-}" node dist/core/server.js & pids+=("$!")
node dist/core/relay-main.js & pids+=("$!")
TAVILY_API_KEY="${TAVILY_API_KEY:-}" TAVILY_PUBLISHER_EXTRACTION_APPROVED="$TAVILY_DISCOVERY_APPROVED" node dist/core/worker-main.js & pids+=("$!")
cd "$repo/frontend"
node node_modules/vite/bin/vite.js --host localhost --port "$ui_port" --strictPort & pids+=("$!")
printf '\nInsightForge local demo: %s/w\n' "$APP_ORIGIN"
while true; do
  for pid in "${pids[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      printf 'A local demo service exited. Check the log above.\n' >&2
      exit 1
    fi
  done
  sleep 2
done
