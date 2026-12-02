# Contributing

## Setup

Follow [Setup in the README](README.md#setup), including `pre-commit install` and `npm ci --prefix web`, so formatting, linting, type checks and the secret scan run before every commit.

If a hook fails, the commit is stopped. Hooks that fix files (formatters, whitespace) leave the fixes unstaged: review them, `git add` them and commit again. Don't skip hooks with `--no-verify`.

## Work items

- Work is planned in [docs/backlog.md](docs/backlog.md) as items `M<milestone>-<n>`, grouped into GitHub milestones.
- Each item becomes a GitHub issue when its milestone starts. The issue title starts with the item ID, for example `M0-1: README`.
- Anything not in the backlog needs a requirement or an ADR first.

## Branches

- `main` is always releasable. Nothing is pushed to it directly.
- Create a short-lived branch from an up-to-date `main`, named `<type>/<item>-<short-description>`:
  - `feat/m3-4-rate-counters`
  - `docs/m0-1-readme`
- Types are the same as commit types (below).

## Commits

[Conventional Commits](https://www.conventionalcommits.org/): `<type>(<optional scope>): <summary>`, in the imperative and in lowercase.

| Type | For |
| --- | --- |
| `feat` | A new capability |
| `fix` | A bug fix |
| `docs` | Documentation only |
| `refactor` | A code change that neither fixes a bug nor adds a feature |
| `test` | Adding or fixing tests |
| `chore` | Tooling, dependencies, housekeeping |
| `ci` | The CI/CD pipeline |

Examples: `feat(capture): add per-bin rate counters`, `docs(readme): add setup steps`.

Explain *why* in the commit body when the summary alone doesn't make it clear.

## Pull requests

Opening a pull request fills in a checklist ([.github/pull_request_template.md](.github/pull_request_template.md)). Issues use the forms in [.github/ISSUE_TEMPLATE](.github/ISSUE_TEMPLATE/); security problems go privately, as [SECURITY.md](SECURITY.md) describes.

1. **One backlog item per pull request.** Keep pull requests small. Tiny, related, low-risk items (for example, several short docs) may share one pull request if its description says so.
2. **Title:** a Conventional Commit summary. It becomes the commit on `main`.
3. **Description:** what changed, why, how it was tested, and `Closes #<issue>`.
4. **Checks:** formatters, linters and tests pass locally and in CI. The pull request workflow also shows the `terraform plan` for dev on the run's summary page: read it, starting with the number of resources to destroy.
5. **Dependencies:** a pull request that adds a package manager (for example the first `package.json`) also adds its entry to [`.github/dependabot.yml`](.github/dependabot.yml).
6. **Docs:** update every document the change affects, in the same pull request. ADRs are never edited after they are merged: a changed decision gets a new ADR. Add user-visible changes to `CHANGELOG.md` under `[Unreleased]`.
7. **Review**, then **squash merge**, so `main` gets one commit per pull request. Delete the branch afterwards.

GitHub enforces the essentials with a ruleset on `main` ([ADR-0023](docs/adr/0023-public-repository.md)): changes only through pull requests, squash merges only, the `checks` and `terraform plan (dev)` jobs must pass, and no force-pushes. Secret scanning and push protection refuse pushes that contain known secret formats.

## Security

Never commit secrets or real captured data. Report a vulnerability privately to the maintainer instead of opening a public issue.
