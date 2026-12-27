#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "$0")/../.." && pwd)"
compose_file="$repo/infra/local/compose.yaml"
project="insightforge-local-$(date +%s)-$$"

for image in postgres:17-alpine temporalio/temporal:1.5.1 localstack/localstack:3.8.1; do
  docker image inspect "$image" >/dev/null 2>&1 || {
    printf 'Local verification requires the already downloaded image %s.\n' "$image" >&2
    exit 1
  }
done

INSIGHTFORGE_LOCAL_DATABASE_PASSWORD="$(node -e "process.stdout.write(require('node:crypto').randomBytes(24).toString('hex'))")"
export INSIGHTFORGE_LOCAL_DATABASE_PASSWORD

compose() {
  docker compose --project-name "$project" --file "$compose_file" "$@"
}

cleanup() {
  compose down --volumes >/dev/null || printf 'Could not clean up test project %s.\n' "$project" >&2
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

compose up --detach --wait

database="$(compose port postgres 5432 | tail -1)"
temporal="$(compose port temporal 7233 | tail -1)"
storage="$(compose port object-store 4566 | tail -1)"
for address in "$database" "$temporal" "$storage"; do
  if [[ "$address" != 127.0.0.1:* ]]; then
    printf 'Expected a loopback test endpoint.\n' >&2
    exit 1
  fi
done

for attempt in $(seq 1 30); do
  if curl --silent --fail --max-time 2 "http://$storage/_localstack/health" >/dev/null; then break; fi
  if [[ "$attempt" == 30 ]]; then
    printf 'The local object store did not become ready.\n' >&2
    exit 1
  fi
  sleep 2
done

compose exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'
\getenv fixture_password POSTGRES_PASSWORD
CREATE ROLE insightforge_api LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'fixture_password';
CREATE ROLE insightforge_relay LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'fixture_password';
CREATE ROLE insightforge_worker LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'fixture_password';
SQL

cd "$repo/backend"
database_url() { printf 'postgresql://%s:%s@%s/postgres' "$1" "$INSIGHTFORGE_LOCAL_DATABASE_PASSWORD" "$database"; }
MIGRATION_DATABASE_URL="$(database_url postgres)" npm run db:migrate
npm run build

# All credentialed integrations use loopback test endpoints. The optional live
# smoke contacts local Gemma and the public World Bank indicator API only.
CORE_TEST_ADMIN_URL="$(database_url postgres)" \
CORE_TEST_API_URL="$(database_url insightforge_api)" \
CORE_TEST_RELAY_URL="$(database_url insightforge_relay)" \
CORE_TEST_WORKER_URL="$(database_url insightforge_worker)" \
CORE_TEST_TEMPORAL_ADDRESS="$temporal" \
CORE_TEST_S3_ENDPOINT="http://$storage" \
RUN_LIVE_RESEARCH="${RUN_LIVE_RESEARCH:-true}" \
./node_modules/.bin/tsx --test --test-concurrency=1 tests/*.test.ts

cd "$repo"
node --test n8n/tests/research-regression.test.cjs
