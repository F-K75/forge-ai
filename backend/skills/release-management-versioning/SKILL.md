---
name: release-management-versioning
version: 1.0.0
domain: devops
description: Cutting, tagging, and shipping releases with semantic versioning, release branches, hotfixes, and reproducible artifacts.
keywords: [semantic versioning, semver, release branch, release candidate, hotfix, cherry-pick, version bump, git tag, release train, release artifact]
dependencies: [ci-pipeline-engineering]
permissions: [read_repo]
departments: [delivery, infrastructure, engineering]
---
Every release is a tagged, immutable artifact built once by CI and promoted through environments; hotfixes follow the same path, only faster.

## Checklist
- [ ] Choose a versioning scheme (SemVer or CalVer) and document what triggers major/minor/patch.
- [ ] Build artifacts once per commit in CI; promote the same artifact, never rebuild per environment.
- [ ] Tag releases from CI with the version and commit SHA; protect tags from deletion.
- [ ] Generate release notes from merged PR titles or conventional commits.
- [ ] Use short-lived release branches or trunk + tags; avoid long-lived divergent branches.
- [ ] Define the hotfix path: branch from the released tag, fix, cherry-pick back to main.
- [ ] Gate production promotion on smoke tests and an explicit approver for major releases.
- [ ] Record what version is running in each environment and expose it at a /version endpoint.
- [ ] Keep the previous artifact available for one-command rollback.
- [ ] Run a release retro when a release needs a hotfix within 48 hours.

## Pitfalls
- Rebuilding the image for production and shipping something different from what was tested.
- Hotfixes applied to the release branch but never merged back, so the bug returns.
