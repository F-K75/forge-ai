---
name: data-lake-storage-formats
version: 1.0.0
domain: data_engineering
description: Organizing data lakes and lakehouses with columnar formats, partitioning, compaction, and table formats like Iceberg or Delta.
keywords: [data lake, lakehouse, parquet, avro, iceberg, delta lake, partitioning, compaction, small files, columnar, object storage layout]
dependencies: [etl-pipeline-design]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Store analytics data in columnar files managed by a table format, partition on the filters people actually use, and compact continuously so queries stay fast and cheap.

## Checklist
- [ ] Use Parquet (or ORC) for analytics; Avro for row-oriented streaming payloads.
- [ ] Adopt a table format (Iceberg, Delta, Hudi) for schema evolution, ACID writes, and time travel.
- [ ] Partition by low-cardinality columns used in filters (usually date); avoid over-partitioning.
- [ ] Target file sizes around 128 MB-1 GB; schedule compaction of small files.
- [ ] Sort or cluster within partitions on common filter columns.
- [ ] Define zones (raw, cleaned, curated) with naming and access rules.
- [ ] Evolve schemas through the table format, not by rewriting files ad hoc.
- [ ] Set lifecycle and snapshot expiration policies to control storage cost.
- [ ] Register tables in a catalog so engines share one definition.
- [ ] Measure scanned bytes per query and tune layout from it.

## Pitfalls
- Partitioning by user id and creating millions of tiny files.
- Writing raw JSON into the lake and querying it forever at full scan cost.
