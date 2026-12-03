---
name: document-extraction-pipelines
version: 1.0.0
domain: ai_engineering
description: Extracting text, tables, and fields from PDFs, scans, and office documents with OCR and LLMs, with validation and confidence handling.
keywords: [document extraction, pdf parsing, ocr, extract fields, invoice, table extraction, docx, scanned document, layout parsing, entity extraction, form extraction]
dependencies: [prompt-engineering]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Parse layout first, extract into a strict schema second, validate every field, and send low-confidence documents to human review instead of guessing.

## Checklist
- [ ] Collect a representative sample of real documents, including bad scans and edge layouts.
- [ ] Choose the parser per type: native text for digital PDFs, OCR for scans, dedicated table extraction for grids.
- [ ] Preserve page numbers and coordinates so every extracted value can be traced to its source.
- [ ] Define the target schema with types, formats, and required fields.
- [ ] Extract with structured output and validate types, ranges, and cross-field rules (totals add up).
- [ ] Record a per-field confidence and route low-confidence documents to a review queue.
- [ ] Handle multi-page documents and page limits by chunking with overlap where fields span pages.
- [ ] Measure field-level accuracy against a labeled set before and after changes.
- [ ] Sandbox file handling: size limits, type sniffing, and no macro execution.
- [ ] Store originals with retention rules appropriate to their sensitivity.

## Pitfalls
- Letting the model fill in plausible values for fields that are not in the document.
- Measuring only overall accuracy while one critical field is often wrong.
