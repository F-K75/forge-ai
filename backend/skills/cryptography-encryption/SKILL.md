---
name: cryptography-encryption
version: 1.0.0
domain: security
description: Applying encryption, hashing, signatures, and key handling correctly using vetted libraries and modern algorithms.
keywords: [encryption, encrypt, decrypt, encryption at rest, password hashing, bcrypt, argon2, aes-gcm, hmac, signature verification, webhook signature, envelope encryption]
dependencies: [secrets-management]
permissions: [read_repo]
departments: [security, engineering]
---
Never invent crypto: use high-level vetted libraries, modern algorithms, constant-time comparisons, and managed keys, and know exactly what each primitive protects against.

## Checklist
- [ ] State the goal per use: confidentiality, integrity, authenticity, or password storage.
- [ ] Hash passwords with argon2id or bcrypt with tuned cost; never fast hashes like SHA-256.
- [ ] Use authenticated encryption (AES-GCM, ChaCha20-Poly1305) via libsodium or a high-level library.
- [ ] Never reuse nonces; let the library generate them.
- [ ] Use envelope encryption with KMS-managed keys for data at rest.
- [ ] Verify webhook and token signatures with HMAC/asymmetric keys and constant-time comparison.
- [ ] Generate tokens and secrets with a CSPRNG (secrets module), not random.
- [ ] Plan key rotation and versioning so old ciphertext stays decryptable.
- [ ] Reject weak or legacy algorithms (MD5, SHA-1, ECB, RSA < 2048).
- [ ] Test decryption failures and tampered inputs are rejected.

## Pitfalls
- Encrypting with a hard-coded key in the source code.
- Comparing signatures with == and leaking timing information.
