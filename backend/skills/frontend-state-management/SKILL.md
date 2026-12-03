---
name: frontend-state-management
version: 1.0.0
domain: software_engineering
description: Structuring client-side state in React apps, separating server cache from UI state and avoiding re-render and sync bugs.
keywords: [state management, react state, zustand, redux, react query, tanstack query, useeffect, re-render, prop drilling, optimistic update, global store]
dependencies: [fullstack-architecture]
permissions: [read_repo, write_code]
departments: [engineering, design]
---
Keep server data in a query cache, UI state local, and shared client state minimal; derive instead of duplicating, and never sync state with useEffect chains.

## Checklist
- [ ] Classify each piece of state: server cache, URL state, form state, local UI state, or shared client state.
- [ ] Put server data in TanStack Query (or equivalent) with explicit keys, stale times, and invalidation.
- [ ] Store filters, tabs, and pagination in the URL so views are shareable and survive reloads.
- [ ] Keep state as local as possible; lift it only when two siblings truly need it.
- [ ] Derive computed values during render instead of storing them and syncing with useEffect.
- [ ] Use a small store (zustand/context) only for genuinely global client state such as auth or theme.
- [ ] Implement optimistic updates with rollback on error and refetch on settle.
- [ ] Check re-renders with the React profiler; memoize selectors rather than whole components.
- [ ] Handle loading, error, and empty states for every query.
- [ ] Clear user-specific caches on logout.

## Pitfalls
- Copying query results into a global store and then fighting stale duplicates.
- useEffect chains that set state from other state and loop.
