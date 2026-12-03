---
name: background-jobs-queues
version: 1.0.0
domain: software_engineering
description: Moving slow or unreliable work into background jobs and queues with retries, idempotency, dead-lettering, and visibility.
keywords: [background job, job queue, task queue, celery, arq, dead letter, cron job, scheduled job, message queue, rabbitmq, sqs, worker process]
dependencies: [error-handling-resilience]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Accept the request fast, enqueue durable work with an idempotency key, process it with bounded retries, and park poison messages in a dead-letter queue someone watches.

## Checklist
- [ ] Identify work that is slow, external, or bursty and does not need to finish inside the request.
- [ ] Persist the job before acknowledging the user; return a job id and status endpoint.
- [ ] Give every job an idempotency key so retries and duplicate deliveries are safe.
- [ ] Keep payloads small: pass ids, not full objects, and re-read state in the worker.
- [ ] Retry transient failures with exponential backoff and a max attempt count.
- [ ] Route exhausted jobs to a dead-letter queue with the error and payload preserved.
- [ ] Set per-job timeouts and visibility timeouts longer than the worst-case run.
- [ ] Make scheduled/cron jobs single-flight (lock or leader) so two workers do not run them twice.
- [ ] Expose queue depth, age of oldest job, failure rate, and alert on growth.
- [ ] Handle graceful shutdown: finish or requeue in-flight jobs on deploy.

## Pitfalls
- Fire-and-forget threads inside the web process that vanish on restart.
- A dead-letter queue that grows silently for months.
