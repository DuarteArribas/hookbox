# ADR-0011: Terraform layout, remote state and bootstrap

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

All infrastructure is defined in Terraform and nothing is created by hand ([vision](../01-vision.md#engineering-goals), [NFR-13](../02-requirements.md#non-functional-requirements)). Deployments run through CI. Terraform keeps a **state file** that maps resources in code to real AWS resources, and it must be shared between the maintainer's machine and CI, protected from concurrent writes, and recoverable.

Changes should be tried before they reach production. On a serverless stack an idle environment costs close to nothing ([ADR-0002](0002-serverless-architecture.md)).

## Decision drivers

- Everything as code, including the pieces that must exist before CI can run.
- **D4:** running cost close to zero.
- Safety: a change can be tried in a non-production environment, and two runs can't corrupt the state.

## Options considered

**State storage:**

1. Local state file.
2. S3 bucket (remote backend) with S3-native locking.
3. HCP Terraform (hosted service).

**Environments:**

1. Production only.
2. Development and production in **separate AWS accounts**.
3. Development and production in **one AWS account**, separated by resource names and state files.

**Layout:**

1. One configuration with Terraform workspaces per environment.
2. One folder per environment, each using shared modules.

**Bootstrap** (resources needed before the remote state and CI can work):

1. Created once with documented AWS CLI commands.
2. A small separate Terraform configuration with local state.

## Decision

- **State:** an S3 bucket in us-east-1 ([ADR-0010](0010-region-us-east-1.md)), with versioning, encryption and all public access blocked. Locking uses S3 itself (Terraform's `use_lockfile`), so no lock table is needed. Each environment has its own state file.
- **Environments:** `dev` and `prod` in **one AWS account**. Resource names carry the environment (`hookbox-dev-…`, `hookbox-prod-…`).
- **Layout:**

  ```text
  infra/
    bootstrap/        state bucket, GitHub OIDC trust, CI roles (local state)
    modules/hookbox/  every application resource, defined once
    envs/dev/         uses the module with dev settings
    envs/prod/        uses the module with prod settings
  ```

- **Bootstrap:** a separate Terraform configuration with local state, applied once by the maintainer from their machine. It holds everything CI needs before it can run: the state bucket and the CI identity (see the CI/CD decision). A new account is set up by applying it once.

Folders were chosen over workspaces because the environment is visible in the path, which makes applying to the wrong one less likely. Hand-run CLI commands were rejected because they contradict "nothing created by hand" and drift from the code.

## Consequences

- **Good:** the whole system, including its prerequisites, is recreatable from the repository.
- **Good:** dev costs close to nothing while idle, and changes can be tried there first.
- **Bad:** the bootstrap's own local state lives on the maintainer's machine. If it's lost, the bootstrap resources must be imported back into Terraform. They're few and rarely change.
- **Bad:** one account means AWS itself doesn't separate dev from prod. A mistake with broad permissions could affect both. Separation relies on naming, separate state files and narrowly scoped roles.

## Reversal trigger

If production starts holding data that matters, or more people get access: move each environment to its own AWS account.
