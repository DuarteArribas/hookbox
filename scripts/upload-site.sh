#!/usr/bin/env bash
# Uploads an already-built site to its bucket (ADR-0020). Used by
# scripts/deploy-site.sh, and by CI, which builds in a job without AWS access.
#
# Usage: scripts/upload-site.sh <bucket> <dist directory>
# Needs: AWS credentials that may write to the bucket.
#
# Order matters: new assets first, then index.html (which points to them), then
# the old assets are deleted. A page being loaded never points to a missing file.
set -euo pipefail

bucket="${1:?usage: upload-site.sh <bucket> <dist directory>}"
dist="${2:?usage: upload-site.sh <bucket> <dist directory>}"
immutable="public, max-age=31536000, immutable" # hashed names: a new version is a new file

# Only index.html and assets/ are uploaded. Anything else (e.g. a file added to
# web/public) needs its own caching rule here first.
extra="$(find "$dist" -mindepth 1 -maxdepth 1 ! -name index.html ! -name assets)"
if [ -n "$extra" ]; then
  echo "Unexpected files in $dist, add an upload rule for them:" >&2
  echo "$extra" >&2
  exit 1
fi

echo "Uploading to s3://$bucket"
aws s3 sync "$dist/assets" "s3://$bucket/assets" --cache-control "$immutable"
aws s3 cp "$dist/index.html" "s3://$bucket/index.html" --cache-control "no-cache"
aws s3 sync "$dist/assets" "s3://$bucket/assets" --cache-control "$immutable" --delete
