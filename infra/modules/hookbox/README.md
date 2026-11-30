# Module: hookbox

Everything one Hookbox environment needs (ADR-0011): the table, the functions
and their roles, the HTTP and WebSocket APIs, the spend fuse, and the site.
`infra/envs/dev` and `infra/envs/prod` call it with their own inputs
(`variables.tf`); everything else is the same in both.

Every function role carries the permissions boundary `hookbox-app-boundary`,
created by `infra/bootstrap` (ADR-0021), so bootstrap is applied first.
