#!/usr/bin/env bash
# Builds the frontend and uploads it to the site bucket (ADR-0020), from a
# maintainer's machine. CI does the same in two jobs (.github/workflows/main.yml).
#
# Usage: scripts/deploy-site.sh [env]    (env defaults to dev)
# Needs: AWS credentials, Terraform outputs for the environment, `npm ci --prefix web` done.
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

"$root/scripts/upload-site.sh" "$bucket" "$root/web/dist"
echo "Deployed: $site_url"
