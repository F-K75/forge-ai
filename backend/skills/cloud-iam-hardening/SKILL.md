---
name: cloud-iam-hardening
version: 1.0.0
domain: security
description: Locking down cloud IAM, service accounts, and resource policies to least privilege, eliminating public exposure and long-lived keys.
keywords: [iam, iam policy, least privilege, service account, assume role, bucket policy, public bucket, workload identity, cspm, access key, privilege escalation]
dependencies: [infrastructure-as-code]
permissions: [read_repo]
departments: [security, infrastructure]
---
Replace long-lived keys with short-lived roles, scope every principal to the actions and resources it uses, and continuously check for public or over-privileged resources.

## Checklist
- [ ] Inventory human and machine principals; remove unused users, roles, and keys.
- [ ] Enforce SSO + MFA for humans; no shared root or admin accounts.
- [ ] Use workload identity / instance roles / OIDC federation for CI instead of static access keys.
- [ ] Scope policies to specific actions and resource ARNs; remove wildcards (*:*).
- [ ] Use access analyzer or last-accessed data to trim unused permissions.
- [ ] Block public access on storage buckets at the account level; allowlist exceptions.
- [ ] Separate production into its own account/project with tighter access.
- [ ] Check for privilege-escalation paths (iam:PassRole, policy attach, key creation).
- [ ] Manage IAM in IaC with review; alert on console-made changes.
- [ ] Run a CSPM or policy-as-code check in CI and on a schedule.

## Pitfalls
- CI pipelines holding admin access keys that never rotate.
- Granting broad wildcard permissions 'temporarily' and never revisiting them.
