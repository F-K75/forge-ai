---
name: streaming-event-pipelines
version: 1.0.0
domain: data_engineering
description: Building real-time event pipelines on Kafka, Kinesis, or Pub/Sub with ordering, delivery guarantees, and consumer lag under control.
keywords: [kafka, kinesis, pub/sub, stream processing, event stream, consumer group, consumer lag, exactly-once, partition key, flink, offset commit]
dependencies: [etl-pipeline-design]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Choose partition keys for the ordering you need, make consumers idempotent because delivery is at-least-once in practice, and treat consumer lag as a first-class SLO.

## Checklist
- [ ] Confirm streaming is needed; a micro-batch every few minutes is often enough.
- [ ] Define event schemas in a registry (Avro/Protobuf/JSON Schema) with compatibility rules.
- [ ] Pick partition keys that preserve required ordering and spread load evenly.
- [ ] Make consumers idempotent using event ids or upserts; assume duplicates.
- [ ] Commit offsets only after processing succeeds.
- [ ] Route poison messages to a dead-letter topic with error context.
- [ ] Size partitions and consumers for peak throughput plus replay speed.
- [ ] Monitor consumer lag, throughput, and error rate with alerts.
- [ ] Set retention long enough to replay from the last known good point.
- [ ] Use the outbox pattern when publishing events from database transactions.

## Pitfalls
- Hot partitions from a skewed key such as a single large tenant.
- Dual writes to the database and the stream that drift apart on failure.
