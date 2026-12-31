#!/usr/bin/env bash
# Tries the app that `docker compose --profile app up` runs, as a program without a browser would.
#   docker-check.sh first EMAIL   signs up with the emailed code
#   docker-check.sh again EMAIL   signs in to the same account, for example after a restart
# Needs curl and jq. Prints no codes and no cookies.
set -euo pipefail

step=$1
email=$2
app="http://127.0.0.1:${APP_PORT:-8080}"
mailpit="http://127.0.0.1:${MAILPIT_UI_PORT:-8025}"
password='camel under the moon'
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT

fail() {
  echo "FAILED: $1" >&2
  exit 1
}

# post PATH JSON: leaves the answer in $folder/body, its headers in $folder/headers
post() {
  local status
  status=$(curl -sS -o "$folder/body" -D "$folder/headers" -w '%{http_code}' \
    -b "$folder/cookies" -c "$folder/cookies" \
    -H 'Content-Type: application/json' -d "$2" "$app$1")
  [ "$status" = 200 ] || fail "$1 answered $status: $(jq -c '.error.code' "$folder/body")"
}

emailed_code() {
  local id code
  for _ in $(seq 20); do
    id=$(curl -sS --get --data-urlencode "query=to:\"$email\"" "$mailpit/api/v1/search" |
      jq -r '.messages[0].ID // empty')
    if [ -n "$id" ]; then
      code=$(curl -sS "$mailpit/api/v1/message/$id" | jq -r '.Text' | tr -d '\r' | grep -xE '[0-9]{6}')
      echo "$code"
      return
    fi
    sleep 0.5
  done
  fail 'no email arrived'
}

curl -fsS "$app/sign-up" | grep -q '<div id="root">' || fail 'the page does not open'

if [ "$step" = first ]; then
  post /api/auth/sign-up \
    "{\"name\":\"Sara\",\"email\":\"$email\",\"password\":\"$password\",\"locale\":\"en\"}"
  post /api/auth/sign-up/verify "{\"code\":\"$(emailed_code)\"}"
  # Over plain http a Secure cookie would never come back.
  if grep -i '^set-cookie:' "$folder/headers" | grep -qi 'secure'; then fail 'a cookie is Secure'; fi
  me=$(curl -fsS -b "$folder/cookies" "$app/api/auth/me" | jq -r '.user.email')
  [ "$me" = "$email" ] || fail 'nobody is signed in after the code'

  # The link of an invitation must open this app, also with another APP_PORT.
  invited="invited-$email"
  company=$(curl -fsS -b "$folder/cookies" -H 'Content-Type: application/json' \
    -d '{"name":"Nasaq"}' "$app/api/companies" | jq -r '.company.id')
  curl -fsS -o /dev/null -b "$folder/cookies" -H 'Content-Type: application/json' \
    -H "X-Company-Id: $company" -d "{\"email\":\"$invited\",\"role\":\"employee\"}" \
    "$app/api/invitations" || fail 'the invitation was not sent'
  id=$(curl -sS --get --data-urlencode "query=to:\"$invited\"" "$mailpit/api/v1/search" |
    jq -r '.messages[0].ID // empty')
  curl -sS "$mailpit/api/v1/message/$id" | jq -r '.Text' | tr -d '\r' |
    grep -q "^http://localhost:${APP_PORT:-8080}/invitations#" || fail 'the link opens another address'

  status=$(curl -sS -o /dev/null -w '%{http_code}' -X POST -b "$folder/cookies" \
    -H 'Origin: http://other.example' "$app/api/auth/sign-out")
  [ "$status" = 403 ] || fail "a request from another site answered $status and not 403"
else
  # A new browser, so the right password leads to a code. A wrong one or no account would be 401.
  post /api/auth/sign-in "{\"email\":\"$email\",\"password\":\"$password\"}"
  [ "$(jq -r .status "$folder/body")" = code_required ] || fail 'the account is not the same'
fi
echo "OK: $step"
