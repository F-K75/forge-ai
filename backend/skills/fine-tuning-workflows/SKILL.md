---
name: fine-tuning-workflows
version: 1.0.0
domain: ai_engineering
description: Deciding when to fine-tune, preparing training data, and running SFT, LoRA, or distillation jobs with held-out evaluation.
keywords: [fine-tune, fine-tuning, finetun, lora, qlora, sft, training data, distillation, dpo, train a model, checkpoint selection]
dependencies: [llm-evaluation-harness]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Fine-tune only after prompting and retrieval plateau on a measured eval; the dataset and the held-out eval matter more than the hyperparameters.

## Checklist
- [ ] Document the baseline: best prompt + retrieval score on the eval set, cost, and latency.
- [ ] State why fine-tuning should help (format consistency, style, latency/cost via a smaller model), not facts recall.
- [ ] Collect examples from real traffic; dedupe, strip PII, and get rights to use them.
- [ ] Split train/validation/test by source or time so near-duplicates do not leak.
- [ ] Start small (hundreds to low thousands of high-quality examples) before scaling data.
- [ ] Prefer parameter-efficient methods (LoRA/QLoRA) or provider fine-tuning APIs before full training.
- [ ] Track every run: data version, base model, hyperparameters, and eval scores.
- [ ] Evaluate on the held-out set plus a regression set of general capabilities.
- [ ] Compare against the baseline on quality, cost per call, and latency before shipping.
- [ ] Plan re-training cadence and how to roll back to the base model.

## Pitfalls
- Fine-tuning to inject knowledge that changes weekly; use retrieval instead.
- Evaluating on examples that also appear in the training set.
