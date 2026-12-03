---
name: dev-environment-setup
version: 1.0.0
domain: devops
description: Making local and cloud development environments reproducible with devcontainers, docker compose, and one-command bootstrap.
keywords: [dev environment, devcontainer, docker compose, local setup, bootstrap script, makefile, onboarding script, reproducible environment, nix, local stack]
dependencies: []
permissions: [read_repo]
departments: [infrastructure, engineering]
---
A new engineer should go from clone to running tests with one documented command; pin tool versions and run local dependencies in containers.

## Checklist
- [ ] Write a single entry point (make setup / ./scripts/bootstrap) that installs and verifies everything.
- [ ] Pin language and tool versions (.tool-versions, .nvmrc, pyproject, devcontainer image).
- [ ] Run databases, caches, and queues via docker compose with health checks.
- [ ] Provide seed data and a sample .env with safe defaults; never real secrets.
- [ ] Make common tasks discoverable: make help listing test, lint, run, and reset.
- [ ] Keep local config close to CI so 'works locally' means 'works in CI'.
- [ ] Offer a devcontainer or cloud workspace for zero-install onboarding.
- [ ] Document ports, URLs, and test accounts in the README.
- [ ] Time the setup from a clean machine periodically and fix regressions.
- [ ] Provide a reset command that wipes local state cleanly.

## Pitfalls
- A setup wiki page that drifted from reality years ago.
- Local dependencies on unpinned 'latest' images that break without warning.
