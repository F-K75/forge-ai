---
name: backup-disaster-recovery
version: 1.0.0
domain: devops
description: Designing and testing backups, restores, and disaster recovery to meet explicit RPO and RTO targets.
keywords: [backup, backups, disaster recovery, restore, rpo, rto, point-in-time recovery, failover, dr drill, multi-region, snapshot retention]
dependencies: [infrastructure-as-code]
permissions: [read_repo, write_infra]
departments: [infrastructure]
---
A backup does not exist until a restore has been tested; set RPO/RTO per system, automate backups, and drill restores on a schedule.

## Checklist
- [ ] List stateful systems (databases, object storage, queues, secrets) and set RPO and RTO for each.
- [ ] Enable automated backups or point-in-time recovery matching the RPO.
- [ ] Store copies in a separate account/region with immutable or write-once retention.
- [ ] Encrypt backups and restrict who can delete them.
- [ ] Back up configuration and IaC state, not just data.
- [ ] Write a restore runbook with exact commands and expected durations.
- [ ] Run restore drills at least quarterly into an isolated environment and verify data integrity.
- [ ] Measure actual restore time against RTO and fix gaps.
- [ ] Plan regional failover: DNS, replicas, secrets, and capacity in the secondary region.
- [ ] Alert on failed or missing backups, not only on successful ones.

## Pitfalls
- Backups in the same account as production, deleted by the same compromised credentials.
- Never testing restore and discovering corrupt or incomplete backups during an incident.
