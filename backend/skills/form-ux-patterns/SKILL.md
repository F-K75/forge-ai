---
name: form-ux-patterns
version: 1.0.0
domain: design_tools
description: Designing forms that are fast to complete and hard to get wrong, with clear labels, inline validation, and recoverable errors.
keywords: [form design, form ux, form field, form validation, inline validation, multi-step form, field error, autofill, input mask, checkout form, sign-up form]
dependencies: [ux-copy-states]
permissions: [read_repo]
departments: [design, engineering]
---
Ask only for what is needed, label every field visibly, validate at the right moment, and never lose what the user typed.

## Checklist
- [ ] Remove or defer every field that is not required for this step.
- [ ] Use visible labels above fields; placeholders are examples, not labels.
- [ ] Pick the right input type and autocomplete attribute so mobile keyboards and autofill work.
- [ ] Validate on blur or submit, not on every keystroke; clear errors as soon as they are fixed.
- [ ] Show errors next to the field with what to do, and summarize them at the top on submit.
- [ ] Move focus to the first invalid field after a failed submit.
- [ ] Mark optional fields instead of marking every required one.
- [ ] Split long forms into steps with progress and the ability to go back without data loss.
- [ ] Preserve input on server errors and network failures.
- [ ] Disable double submission and show progress on submit.

## Pitfalls
- Clearing the whole form after a single server-side validation error.
- Strict input masks that reject valid international phone numbers and names.
