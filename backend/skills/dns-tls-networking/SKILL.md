---
name: dns-tls-networking
version: 1.0.0
domain: devops
description: Managing DNS, TLS certificates, load balancers, ingress, and reverse proxies so traffic routes correctly and securely.
keywords: [dns, tls certificate, ssl certificate, cert-manager, letsencrypt, certificate expir, load balancer, ingress, reverse proxy, nginx, cname, http to https]
dependencies: [infrastructure-as-code]
permissions: [read_repo, write_infra]
departments: [infrastructure]
---
Manage DNS records, certificates, and routing as code, automate certificate renewal, and change DNS with low TTLs and a rollback plan.

## Checklist
- [ ] Keep DNS zones and records in IaC with review, not edited in a console.
- [ ] Lower TTLs ahead of planned record changes and restore them afterward.
- [ ] Automate certificate issuance and renewal (ACME/cert-manager) and alert 21+ days before expiry.
- [ ] Enforce HTTPS with redirects and HSTS once all subdomains support TLS.
- [ ] Use modern TLS settings (TLS 1.2+); disable legacy protocols and weak ciphers.
- [ ] Configure load balancer health checks against a real readiness endpoint.
- [ ] Set proxy timeouts, body size limits, and forwarded headers (X-Forwarded-For/Proto) consistently.
- [ ] Preserve client IPs correctly and trust forwarded headers only from known proxies.
- [ ] Document the request path: DNS -> CDN -> load balancer -> ingress -> service.
- [ ] Test changes with dig/curl from outside the network before announcing them.

## Pitfalls
- A certificate expiring because renewal silently failed months ago.
- Dangling CNAMEs to deleted resources enabling subdomain takeover.
