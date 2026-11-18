#!/usr/bin/env bash
# pre-push hook: refuse to push to main. pre-commit sets PRE_COMMIT_REMOTE_BRANCH
# to the branch being pushed to, for example refs/heads/main.
set -euo pipefail

if [[ "${PRE_COMMIT_REMOTE_BRANCH:-}" == "refs/heads/main" ]]; then
  echo "Pushing to main is blocked. Push a branch and open a pull request." >&2
  exit 1
fi
