---
name: cloud-cost-finops
version: 1.0.0
domain: devops
description: Finding and cutting cloud infrastructure spend through cost allocation, rightsizing, commitments, and waste cleanup.
keywords: [finops, cloud cost, cloud bill, aws bill, rightsiz, reserved instance, savings plan, spot instance, idle resource, cost allocation, egress cost]
dependencies: [infrastructure-as-code]
permissions: [read_repo, write_infra]
departments: [infrastructure]
---
Make spend visible per team and service first, then remove waste, rightsize, and only then buy commitments for the stable baseline.

## Checklist
- [ ] Enforce cost-allocation tags (team, service, environment) via IaC policy.
- [ ] Build a cost dashboard by service and environment with week-over-week change.
- [ ] Find idle resources: unattached volumes, old snapshots, unused IPs, idle load balancers, zombie dev environments.
- [ ] Rightsize compute and databases from p95 utilization, not peak guesses.
- [ ] Schedule non-production environments to scale down outside working hours.
- [ ] Move fault-tolerant batch work to spot/preemptible capacity.
- [ ] Review data transfer and egress; co-locate chatty services and use CDN caching.
- [ ] Set storage lifecycle rules (infrequent access, archive, deletion).
- [ ] Buy reserved instances or savings plans only for the steady baseline after cleanup.
- [ ] Add budget alerts and anomaly detection per account.

## Pitfalls
- Buying 3-year commitments for capacity you are about to rightsize away.
- Cutting redundancy in production to save money and creating an outage risk.
