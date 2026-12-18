# Forge AI / Studio — Verifying an AI application release

A backend test run and a frontend build can both succeed while describing different versions of an application. Forge needs a release decision that applies to one deployable build.

### Architecture and failure mode

The frontend depends on a backend backed by MongoDB. A test double can miss a required method, while a database integration test exercises persistence. Both checks matter. A frontend build also stops short of proving that the final container can start.

### Proposed release process

1. Select one candidate commit. Install dependencies from lockfiles in a clean environment.
2. Run backend linting, type checks and unit tests. Exercise the database integration against a real disposable MongoDB instance. Restore a synthetic backup and compare the recovered records.
3. Run the frontend tests, type checks and production build. Review dependency and secret scan findings without publishing raw logs.
4. Build the final images and record their digests alongside the commit. Start those images in staging, exercise a representative request and rehearse rollback.
5. Record each required check against the same commit and image digests. Rerun affected checks whenever the candidate changes.

### Release decision

Separate local runs provide diagnostic evidence. They cannot establish readiness for a combined build. If an image pull fails, mark the build blocked and retry it on the same revision. Keep deployment on hold until the required checks and rollback exercise succeed together.
