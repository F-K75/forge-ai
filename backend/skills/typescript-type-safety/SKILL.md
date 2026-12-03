---
name: typescript-type-safety
version: 1.0.0
domain: software_engineering
description: Tightening static typing in TypeScript and Python codebases to catch bugs at compile time without fighting the type checker.
keywords: [type safety, typescript strict, strict mode, type error, tsc, mypy, pyright, type hint, discriminated union, any type, zod, generics]
dependencies: []
permissions: [read_repo, write_code]
departments: [engineering]
---
Make illegal states unrepresentable: enable strict checking incrementally, validate data at the boundary, and remove `any` from the paths that matter.

## Checklist
- [ ] Turn on strict mode (tsconfig strict, mypy --strict or pyright strict) per directory, starting with new code.
- [ ] Run the checker in CI and block merges on new errors; track a burn-down of legacy errors.
- [ ] Parse untrusted data (HTTP, storage, LLM output) at the boundary with zod or pydantic, then trust the types inside.
- [ ] Model variants as discriminated unions instead of optional-field bags.
- [ ] Use exhaustive switch checks (never / assert_never) so new variants fail compilation.
- [ ] Replace `any` with `unknown` plus narrowing; ban explicit any via lint.
- [ ] Type function signatures at module boundaries; let inference handle locals.
- [ ] Prefer readonly types and immutable updates for shared state.
- [ ] Generate types from the API schema (OpenAPI) instead of hand-copying them.
- [ ] Avoid non-null assertions and casts; each one needs a comment explaining why it is safe.

## Pitfalls
- Casting API responses to a type without runtime validation.
- Mass-adding ignores to make strict mode pass, hiding the real errors.
