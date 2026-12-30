#!/usr/bin/env bash
# Builds the center's image once and publishes it: as `sha-<revision>`, as the tag,
# and last as `production`, which is what servers run. For the workflow
# `center-publish.yml`; tested in test_publish.py.
#   IMAGE         ghcr.io/<owner>/<name>
#   RELEASE_TAG   the git tag, center-*
#   EVENT_SHA     what was pushed: the commit, or the tag's object
#   GHCR_USER, GHCR_TOKEN
set -euo pipefail
export LC_ALL=C
SEQUENCE=pa-home-center.release-sequence
fail() {
  echo "::error::$1" >&2
  exit 1
}

# Before Docker is touched: what is to be published is in main.
[[ "$RELEASE_TAG" =~ ^center-[A-Za-z0-9_.-]+$ && ${#RELEASE_TAG} -le 128 ]] || fail 'The tag has to be one Docker takes as well: center-, then letters, digits, _ . and -, 128 at most.'
revision="$(git rev-parse --verify HEAD)"
[[ "$(git rev-parse --verify "$EVENT_SHA^{commit}")" == "$revision" ]] || fail 'What is checked out is not what was pushed.'
git merge-base --is-ancestor HEAD refs/remotes/origin/main || fail 'The tag is on a commit that is not in main.'

printf '%s' "$GHCR_TOKEN" | docker login ghcr.io --username "$GHCR_USER" --password-stdin

# A server refuses a lower sequence than the one it runs. The time does, unless the clock was put back.
previous=0
if said="$(docker pull --quiet --platform linux/amd64 "$IMAGE:production" 2>&1)"; then
  previous="$(docker image inspect "$IMAGE:production" --format "{{ index .Config.Labels \"$SEQUENCE\" }}")"
  [[ "$previous" =~ ^[1-9][0-9]*$ ]] || fail "The production image has no valid $SEQUENCE."
elif grep -qiE 'manifest unknown|name unknown|not found|denied' <<<"$said"; then
  # GHCR may say `denied` of what is not there. If it is rights that are missing, the push fails as well.
  echo "::notice::There is no production image yet: this is the first."
else
  printf '%s\n' "$said" >&2
  fail 'The production image could not be asked for.'
fi
sequence="$(($(date +%s) * 1000))"
((sequence > previous)) || sequence=$((previous + 1))

built="$IMAGE:sha-$revision"
# Without provenance it is one manifest, with one digest everywhere.
docker build --platform linux/amd64 --provenance=false --file deploy/Dockerfile \
  --label "org.opencontainers.image.source=https://github.com/$GITHUB_REPOSITORY" \
  --label "org.opencontainers.image.revision=$revision" \
  --label "org.opencontainers.image.created=$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --label "$SEQUENCE=$sequence" \
  --tag "$built" .

# Its digest, as the registry took it.
push() {
  local said digest
  said="$(docker push "$1" 2>&1)" || { printf '%s\n' "$said" >&2; fail "$1 was not pushed."; }
  printf '%s\n' "$said" >&2
  digest="$(grep -oE 'digest: sha256:[0-9a-f]{64}' <<<"$said" | sort -u)"
  [[ "$digest" =~ ^digest:\ sha256:[0-9a-f]{64}$ ]] || fail "Not exactly one digest came back for $1."
  printf '%s' "${digest#digest: }"
}
digest="$(push "$built")"
for name in "$RELEASE_TAG" production; do
  docker tag "$built" "$IMAGE:$name"
  got="$(push "$IMAGE:$name")"
  [[ "$got" == "$digest" ]] || fail "$name has another digest than sha-$revision: $got, not $digest."
done
# shellcheck disable=SC2016 # Markdown's.
printf 'Published `%s@%s`\n\n- revision `%s`\n- tag `%s`\n- sequence %s\n' "$IMAGE" "$digest" "$revision" "$RELEASE_TAG" "$sequence" >>"$GITHUB_STEP_SUMMARY"
