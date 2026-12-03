---
name: sast-dast-scanning
version: 1.0.0
domain: security
description: Running and triaging static and dynamic application security scanners in CI without drowning teams in false positives.
keywords: [sast, dast, semgrep, codeql, bandit, owasp zap, static analysis, security scanner, scanner finding, burp suite, false positive]
dependencies: []
permissions: [read_repo, run_security_scan]
departments: [security]
---
Run fast SAST on every PR and DAST against staging on a schedule, tune rules until findings are worth reading, and track real findings to fix with owners and deadlines.

## Checklist
- [ ] Pick scanners per language (Semgrep/CodeQL, Bandit for Python, eslint-plugin-security for JS).
- [ ] Run SAST on changed files in PRs; run full scans nightly on the default branch.
- [ ] Fail PRs only on high-confidence, high-severity rules; report the rest as warnings.
- [ ] Run DAST (ZAP baseline or authenticated scans) against staging, never production data.
- [ ] Triage each finding: true positive, false positive (suppress with reason), or accepted risk (with expiry).
- [ ] Suppress inline with a justification comment, not by disabling rules globally.
- [ ] Assign owners and SLA by severity (e.g. critical 7 days, high 30 days).
- [ ] Write custom rules for patterns that caused past incidents.
- [ ] Track open findings and mean time to remediate over time.
- [ ] Re-scan after fixes to confirm closure.

## Pitfalls
- Turning on every rule at once so developers learn to ignore the scanner.
- Running DAST against production and corrupting real data.
