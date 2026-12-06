# BRIEF: Forge AI public landing

**Self-authored under explicit creative delegation.** The owner said "use your
judgment" for the creative direction. Nobody was interviewed. Every answer below
is an **authored decision** unless it is marked **evidence**, which means it was
read from the repository (code, docs, existing landing copy) rather than chosen.
No user quotation appears in this file because none was given.

## Subject (evidence)

- Forge AI, the agentic software engineering OS. Source: `frontend/src/components/landing/landingContent.ts`,
  `docs/marketing/LANDING_CLAIMS_VERIFICATION.md`, `docs/os/A2UI_DECISION.md`, `backend/skills/*/SKILL.md`.
- Prompt-first OS shell (`frontend/src/os/shell/OsHome.tsx`): a centred composer ("Ask anything, or
  describe what to build") that docks to the bottom once windows open around it.
- Generated surfaces are A2UI v1.0 messages rendered through Forge's own closed catalog of 60 components
  (53 core, 7 composite) (`docs/os/A2UI_DECISION.md`, `shared/os-schemas/forge-ember.catalog.json`).
- Governed multi-agent org: Product Lead, Architect, Designer, engineers, DevOps, Security, QA, Release.
  The delivery approval gate is **optional** (opt-in); gate decisions are written to the audit log.
  Agents never push to a repository on their own. Each task works in an isolated workspace.
- 104 skills across 9 domains. Per-domain counts from SKILL.md frontmatter: software engineering 12,
  AI engineering 12, agent engineering 12, DevOps 12, quality engineering 12, security 11,
  product and business 11, data engineering 11, design tools 11.
- Protocol gateway with adapters for MCP, MCP Apps, A2A, AG-UI, A2UI, AI SDK UI (MCP Apps and A2UI are
  partial implementations; 13 protocols are in scope).
- Model gateway: 8 cloud providers (Anthropic, OpenAI, Azure OpenAI, Gemini, Groq, Mistral, OpenRouter,
  Together) plus self-hosted Ollama, vLLM, LiteLLM. Budgets, rate limits, circuit breakers.
- Plans: Free (10 credits at signup, first build free, 1 project), Standard $20/mo or $200/yr
  (100 credits/mo), Pro $50/mo or $500/yr (750 credits/mo, BYOK). No credit card to start.
- Conversion: **Start building** goes to `/signup`; **Sign in** goes to `/login`.
- Hard content rule (evidence, from the claims doc): no invented statistics, customers or testimonials.
  The only numbers on the page are the ones above.

## The eight topics

1. **Vibe in three to five words** (authored): *a workshop that listens.* Precise, quiet, operable,
   warm-lit. References: the cockpit of a glider at rest (every instrument real, nothing decorative);
   Dieter Rams' ET66 calculator (each control is a fact); the film *Her*'s interfaces, where the
   computer arranges itself around what was said rather than what was clicked.
2. **The scroll journey, in order** (authored): you arrive at the product's own composer with a sentence
   already in it and fragments of the workspace floating around it. You say what you want. The workspace
   assembles itself around your sentence. You watch the org run that work and stop at a gate for you.
   You see the breadth (skills) and the plumbing (protocols, models). You see what it costs. You end at
   the same composer, your sentence still in it, with one button: Start building.
3. **Energy curve** (authored): calm open, a held hush, the loudest moment (assembly), then steady and
   working, broad, cool and factual, quiet and low at the end. Loud only once.
4. **Feeling stage by stage, and the one moment** (authored): see the feeling curve below. The one
   moment: the scattered windows fall back into the dark, the composer is alone with your sentence, and
   then every window comes back and locks into place around what you typed.
5. **One thing no other site does** (authored): the page is operated with the product's real parts.
   The windows are rendered by Forge's own A2UI catalog from sample messages, the approval gate is the
   real `ApprovalCard` component, and the sentence you choose at the top is the one the workspace is
   built around and the one waiting in the composer at the end.
6. **How far from premium-minimal** (authored): toward **dense** and **brutalist-honest**
   (information-forward, tool chrome, small type, mono only for data and status), not luxury-minimal.
   No display-type hero, no glow, no gradient text, no violet AI gradient.
7. **One unbroken world or distinct scenes** (authored): distinct states of one surface. Not a
   worldflight: there is no geography to travel, and the product is a surface, not a place.
8. **Assets they have** (evidence): no generation budget (no kie.ai key). A parallel capture job is
   producing real product stills, alpha UI planes and screen recordings into
   `frontend/public/brand/capture/` with a `manifest.json`. Until that merges, the planes are the real
   product components rendered live, plus code-drawn atmosphere. All capture paths go through one asset
   map module (`captureAssets.ts`) so the merge swaps pixels without touching layout.

## Step 1 answers (authored)

- **What is it, for whom:** Forge is an OS for building software with a governed team of agents, for
  engineers and technical founders who want the work done and the decisions kept.
- **What the visitor must believe by the end:** *Forge builds the interface and the team around what I
  say, and nothing ships without the gates I set.*
- **What they do next:** Start building (one label, everywhere).
- **Art direction:** none of the eight photographic worlds. The world is the product's own surface,
  lit low (Ember Night derived), because the honest image of software is the software.

## Journey

```
1  Recognition   the composer they already know from chat tools, but with windows around it
2  Turn          their sentence, alone; then the workspace assembles around it
3  Substance     the org runs the work and stops at a gate for them
4  Range         104 skills in 9 domains
5  Openness      the protocols and models it speaks
6  Terms         the plans, plainly; the questions, answered
7  Commitment    the composer again, their sentence in it, Start building
```

## Feeling curve (written before the score)

```
1  Intent       curiosity   the composer already holds a sentence; real windows hang around it at depth
   (tail)       hush        the windows sink away and the composer is alone with your words (authored silence)
2  Assemble     awe         every window returns from depth and locks into a tiled workspace around your sentence
3  Govern       control     the run walks Plan, Build, Verify, Ship and stops at a gate you can press
4  Skills       breadth     a rail of nine domains slides past, each with its real count and real skill names
5  Gateway      confidence  a request line routes through the protocols and out to the model providers
6  Plans        reassurance the price, the credits, the honest answers, in ordinary type
7  Close        readiness   the composer, alone and quiet again, your sentence waiting, one button
```

No two adjacent rows share a feeling. The hush belongs to the tail of act 1 and the head of act 2, and it
is the silence in front of the peak.

## The peak

> "I picked what I wanted to build, everything flew away, and then the whole workspace came back and
> snapped together around my sentence."

Lives in **act 2, Assemble**. It gets the largest span on the page, the only multi-pane choreography, the
real catalog components, and the authored silence before it.

## Tell-someone sentence

**It's the site where you tell it what you want to build and the page assembles its own workspace around
your sentence, then waits for you to approve the release.**

## Authored silence

- Act 1 exit and act 2 entry (act 2 progress 0 to ~0.2): only the composer and your sentence are on
  screen. That near-empty frame is intended, not dead scroll.

## Signature move (seed for uniqueness §3)

**Intent tether.** One sentence the visitor chooses (or types) in the hero composer travels the whole
page: the assembled windows are titled for it, the run in act 3 is the run for it, and the closing
composer is pre-filled with it. The assembly itself is page-local code driven off the act's `--sc-p`:
each window flies from its own depth to its docked tile while the composer docks, exactly as the real
shell docks its composer when windows open.
