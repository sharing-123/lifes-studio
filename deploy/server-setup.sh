#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
DOMAIN="${1:?usage: server-setup.sh <domain> [login-name]}"
LOGIN="${2:-lifes}"
HTTP_PORT="${HTTP_PORT:-80}"
HTTPS_PORT="${HTTPS_PORT:-443}"
PROJECT="${PROJECT:-lifes-prod}"
die() { echo "FAILED. $*" >&2; exit 1; }
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || die "invalid domain"
[[ "$LOGIN" =~ ^[A-Za-z0-9._-]{1,32}$ ]] || die "invalid login name"
[ -f ../work/models/camus/model_card.json ] || die "CAMUS weights are missing"

if [ "${SKIP_SYSTEM:-0}" != 1 ]; then
  if ! docker compose version >/dev/null 2>&1 || ! docker buildx version >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    apt-get install -y docker.io docker-compose-v2 docker-buildx ufw openssl curl
    systemctl enable --now docker
  fi
  ufw allow OpenSSH
  ufw allow 80/tcp
  ufw allow 443
  ufw --force enable
  chmod -R a+rX ../work/models
fi

umask 077
OLD="$(grep '^POSTGRES_PASSWORD=' .env 2>/dev/null || true)"
[ -n "$OLD" ] || OLD="POSTGRES_PASSWORD=$(openssl rand -hex 24)"
CADDYFILE=Caddyfile; EXPECT=401
if [ "${PUBLIC:-0}" = 1 ]; then CADDYFILE=Caddyfile.public; EXPECT=200; fi
ORIGIN="https://$DOMAIN"
[ "$HTTPS_PORT" = 443 ] || ORIGIN="$ORIGIN:$HTTPS_PORT"
printf '%s\nSITE_ADDRESS=%s\nALLOWED_ORIGINS=%s\nHTTP_PORT=%s\nHTTPS_PORT=%s\nCADDYFILE=%s\n' \
  "$OLD" "$DOMAIN" "$ORIGIN" "$HTTP_PORT" "$HTTPS_PORT" "$CADDYFILE" > .env

mkdir -p secrets
if [ "$EXPECT" = 200 ]; then
  [ -e secrets/users ] || : > secrets/users
elif [ ! -s secrets/users ] || [ "${RESET_PASSWORD:-0}" = 1 ]; then
  echo "Choose a web password for '$LOGIN' (12 characters or more, hidden while typing)."
  if [ -t 0 ]; then
    read -rsp "Password  " P1; echo
    read -rsp "Repeat    " P2; echo
  else
    IFS= read -r P1; P2="$P1"
  fi
  [ "$P1" = "$P2" ] || die "the passwords differ"
  [ "${#P1}" -ge 12 ] || die "password shorter than 12 characters"
  HASH="$(printf '%s\n' "$P1" | docker run -i --rm caddy:2-alpine caddy hash-password | tr -d '\r')"
  unset P1 P2
  [[ "$HASH" == \$2* ]] || die "password hashing failed"
  printf '%s %s\n' "$LOGIN" "$HASH" > secrets/users
fi

compose() { docker compose -p "$PROJECT" -f compose.prod.yaml --env-file .env "$@"; }
compose up -d --build --wait --wait-timeout 600
compose restart caddy

echo "Checking HTTPS"
CURL=(curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$DOMAIN:$HTTPS_PORT:127.0.0.1")
[ "${CURL_INSECURE:-0}" = 1 ] && CURL+=(-k)
CODE=000
for _ in $(seq 1 30); do
  CODE="$("${CURL[@]}" "$ORIGIN/api/health" || true)"
  [ "$CODE" = "$EXPECT" ] && break
  sleep 3
done
[ "$CODE" = "$EXPECT" ] || die "HTTPS is not ready (status $CODE). Inspect with docker compose -p $PROJECT logs caddy"
compose exec -T app python -c "import json,urllib.request as u; h=json.load(u.urlopen('http://127.0.0.1:8010/api/health')); c=h['cardiac_model']; print('Database',h['database'],'| CAMUS model',c['available']); raise SystemExit(0 if c['available'] else 1)" \
  || die "the container cannot read the CAMUS model"
if [ "$EXPECT" = 200 ]; then echo "Done. $ORIGIN is open without a password."
else echo "Done. Open $ORIGIN and sign in as '$LOGIN'."; fi
