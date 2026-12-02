# Hookbox

[![deploy](https://github.com/DuarteArribas/hookbox/actions/workflows/main.yml/badge.svg)](https://github.com/DuarteArribas/hookbox/actions/workflows/main.yml)
[![release](https://img.shields.io/github/v/release/DuarteArribas/hookbox)](https://github.com/DuarteArribas/hookbox/releases)
[![license: MIT](https://img.shields.io/github/license/DuarteArribas/hookbox)](LICENSE)

A webhook inbox. Open the page, get a private capture URL, point a webhook sender at it, and watch every request it sends arrive in your browser within about a second, in full.

Hookbox **records** requests so you can understand a webhook before writing the code that handles it. It never acts on them or forwards them.

**[Try it live →](https://drdoyoq0fuaqj.cloudfront.net)** No sign-up: you get a capture URL straight away. Then, from a terminal: `curl -X POST -d 'hello=world' <your capture URL>`.

![Hookbox: the inbox with a Stripe webhook open in the inspector, its JSON body formatted and its headers listed](docs/images/hookbox-inspector.png)

> **Status:** v0.1.0 released. Dev and prod run on AWS, deployed by the pipeline on every merge. See the [changelog](CHANGELOG.md) and the [roadmap](#roadmap).

## Highlights

- **Live in under a second:** a captured webhook reaches the open page in 859 ms at p95, over WebSockets ([measured](docs/02-requirements.md#non-functional-requirements)).
- **About $0 a month:** fully serverless and pay-per-use. The month it was built cost **$0.01** in usage ([measured](docs/06-cost-estimate.md#measured)).
- **Safe to run in public:** per-bin and global rate limits, and a spend fuse that shuts every route automatically when usage spikes ([ADR-0017](docs/adr/0017-spend-fuse.md)).
- **No stored cloud keys:** GitHub Actions signs in to AWS with OIDC, through roles that can't escalate, guarded by a permissions boundary ([ADR-0021](docs/adr/0021-ci-role-permissions.md)).
- **Continuous deployment with guard rails:** every merge deploys dev, smoke-tests it, then prod; a deploy stops before destroying anything ([ADR-0022](docs/adr/0022-deploys-stop-on-destroy.md)).
- **Infrastructure as code, end to end:** one Terraform module builds each environment; an environment was torn down and rebuilt by the pipeline alone ([decommissioning](docs/decommissioning.md)).
- **Security by design:** captured content always rendered as text, a strict Content-Security-Policy, single-use tickets for live connections, and a [threat model](docs/05-threat-model.md).
- **Decisions on record:** 25 [architecture decision records](docs/adr/), a [runbook](docs/runbook.md) and a [retrospective](docs/retrospective.md).

## Features (v0.1)

- **Instant capture URL**, with no sign-up. The bin belongs to the browser that created it.
- **Captures any request:** any method, any sub-path, headers and body exactly as sent.
- **Live inbox:** new requests appear without a refresh, marked unread.
- **Inspector:** a readable title, sender badges (GitHub, Stripe, …), a formatted body, a header table, and "retry of" labels for redelivered webhooks.
- **Copy as `curl`**, to replay a request against your own code.
- **Private and temporary:** bins expire after 24 hours without activity, or after 7 days at most.
- **Cheap and safe to run in public:** rate limits, a global ceiling and an automatic spend fuse.

The full list is in [docs/02-requirements.md](docs/02-requirements.md).

![The inbox: five captured requests, each titled by its sender, with GitHub's redelivery labelled as a retry](docs/images/hookbox-inbox.png)

## How it works

```mermaid
flowchart LR
  browser["Browser (React)"] -->|HTTPS| cf["CloudFront"] -->|OAC| s3[("S3: the site")]
  browser -->|page API| http["API Gateway: HTTP API"]
  sender["Webhook sender"] -->|"POST /h/…"| http
  http --> api["λ api"] & capture["λ capture"]
  browser <-->|live updates| ws["API Gateway: WebSocket API"]
  ws -->|$connect| push["λ push"]
  capture -->|push| ws
  api & capture & push --> ddb[("DynamoDB")]
  alarms["CloudWatch alarms"] --> sns["SNS"] --> fuse["λ fuse"] -.->|"throttles to 0"| http & ws
```

A serverless application on AWS (us-east-1):

- **React single-page app** served from S3 through CloudFront.
- **API Gateway** HTTP API and WebSocket API in front of four **Lambda** functions:
  - `capture` stores incoming webhooks.
  - `api` serves the page.
  - `push` registers live connections.
  - `fuse` shuts the public routes if usage spikes.
- **DynamoDB**, one table, with expiry by TTL.
- **CloudWatch** for logs, metrics and alarms.
- Everything is defined in **Terraform**, and delivered by **GitHub Actions** through OIDC (no stored AWS keys).

Architecture: [docs/03-architecture.md](docs/03-architecture.md). Every decision and its trade-offs: [docs/adr/](docs/adr/).

## Prerequisites

Added as each milestone needs them:

| Tool | Used for | From milestone |
| --- | --- | --- |
| Git, GitHub CLI (`gh`) | Source control, issues, pull requests | M0 |
| [uv](https://docs.astral.sh/uv/) | Python version, virtual environment, dependencies | M0 |
| [pre-commit](https://pre-commit.com/) | Formatters, linters and the secret scan before each commit | M0 |
| AWS CLI 2.32 or later | Signing in to AWS (`aws login`), deploying and inspecting resources | M0 |
| Terraform 1.15 or later, [TFLint](https://github.com/terraform-linters/tflint) | Infrastructure, and its linter | M2 |
| Node.js 26 (LTS), npm | Frontend build, tests and tooling | M5 |

## Setup

Install the Git hooks once per clone:

```sh
pre-commit install
```

From then on, every commit runs the checks in [`.pre-commit-config.yaml`](.pre-commit-config.yaml) on the staged files: file hygiene, a secret scan (gitleaks), Ruff for Python, from M2 `terraform fmt` and TFLint, and from M5 Prettier, ESLint and the TypeScript type check for the frontend. Before each push, the frontend tests run. Commits and pushes to `main` are refused.

The frontend hooks use the tools installed in `web/`, so install them once (and again when `web/package-lock.json` changes):

```sh
npm ci --prefix web
``` To run every check on the whole repository:

```sh
pre-commit run --all-files
```

To work with AWS, sign in with `aws login`; the CLI then uses short-term credentials and no access keys. The account and identities are described in [docs/aws-account.md](docs/aws-account.md).

### Frontend

The page is a React and TypeScript single-page app in `web/`, built with Vite. It calls the dev page API, whose CORS rules allow `http://localhost:5173`. Point it at the API once:

```sh
cp web/.env.example web/.env.local
terraform -chdir=infra/envs/dev output -raw api_url
```

Put that URL in `web/.env.local` as `VITE_API_URL`, then start the dev server at http://localhost:5173:

```sh
npm --prefix web run dev
```

The API's TypeScript types are generated from [`docs/api/openapi.yaml`](docs/api/openapi.yaml) into `web/src/api/schema.d.ts`. A pre-commit hook regenerates them whenever the contract changes; by hand:

```sh
npm --prefix web run gen:api
```

### Infrastructure

The Terraform code is in `infra/` ([ADR-0011](docs/adr/0011-terraform-layout-and-state.md)). Run every command from the repository root; `-chdir` picks the folder. Sign in with `aws login` first.

Read every plan before applying it, starting with the number of resources to destroy. Saving the plan with `-out` and applying that file applies exactly what was reviewed. Plan files contain every value, so delete them after use; they are git-ignored.

**Bootstrap** holds what must exist before anything else: the state bucket, the budget, and CI's identity in AWS (the GitHub OIDC provider, the plan and deploy roles, and the permissions boundary every function role carries, [ADR-0021](docs/adr/0021-ci-role-permissions.md)). Apply it before any environment. It's applied rarely, by hand, and its state is a local file, `infra/bootstrap/terraform.tfstate`, which is git-ignored. Keep a private copy of it after each apply.

Copy `infra/bootstrap/terraform.tfvars.example` to `terraform.tfvars` in the same folder and set `alert_email` and `github_subject_prefix`. Then:

```sh
terraform -chdir=infra/bootstrap init
terraform -chdir=infra/bootstrap plan -out=bootstrap.tfplan
terraform -chdir=infra/bootstrap apply bootstrap.tfplan
rm infra/bootstrap/bootstrap.tfplan
terraform -chdir=infra/bootstrap output state_bucket
```

In a new AWS account, apply bootstrap first, then put the `state_bucket` output in `infra/envs/dev/backend.tf`.

If bootstrap's state is lost, don't apply: with an empty state, Terraform would create a second bucket and fail on the budget. Bring the existing resources back with `import` blocks, plan until it shows only imports, then apply.

**The dev environment** keeps its state in the state bucket, with locking:

```sh
terraform -chdir=infra/envs/dev init
terraform -chdir=infra/envs/dev plan -out=dev.tfplan
terraform -chdir=infra/envs/dev apply dev.tfplan
rm infra/envs/dev/dev.tfplan
```

To take everything down (deploys stopped first, environments, GitHub settings, bootstrap, then the bill), follow [docs/decommissioning.md](docs/decommissioning.md).

### Deploying the site

Terraform creates the site's bucket and CloudFront distribution. The built files are uploaded separately, by a script ([ADR-0020](docs/adr/0020-site-deploy-and-csp.md)). After `npm ci --prefix web` and with the dev environment applied:

```sh
scripts/deploy-site.sh dev
```

It builds the site against the environment's `api_url` output, uploads it, and prints the site's address (`terraform -chdir=infra/envs/dev output site_url`). Hashed files under `assets/` are cached for a year; `index.html` is revalidated on every visit, so a deploy shows on the next page load without a CloudFront invalidation.

## Usage

*Not yet available. The first usable version is the v0.1 release.*

## Configuration

Values that must stay out of the repository go in git-ignored files, each with a committed example:

| File | Holds |
| --- | --- |
| `infra/bootstrap/terraform.tfvars` | `alert_email`: where budget alerts go. `github_subject_prefix`: how GitHub's identity tokens name this repository, the only one whose workflows may use the CI roles. Get it with `gh api repos/<owner>/<name>/actions/oidc/customization/sub --jq .sub_claim_prefix`. Copy [`terraform.tfvars.example`](infra/bootstrap/terraform.tfvars.example) |
| `infra/envs/dev/terraform.tfvars` | `alert_email`: subscribed to the alarm topic (spend fuse and, later, alarms). Copy [`terraform.tfvars.example`](infra/envs/dev/terraform.tfvars.example) and confirm the subscription email AWS sends |
| `infra/envs/prod/terraform.tfvars` | The same, for prod, for local plans only: prod is applied by the pipeline. Confirm prod's subscription email too |
| `web/.env.local` | `VITE_API_URL`: the page API the frontend calls during local development. Copy [`.env.example`](web/.env.example). Not a secret, but it differs per environment. The deploy script sets it from Terraform instead |

CI reads these from the repository's settings (**Settings → Secrets and variables → Actions**):

| Name | Kind | Holds |
| --- | --- | --- |
| `AWS_PLAN_ROLE_ARN` | variable | The plan role, from `terraform -chdir=infra/bootstrap output -raw ci_plan_role_arn` |
| `AWS_DEPLOY_ROLE_ARN` | variable | The deploy role, from `terraform -chdir=infra/bootstrap output -raw ci_deploy_role_arn` |
| `ALERT_EMAIL` | secret | The same `alert_email` as dev's `terraform.tfvars`. Set it twice: as an Actions secret and as a Dependabot secret (`gh secret set ALERT_EMAIL --app dependabot`), because Dependabot's pull requests only see Dependabot secrets |

Limits are defined in [docs/02-requirements.md](docs/02-requirements.md#limits).

## Project structure

```text
docs/
  01-vision.md            problem, goals, scope
  02-requirements.md      functional and non-functional requirements, limits
  03-architecture.md      context, containers, main flows
  04-detailed-design.md   data model, API, errors, flows
  05-threat-model.md      threats and mitigations
  06-cost-estimate.md     costs and guardrails
  07-risk-register.md     project risks
  backlog.md              milestones M0–M9
  aws-account.md          AWS account setup and checks
  runbook.md              alarms, resetting the fuse, rolling back, common failures
  decommissioning.md      taking everything down, in order, and checking the bill
  retrospective.md        v0.1.0: what went well, what didn't, what we'd change
  adr/                    architecture decision records
  api/openapi.yaml        HTTP API contract
.github/dependabot.yml    automated dependency update pull requests
.github/ISSUE_TEMPLATE/   issue forms (bug, feature); security reports go to SECURITY.md
.github/pull_request_template.md   the pull request checklist
.github/workflows/       CI: pull-request.yml (checks and plans), main.yml (deploy dev, then prod), deploy.yml (one environment)
app/
  src/hookbox/            the Lambda functions' code (capture.py, shared modules)
  tests/                  pytest tests, against an in-memory fake DynamoDB (moto)
  scripts/                dev-only helpers
web/
  src/                    the React app: components, theme.css, api/ (client and generated types)
  index.html              the page Vite builds the app into
  scripts/                dev-only measurement scripts (Node)
  package.json            npm scripts and dependencies (locked in package-lock.json)
infra/
  bootstrap/              prerequisites for remote state and CI (local state)
  modules/hookbox/        every resource of one environment, defined once (ADR-0011)
  envs/dev/               the dev environment: the module with dev's inputs, plus its state settings
  envs/prod/              the prod environment: the same module, changed only through the pipeline
scripts/hooks/            Git hook scripts used by pre-commit
scripts/deploy-site.sh    builds the frontend and uploads it (upload-site.sh) from a maintainer's machine
scripts/smoke-test.sh     checks a deployed environment end to end
.pre-commit-config.yaml   checks run before each commit and push
ruff.toml                 Python linter and formatter settings
.tflint.hcl               Terraform linter settings
```


## Tests

The frontend tests (Vitest, React Testing Library) run offline in a simulated browser, with the API mocked:

```sh
npm --prefix web test
```

The Python tests run offline, against a fake DynamoDB in memory, so they need no AWS access:

```sh
uv run --directory app pytest
```

The first run creates `app/.venv` with Python 3.15 and the dev dependencies from `app/uv.lock`.

To try capture against the real dev table, create a bin with the dev-only script (after `aws login`):

```sh
uv run --directory app python scripts/create_dev_bin.py hookbox-dev-data
```

To measure capture latency, send rounds of concurrent captures. The first round is mostly cold starts:

```sh
uv run --directory app python scripts/measure_capture.py https://<api>.execute-api.us-east-1.amazonaws.com/h/<capture token>
```

Then compare cold and warm invocations, server-side, with this CloudWatch Logs Insights query on `/aws/lambda/hookbox-dev-capture` (results in [ADR-0019](docs/adr/0019-accept-cold-starts.md)):

```text
filter @type = "REPORT"
| fields ispresent(@initDuration) as cold, @duration + coalesce(@initDuration, 0) as serverMs
| stats count(*) as requests, pct(serverMs, 50) as p50, pct(serverMs, 95) as p95, max(serverMs) as worst by cold
```

To measure freshness (NFR-2: a captured request reaches an open page within 1 s, p95), run the Node script. It creates its own bin, connects as the page does, sends webhooks one at a time, times each push, and deletes the bin:

```sh
node web/scripts/measure-freshness.mjs "$(terraform -chdir=infra/envs/dev output -raw api_url)"
```

### In CI

Every pull request runs [`.github/workflows/pull-request.yml`](.github/workflows/pull-request.yml) ([ADR-0012](docs/adr/0012-ci-cd-github-actions-oidc.md)). A ruleset on `main` requires both of its jobs to pass before a merge ([ADR-0023](docs/adr/0023-public-repository.md)):

- **checks**, with no AWS access: a gitleaks scan of the whole history, every pre-commit hook on all files, `terraform validate`, the Python tests, and the frontend tests and build.
- **plan**: `terraform plan` for dev and for prod, as two checks, with the read-only plan role ([ADR-0021](docs/adr/0021-ci-role-permissions.md)), shown on the run's summary page. Pull requests from forks don't get this job.

Every merge to `main` runs [`.github/workflows/main.yml`](.github/workflows/main.yml), which deploys **dev, then prod** with [`deploy.yml`](.github/workflows/deploy.yml), one deploy at a time. Prod starts only if dev's smoke test passed. For each environment:

1. **apply**, with the deploy role: a fresh `terraform plan`. If it would destroy or replace anything, the run stops and lists those resources; apply them by hand if intended ([ADR-0022](docs/adr/0022-deploys-stop-on-destroy.md)). Otherwise it applies.
2. **build site**, with no AWS access.
3. **deploy site**, with the deploy role: `scripts/upload-site.sh`.
4. **smoke test**: `scripts/smoke-test.sh` creates a bin, captures a request, reads it back, checks the site's security headers, and deletes the bin. Run it by hand with:

```sh
scripts/smoke-test.sh "$(terraform -chdir=infra/envs/dev output -raw api_url)" "$(terraform -chdir=infra/envs/dev output -raw site_url)"
```

To redeploy without a new commit (for example, to reset the spend fuse), run the workflow from the Actions tab, or with `gh workflow run main.yml`.

### Monitoring

Each environment has a CloudWatch dashboard: requests, errors and latency for both APIs, each function's errors, duration and throttles, the table's capacity and throttling, and every alarm's state. Open it with:

```sh
terraform -chdir=infra/envs/prod output -raw dashboard_url
```

Prod's alarms ([ADR-0024](docs/adr/0024-lean-alarms.md)) email the address in `alert_email` once its subscription is confirmed. Every log group keeps 14 days of logs. The [runbook](docs/runbook.md) says what to do when an alarm fires or a deploy fails, including resetting the spend fuse and rolling back.

## Roadmap

| Milestone | Scope |
| --- | --- |
| M0 | Repository foundations, AWS account |
| M1 | A first Lambda, by hand |
| M2 | Terraform basics |
| M3 | Capture path, with cost guardrails |
| M4 | Page API |
| M5 | Frontend |
| M6 | Live push |
| M7 | CI/CD |
| M8 | Terraform module and prod environment |
| M9 | Observability, then the **v0.1** release ✅ |

All nine milestones are done. Details in [docs/backlog.md](docs/backlog.md). Next: signature verification and custom responses (v0.2).

## Lessons learned

From the [v0.1.0 retrospective](docs/retrospective.md):

- **Start with the smallest useful scope.** Several features were designed early and later dropped as not worth their cost.
- **Read the logs before forming a theory.** A guessed cause for lost pushes was wrong; the logs named the real one in one query.
- **Ask the system, not the example.** Token formats, required roles and metric meanings differed from documentation examples.
- **Measure as soon as something works end to end.** The freshness measurement found 1 push in 6 lost before anyone used the feature.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes, not in a public issue.

## License

[MIT](LICENSE)
