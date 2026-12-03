---
name: autoscaling-capacity-planning
version: 1.0.0
domain: devops
description: Configuring autoscaling and planning capacity so services absorb load spikes without overprovisioning.
keywords: [autoscal, hpa, horizontal pod autoscaler, keda, capacity planning, scale out, scale-to-zero, scaling policy, headroom, cold start, queue depth scaling]
dependencies: [container-k8s-delivery]
permissions: [read_repo, write_infra]
departments: [infrastructure]
---
Scale on the signal that actually saturates (CPU, concurrency, or queue depth), keep headroom for spikes and cold starts, and verify scaling under load before you need it.

## Checklist
- [ ] Identify the bottleneck resource per service from load tests and production metrics.
- [ ] Set accurate resource requests and limits; autoscalers depend on them.
- [ ] Choose the scaling metric: CPU for compute-bound, in-flight requests for I/O-bound, queue depth/lag for workers (KEDA).
- [ ] Configure min replicas for availability and max replicas to protect downstream dependencies.
- [ ] Tune scale-up to be fast and scale-down to be slow with stabilization windows.
- [ ] Account for cold starts: image size, warm-up, readiness probes, pre-scaling before known events.
- [ ] Check database connection limits and downstream rate limits at max replicas.
- [ ] Keep cluster or node-pool autoscaling in sync with pod autoscaling.
- [ ] Forecast capacity from growth trends and plan quota increases ahead of time.
- [ ] Load-test scaling behavior and record time-to-scale.

## Pitfalls
- Scaling web pods to 50 replicas and exhausting the database connection pool.
- Scaling on CPU for an I/O-bound service that never gets CPU-hot.
