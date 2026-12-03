---
name: code-execution-sandboxing
version: 1.0.0
domain: agent_engineering
description: Running agent-generated or untrusted code in isolated sandboxes with strict resource, network, and filesystem limits.
keywords: [sandbox, sandboxing, code execution, untrusted code, run generated code, gvisor, firecracker, seccomp, container isolation, code interpreter, egress block]
dependencies: [agent-tool-design]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Assume generated code is hostile: run it in a disposable, unprivileged sandbox with no secrets, no default network, and hard limits on time, memory, and disk.

## Checklist
- [ ] Pick an isolation boundary that matches the threat: gVisor, Firecracker microVMs, or hardened containers, not plain subprocesses.
- [ ] Run as a non-root user with a read-only base filesystem and a small writable scratch dir.
- [ ] Mount no host secrets, credentials, or cloud metadata access into the sandbox.
- [ ] Deny network egress by default; allowlist specific hosts if the task needs them.
- [ ] Set CPU, memory, process-count, disk, and wall-clock limits; kill on breach.
- [ ] Apply seccomp/AppArmor profiles to block dangerous syscalls.
- [ ] Create a fresh sandbox per task or session and destroy it afterward.
- [ ] Return stdout/stderr truncated and treat it as untrusted input to the model.
- [ ] Log executed code, resource usage, and exit status for audit.
- [ ] Pen-test the sandbox with escape attempts (fork bombs, metadata endpoint, symlink tricks).

## Pitfalls
- Reusing one long-lived sandbox across users, leaking files between sessions.
- Leaving the cloud metadata endpoint reachable from inside the sandbox.
