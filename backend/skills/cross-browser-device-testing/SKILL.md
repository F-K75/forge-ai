---
name: cross-browser-device-testing
version: 1.0.0
domain: quality_engineering
description: Testing web apps across browsers, devices, and operating systems with a risk-based matrix and real-device checks.
keywords: [cross-browser, browser matrix, device matrix, safari, firefox, webkit, browserstack, real device, ios safari, android chrome, emulator]
dependencies: [e2e-browser-testing]
permissions: [read_repo, run_tests]
departments: [quality, engineering]
---
Pick the browser and device matrix from real usage analytics, automate the top journeys across engines, and spot-check on real devices for what emulators miss.

## Checklist
- [ ] Pull browser, OS, and device share from analytics; cover 95% of users plus required enterprise browsers.
- [ ] Run e2e tests on Chromium, WebKit, and Firefox engines in CI.
- [ ] Test mobile viewports and touch interactions, not just narrow desktop windows.
- [ ] Use a device cloud or real devices for iOS Safari and low-end Android before releases.
- [ ] Check known trouble spots: date inputs, file uploads, autofill, 100vh, sticky elements, fonts.
- [ ] Verify behavior with slow networks and CPU throttling.
- [ ] Confirm polyfills/build targets match the supported browser list (browserslist).
- [ ] Capture screenshots per browser for visual diffs on key pages.
- [ ] Log browser-specific bugs with exact version and device.
- [ ] Revisit the matrix quarterly as usage shifts.

## Pitfalls
- Testing only Chrome desktop while a large share of users are on iOS Safari.
- Trusting device emulation for touch, keyboard, and performance behavior.
