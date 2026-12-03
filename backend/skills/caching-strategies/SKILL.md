---
name: caching-strategies
version: 1.0.0
domain: software_engineering
description: Choosing what, where, and how long to cache, with correct invalidation and protection against stampedes and stale data.
keywords: [cache invalidation, redis cache, cache, ttl, stale-while-revalidate, cache stampede, memoiz, cache hit, write-through, cache key, cdn cache]
dependencies: [performance-profiling]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Cache only what profiling shows is hot and expensive, define the staleness each consumer can tolerate, and design invalidation before writing the cache.

## Checklist
- [ ] Confirm with metrics that the data is read far more than written and costly to compute.
- [ ] Decide the layer: in-process memo, Redis/shared cache, HTTP/CDN cache, or database materialization.
- [ ] Write down the acceptable staleness and set TTLs from it, not from guesses.
- [ ] Build cache keys from every input that changes the result (tenant, user, locale, version).
- [ ] Never cache per-user or permissioned data under a shared key.
- [ ] Pick an invalidation strategy: TTL only, delete-on-write, write-through, or versioned keys.
- [ ] Prevent stampedes with request coalescing, jittered TTLs, or stale-while-revalidate.
- [ ] Bound memory: max size and eviction policy for in-process caches.
- [ ] Emit hit/miss/eviction metrics and alert on hit-rate collapse.
- [ ] Make the cache optional: the system must work (slower) when it is down.

## Pitfalls
- Serving one tenant's cached response to another because the key omitted tenant id.
- Caching errors or empty results for the full TTL.
