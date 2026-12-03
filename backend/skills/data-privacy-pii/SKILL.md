---
name: data-privacy-pii
version: 1.0.0
domain: security
description: Handling personal data with minimization, retention, consent, deletion, and data subject requests built into the product.
keywords: [pii, personal data, data retention, right to erasure, dsar, data subject, anonymiz, pseudonymiz, consent, privacy, data minimization, ccpa]
dependencies: []
permissions: [read_repo]
departments: [security, architecture, engineering]
---
Collect the least personal data you need, know where every copy lives, delete it on schedule and on request, and keep it out of logs, analytics, and prompts by default.

## Checklist
- [ ] Inventory personal data fields per store, including logs, backups, analytics, and third parties.
- [ ] Justify each field with a purpose; drop or stop collecting what has none.
- [ ] Set retention periods per data type and implement automated deletion jobs.
- [ ] Implement export and deletion for data subject requests across all stores, including derived data.
- [ ] Record consent with timestamp and version; honor withdrawal everywhere it applies.
- [ ] Mask or hash PII in logs, traces, and error reports.
- [ ] Pseudonymize data used for analytics, testing, and model training.
- [ ] Restrict access to raw PII by role and log access.
- [ ] Review subprocessors and data transfers; keep the list current.
- [ ] Document a breach notification procedure with legal timelines.

## Pitfalls
- Deleting a user from the main database while copies remain in backups, search indexes, and vendor tools.
- Copying production PII into staging for convenience.
