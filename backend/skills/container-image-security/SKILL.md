---
name: container-image-security
version: 1.0.0
domain: security
description: Hardening container images and Kubernetes workloads with minimal bases, image scanning, signing, and pod security controls.
keywords: [image scanning, trivy, grype, distroless, non-root, pod security, image signing, cosign, admission controller, runtime security, falco]
dependencies: [container-k8s-delivery]
permissions: [read_repo]
departments: [security, infrastructure]
---
Ship small, non-root, signed images built from pinned bases, block vulnerable or unsigned images at admission, and constrain what running pods can do.

## Checklist
- [ ] Use minimal base images (distroless, slim) pinned by digest.
- [ ] Use multi-stage builds so compilers and build secrets never reach the final image.
- [ ] Run as a non-root user with a read-only root filesystem and dropped Linux capabilities.
- [ ] Scan images in CI (Trivy/Grype) and fail on fixable critical vulnerabilities.
- [ ] Sign images (cosign) and verify signatures at admission.
- [ ] Enforce Pod Security Standards (restricted) or equivalent admission policies.
- [ ] Disallow privileged pods, hostPath mounts, and host networking except for vetted system workloads.
- [ ] Apply NetworkPolicies so pods only talk to what they need.
- [ ] Rebuild images regularly to pick up base-image patches.
- [ ] Monitor runtime behavior (Falco or similar) for shells and unexpected processes.

## Pitfalls
- Pinning to :latest so the scanned image is not the deployed image.
- Baking secrets into image layers via build args.
