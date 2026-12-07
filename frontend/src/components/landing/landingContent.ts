/**
 * Copy and product facts for the public landing page.
 *
 * Every number here is a product fact taken from the codebase, not a
 * marketing metric. Keep them in sync when the product changes:
 * - 104 skills / 9 domains: backend/skills/<skill>/SKILL.md and SkillDomain in
 *   backend/core/skill_engine.py
 * - 8 cloud providers: _register_default_providers in backend/core/llm/router.py
 *   (Anthropic, OpenAI, Azure OpenAI, Gemini, Groq, Mistral, OpenRouter,
 *   Together). Ollama, vLLM and LiteLLM are self-hosted, not counted here.
 * - 6 protocols with adapters, 13 in scope: backend/api/protocols.py (MCP,
 *   MCP Apps, A2A, AG-UI, A2UI, AI SDK UI stream) and the audit's protocol table
 * - Plans: FALLBACK_PLANS in src/pages/BillingPage.tsx, which mirrors
 *   PLAN_DETAILS in backend/api/billing.py
 *
 * Every claim is checked in docs/marketing/LANDING_CLAIMS_VERIFICATION.md.
 */

export const PROTOCOLS_LIVE = ["MCP", "MCP Apps", "A2A", "AG-UI", "A2UI", "AI SDK UI"] as const;

/** _register_default_providers in backend/core/llm/router.py. */
export const CLOUD_PROVIDERS = [
  "Anthropic",
  "OpenAI",
  "Azure OpenAI",
  "Gemini",
  "Groq",
  "Mistral",
  "OpenRouter",
  "Together",
] as const;
export const SELF_HOSTED = ["Ollama", "vLLM", "LiteLLM"] as const;

/**
 * Skill domains with their real counts, from the `domain:` frontmatter of
 * backend/skills/<skill>/SKILL.md (104 in total). The example names are real
 * skill directories in each domain.
 */
export const SKILL_DOMAINS: { name: string; count: number; examples: string[] }[] = [
  { name: "Software engineering", count: 12, examples: ["api-hardening", "api-versioning-compatibility", "background-jobs-queues"] },
  { name: "AI engineering", count: 12, examples: ["document-extraction-pipelines", "fine-tuning-workflows", "content-moderation-safety"] },
  { name: "Agent engineering", count: 12, examples: ["agent-approval-gates", "agent-evaluation-benchmarks", "agent-failure-recovery"] },
  { name: "DevOps", count: 12, examples: ["ci-pipeline-engineering", "autoscaling-capacity-planning", "backup-disaster-recovery"] },
  { name: "Quality engineering", count: 12, examples: ["automated-qa-verification", "accessibility-testing", "bug-reproduction-reporting"] },
  { name: "Security", count: 11, examples: ["authn-authz-design", "cloud-iam-hardening", "abuse-prevention-rate-limiting"] },
  { name: "Product and business", count: 11, examples: ["customer-discovery-interviews", "competitive-analysis", "customer-feedback-synthesis"] },
  { name: "Data engineering", count: 11, examples: ["data-quality-contracts", "data-governance-lineage", "data-lake-storage-formats"] },
  { name: "Design tools", count: 11, examples: ["design-to-code-handoff", "accessible-design-systems", "dashboard-data-visualization"] },
];

/** Sample intents for the landing composer. Examples, not customer quotes. */
export const INTENTS = [
  "A client portal where customers track their orders",
  "An internal tool to triage support tickets",
  "A booking app for a two-chair barbershop",
] as const;

/** docs/os/A2UI_DECISION.md and shared/os-schemas/forge-ember.catalog.json. */
export const A2UI_CATALOG = { version: "A2UI v1.0", components: 60, core: 53, composite: 7 } as const;

export const STATS = [
  { value: "104", label: "Skills in the engine", note: "SKILL.md, routed by task" },
  { value: "9", label: "Skill domains", note: "Engineering to design tools" },
  { value: "8", label: "Cloud model providers", note: "Plus Ollama, vLLM and LiteLLM" },
  { value: "6/13", label: "Protocols with adapters / in scope", note: "MCP, A2A, AG-UI and more" },
] as const;

export type StepId = "plan" | "build" | "verify" | "ship";

export const STEPS: {
  id: StepId;
  n: string;
  label: string;
  title: string;
  body: string;
}[] = [
  {
    id: "plan",
    n: "01",
    label: "Plan",
    title: "Turn an idea into an approved plan.",
    body: "The Product Lead and Architect turn a one-line brief into goals, an architecture and a task graph. You can review and approve the plan before any code is written.",
  },
  {
    id: "build",
    n: "02",
    label: "Build",
    title: "Specialists build in parallel.",
    body: "Frontend, backend and AI engineers each work in their own isolated workspace, pulling the skills they need from the engine. Progress streams back live.",
  },
  {
    id: "verify",
    n: "03",
    label: "Verify",
    title: "Every change gets checked.",
    body: "QA and Security agents review each change, and sandboxed checks (syntax, tests and a security scan) run against the files it touches. Failures loop back to the owning agent for a repair round.",
  },
  {
    id: "ship",
    n: "04",
    label: "Ship",
    title: "Ship behind an optional approval gate.",
    body: "Release and DevOps agents package the change. Turn on the delivery gate and they wait for your sign-off; your decision is written to the audit log and the run is recorded in the project's decision log.",
  },
];

export interface Plan {
  tier: string;
  name: string;
  monthly: number;
  yearly: number;
  credits: string;
  blurb: string;
  features: string[];
  featured?: boolean;
}

export const PLANS: Plan[] = [
  {
    tier: "free",
    name: "Free",
    monthly: 0,
    yearly: 0,
    credits: "10 credits at signup",
    blurb: "For trying Forge on a single project.",
    features: ["10 credits at signup", "First build free", "1 project", "Community support"],
  },
  {
    tier: "standard",
    name: "Standard",
    monthly: 20,
    yearly: 200,
    credits: "100 credits / month",
    blurb: "For builders shipping side projects and prototypes.",
    features: ["100 credits per month", "Unlimited projects", "All agents", "Email support"],
  },
  {
    tier: "pro",
    name: "Pro",
    monthly: 50,
    yearly: 500,
    credits: "750 credits / month",
    blurb: "For teams that run Forge every day, with their own model keys.",
    features: [
      "750 credits per month",
      "Unlimited projects",
      "All agents",
      "Bring your own LLM key (BYOK)",
      "Priority support",
    ],
    featured: true,
  },
];

export const FAQS: { q: string; a: string }[] = [
  {
    q: "What exactly do the agents do?",
    a: "Forge runs specialist agents (Product Lead, Architect, Designer, engineers, DevOps, Security, QA and Release) on an orchestration kernel. They plan the work as a task graph, build in parallel, verify each change and prepare releases. You see every step live in the Command Center.",
  },
  {
    q: "Can agents ship to production without me?",
    a: "No. Agents never push to your repository on their own: code reaches GitHub only when you push it. You can also turn on an approval gate that pauses a run before its delivery and release step, and each approval or rejection is written to the audit log. Each agent task works in its own isolated workspace.",
  },
  {
    q: "Which models does Forge use?",
    a: "The model gateway routes across eight cloud providers (Anthropic, OpenAI, Azure OpenAI, Gemini, Groq, Mistral, OpenRouter and Together) with budgets, rate limits and circuit breakers. Self-hosted models run through Ollama, vLLM or a LiteLLM proxy. On Pro and Enterprise plans you can bring your own Anthropic or OpenAI-compatible API key.",
  },
  {
    q: "What happens to my code and data?",
    a: "Your repositories stay yours. Agents work in isolated workspaces. Your GitHub token, your own LLM API key, your 2FA secret and webhook signing secrets are encrypted at rest; Forge API keys are stored only as hashes. Export everything in your account, or delete your account and all of its projects, builds, agent runs and history, at any time. Memory, such as decisions and lessons from earlier runs, is scoped to each project.",
  },
  {
    q: "Can I self-host Forge?",
    a: "Yes. Forge ships with Docker Compose and Kubernetes manifests for running the full stack (API, workers, MongoDB, Redis) on your own infrastructure, alongside your own model endpoints.",
  },
  {
    q: "How do credits work?",
    a: "Agent runs consume credits. Free accounts get 10 credits at signup and their first build free; paid plans include a monthly allowance, and unused plan credits expire when the plan renews. You can buy credit packs at any time, and they never expire. Yearly billing costs ten months' worth of the monthly price and grants all twelve months of credits up front. Enterprise plans get custom credit volume.",
  },
];
