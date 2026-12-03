---
name: vector-index-operations
version: 1.0.0
domain: ai_engineering
description: Choosing, sizing, and operating vector databases and ANN indexes, including re-embedding, filtering, and recall tuning.
keywords: [vector database, vector index, pgvector, faiss, hnsw, ann index, qdrant, pinecone, weaviate, re-embed, similarity search, metadata filter]
dependencies: [rag-context-engineering]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Pick the simplest vector store that meets scale and filter needs, measure recall against exact search, and version embeddings so re-indexing is a routine migration.

## Checklist
- [ ] Estimate vector count, dimension, QPS, and update rate before choosing a store.
- [ ] Prefer pgvector or the existing database under ~10M vectors unless filters or latency demand more.
- [ ] Store the embedding model name and version with every vector.
- [ ] Normalize vectors and use the distance metric the embedding model was trained for.
- [ ] Tune ANN parameters (HNSW M, ef_search; IVF lists, probes) against recall@k measured on exact search.
- [ ] Apply tenant and permission filters inside the query, not after retrieval.
- [ ] Plan re-embedding: dual-write to a new index, backfill, compare recall, then switch reads.
- [ ] Handle deletes and updates; verify tombstoned documents stop appearing.
- [ ] Monitor index size, query latency, and empty-result rate.
- [ ] Back up the index or keep the ability to rebuild it from source documents.

## Pitfalls
- Mixing vectors from two embedding models in one index.
- Post-filtering top-k results so filtered queries return nothing.
