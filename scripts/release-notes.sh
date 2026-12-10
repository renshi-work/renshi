#!/usr/bin/env bash
# Prints the release notes of a version as markdown: every commit since the previous v* tag,
# newest first, merges, version bumps and "WIP" commits left out.
#
#   scripts/release-notes.sh v0.4.0            notes of an existing tag
#   scripts/release-notes.sh v0.4.0 HEAD       notes of a tag not created yet, up to HEAD
#
# Used by .github/workflows/release.yml (needs the full history: checkout with fetch-depth 0).
set -euo pipefail

tag="${1:?usage: release-notes.sh <tag> [ref]}"
ref="${2:-$tag}"
version="${tag#v}"

prev="$(git describe --tags --abbrev=0 --match 'v*' "$ref^" 2>/dev/null || true)"
if [ -n "$prev" ]; then range="$prev..$ref"; else range="$ref"; fi

changes="$(
  git log --no-merges --format='%s' "$range" \
    | sed -E 's/[[:space:]]*\[skip ci\]//' \
    | grep -vxE '(Release )?v?[0-9]+\.[0-9]+\.[0-9]+([-+].*)?' \
    | grep -vxiE 'wip' \
    | sed 's/^/- /' \
    || true
)"

echo "## What's changed in Renshi $version"
echo
if [ -n "$changes" ]; then echo "$changes"; else echo "- Maintenance release"; fi
if [ -n "$prev" ] && [ -n "${GITHUB_REPOSITORY:-}" ]; then
  echo
  echo "**Full changelog:** https://github.com/$GITHUB_REPOSITORY/compare/$prev...$tag"
fi
