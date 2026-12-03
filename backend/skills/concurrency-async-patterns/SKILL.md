---
name: concurrency-async-patterns
version: 1.0.0
domain: software_engineering
description: Writing correct async and concurrent code without deadlocks, data races, blocked event loops, or unbounded fan-out.
keywords: [asyncio, async, await, concurrency, concurrent, deadlock, event loop, semaphore, data race, lock contention, thread pool, gather]
dependencies: [error-handling-resilience]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Keep the event loop unblocked, bound every fan-out, make shared state explicit, and give every await a timeout and a cancellation path.

## Checklist
- [ ] Find blocking calls (sync I/O, CPU-heavy work, time.sleep) inside async functions; move them to a thread or process pool.
- [ ] Bound fan-out with a semaphore or worker pool instead of gathering thousands of tasks at once.
- [ ] Use asyncio.gather(return_exceptions=True) or TaskGroup deliberately and handle partial failure.
- [ ] Put a timeout on every network await (asyncio.wait_for / client timeouts).
- [ ] Propagate cancellation; never swallow CancelledError in a bare except.
- [ ] Identify shared mutable state; protect it with a lock or confine it to one task.
- [ ] Acquire multiple locks in a consistent global order to avoid deadlock.
- [ ] Never hold a lock across an await that does network I/O.
- [ ] Keep references to fire-and-forget tasks so they are not garbage-collected mid-run.
- [ ] Test concurrency paths with many iterations and randomized delays.

## Pitfalls
- Calling a sync database driver from async handlers and stalling every request.
- Unbounded gather that exhausts connection pools or provider rate limits.
