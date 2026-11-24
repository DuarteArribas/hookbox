#!/usr/bin/env bash
# Builds the frontend and uploads it to the site bucket (ADR-0020).
#
# Usage: scripts/deploy-site.sh [env]    (env defaults to dev)
# Needs: AWS credentials, Terraform outputs for the environment, `npm ci --prefix web` done.
#
# Order matters: new assets first, then index.html (which points to them), then
# the old assets are deleted. A page being loaded never points to a missing file.
set -euo pipefail

env="${1:-dev}"
root="$(cd "$(dirname "$0")/.." && pwd)"
tf_dir="$root/infra/envs/$env"

bucket="$(terraform -chdir="$tf_dir" output -raw site_bucket)"
api_url="$(terraform -chdir="$tf_dir" output -raw api_url)"
site_url="$(terraform -chdir="$tf_dir" output -raw site_url)"

echo "Building the site for $api_url"
# A variable already in the environment wins over web/.env.local.
VITE_API_URL="$api_url" npm --prefix "$root/web" run build

dist="$root/web/dist"
immutable="public, max-age=31536000, immutable" # hashed names: a new version is a new file

# Only index.html and assets/ are uploaded. Anything else (e.g. a file added to
# web/public) needs its own caching rule here first.
extra="$(find "$dist" -mindepth 1 -maxdepth 1 ! -name index.html ! -name assets)"
if [ -n "$extra" ]; then
  echo "Unexpected files in web/dist, add an upload rule for them:" >&2
  echo "$extra" >&2
  exit 1
fi

echo "Uploading to s3://$bucket"
aws s3 sync "$dist/assets" "s3://$bucket/assets" --cache-control "$immutable"
aws s3 cp "$dist/index.html" "s3://$bucket/index.html" --cache-control "no-cache"
aws s3 sync "$dist/assets" "s3://$bucket/assets" --cache-control "$immutable" --delete

echo "Deployed: $site_url"
