# PKOS v0.2 — Private retrieval across AI assistants

How can multiple assistants search the same personal archive without copying restricted records into their prompts?

### Proposed architecture

A local SQLite database holds records and their access classifications. FTS5 provides full-text search. Each assistant connects over standard input and output using MCP. A browser interface provides a second access path. Both paths need the same policy enforcement.

```text
Assistant → MCP tool ─┐
                      ├→ Access policy → Authorized search or lookup → Response
Browser   → Web API ──┘
```

### Design decision

A shared database keeps indexing and classification consistent across assistants. It also makes each interface a potential disclosure path. Apply the policy before generating snippets, counts or related records. Treat missing classifications as restricted. Keep direct database access outside the assistant's permissions.

### How to test the boundary

Create a synthetic public note and a restricted note with a unique marker. Give both notes a shared search term.

| Check | Expected result |
| --- | --- |
| Search the shared term | Only the public note contributes to matches and counts |
| Request the restricted ID | Same visible response as an unknown ID |
| Follow a link from the public note | No restricted title, snippet or identifier |
| Repeat after reclassification and restart | Cached results respect the new policy |

Run the same fixture through each assistant and the web interface. Record the tested revision and pass or fail for each path. Cross-host isolation remains unverified.
