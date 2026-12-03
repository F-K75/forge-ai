---
name: multimodal-vision-audio
version: 1.0.0
domain: ai_engineering
description: Building features on vision, speech-to-text, and text-to-speech models, handling media preprocessing, cost, and accuracy limits.
keywords: [multimodal, vision model, image input, image understanding, speech-to-text, transcription, whisper, text-to-speech, tts, audio, voice]
dependencies: [prompt-engineering]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Preprocess media to the size and format the model handles best, tell the model exactly what to look for, and verify outputs on real media before trusting them.

## Checklist
- [ ] Define the task precisely: describe, extract, compare, transcribe, or synthesize.
- [ ] Resize and compress images to the model's recommended resolution; crop to the region of interest.
- [ ] Convert audio to the expected sample rate and format; chunk long audio with overlap.
- [ ] Send text instructions alongside media that name the fields or details to report.
- [ ] Estimate cost per image, minute of audio, or character of speech before launch.
- [ ] Build a test set of real media including low light, noise, accents, and rotated scans.
- [ ] Measure accuracy (word error rate for transcription, field accuracy for vision).
- [ ] Handle unsupported or oversized media with clear user errors.
- [ ] Strip EXIF/location metadata and respect consent for voice and face data.
- [ ] Stream TTS output and cache repeated phrases.

## Pitfalls
- Sending full-resolution photos and paying for detail the task does not need.
- Trusting vision models for exact counts or small text without verification.
