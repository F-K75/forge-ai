---
name: abuse-prevention-rate-limiting
version: 1.0.0
domain: security
description: Protecting products from abuse such as credential stuffing, scraping, spam signups, and fraud using rate limits and risk signals.
keywords: [rate limit, rate limiting, throttl, abuse, brute force, credential stuffing, bot traffic, captcha, fraud, spam signup, scraping]
dependencies: []
permissions: [read_repo]
departments: [security, engineering]
---
Rate-limit every expensive or sensitive endpoint by the right key, add friction only when risk signals fire, and give support a way to see and reverse decisions.

## Checklist
- [ ] List abuse-prone flows: login, signup, password reset, OTP, search, exports, expensive AI calls.
- [ ] Apply rate limits per IP, account, and API key with sliding windows or token buckets in a shared store.
- [ ] Return 429 with Retry-After and consistent error bodies.
- [ ] Add progressive friction (CAPTCHA, email verification, step-up MFA) on risky signals.
- [ ] Detect credential stuffing: many usernames per IP, high failure ratios, breached-password checks.
- [ ] Use generic auth error messages to prevent account enumeration.
- [ ] Cap per-account spend and usage for costly operations.
- [ ] Log abuse decisions with reasons and expose them in an admin view.
- [ ] Alert on spikes in signups, failures, or usage from new sources.
- [ ] Provide an appeal or support override path for false positives.

## Pitfalls
- Rate limiting only by IP, which fails against botnets and punishes shared NATs.
- In-memory per-instance limits that multiply with every replica.
