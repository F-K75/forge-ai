/**
 * One valid sample per core catalog component (plus the children they
 * reference). Used by the registry tests and handy for a dev gallery.
 * Every sample is checked against the catalog in registry.test.tsx.
 */
import type { A2UIComponent, JsonObject } from "../../contracts"

export interface ComponentSample {
  components: A2UIComponent[]
  dataModel?: JsonObject
}

const t = (id: string, text: string): A2UIComponent => ({ id, component: "Text", text })
const action = (name: string, context?: JsonObject) => ({ event: context ? { name, context } : { name } })

export const CORE_SAMPLES: Record<string, ComponentSample> = {
  Column: { components: [{ id: "root", component: "Column", children: ["a", "b"], gap: "sm" }, t("a", "One"), t("b", "Two")] },
  Row: {
    components: [{ id: "root", component: "Row", children: ["a", "b"], align: "center", wrap: true }, t("a", "Left"), t("b", "Right")],
  },
  Card: { components: [{ id: "root", component: "Card", title: "Summary", children: ["a"] }, t("a", "Inside the card")] },
  Tabs: {
    components: [
      { id: "root", component: "Tabs", tabs: [{ title: "First", child: "a" }, { title: "Second", child: "b" }] },
      t("a", "First panel"),
      t("b", "Second panel"),
    ],
  },
  Divider: { components: [{ id: "root", component: "Divider" }] },
  Text: { components: [{ id: "root", component: "Text", text: { "@path": "/msg" }, variant: "muted" }], dataModel: { msg: "Bound text" } },
  Heading: { components: [{ id: "root", component: "Heading", text: "Sales by region", level: 2 }] },
  Callout: { components: [{ id: "root", component: "Callout", tone: "warning", title: "Heads up", text: "Budget is at 80%" }] },
  Badge: { components: [{ id: "root", component: "Badge", text: "Live", tone: "accent" }] },
  KeyValueList: {
    components: [{ id: "root", component: "KeyValueList", items: [{ key: "Owner", value: "Ada" }, { key: "Plan", value: { "@path": "/plan" } }] }],
    dataModel: { plan: "Pro" },
  },
  MetricRow: {
    components: [
      { id: "root", component: "MetricRow", items: [{ label: "Revenue", value: "$2.1k", delta: "+12%" }, { label: "Churn", value: "3%", delta: "-1%" }] },
    ],
  },
  ProgressBar: { components: [{ id: "root", component: "ProgressBar", label: "Build", value: { "@path": "/done" }, max: 10, tone: "success" }], dataModel: { done: 4 } },
  LinkList: {
    components: [{ id: "root", component: "LinkList", links: [{ label: "Docs", url: "https://example.com/docs" }] }],
  },
  CodeView: { components: [{ id: "root", component: "CodeView", code: "+added\n-removed\n same", language: "diff", filePath: "src/app.ts", diff: true }] },
  DataTable: {
    components: [
      {
        id: "root",
        component: "DataTable",
        columns: [
          { key: "region", label: "Region" },
          { key: "revenue", label: "Revenue", type: "currency" },
          { key: "state", label: "State", type: "status" },
        ],
        rows: { "@path": "/rows" },
        sortable: true,
        pageSize: 5,
        rowAction: action("open_region"),
      },
    ],
    dataModel: {
      rows: [
        { region: "EMEA", revenue: 1200, state: "completed" },
        { region: "APAC", revenue: 900, state: "running" },
        { region: "AMER", revenue: 1500, state: "failed" },
      ],
    },
  },
  Chart: {
    components: [
      { id: "root", component: "Chart", kind: "bar", title: "Revenue", data: { "@path": "/rows" }, x: "region", series: [{ key: "revenue", label: "Revenue" }] },
    ],
    dataModel: { rows: [{ region: "EMEA", revenue: 1200 }, { region: "APAC", revenue: 900 }] },
  },
  FilterBar: {
    components: [
      {
        id: "root",
        component: "FilterBar",
        filters: [
          { id: "region", label: "Region", kind: "select", value: { "@path": "/f/region" }, options: [{ value: "emea", label: "EMEA" }] },
          { id: "q", label: "Search", kind: "search", value: { "@path": "/f/q" } },
          { id: "rev", label: "Revenue", kind: "range", value: { "@path": "/f/rev" } },
          { id: "active", label: "Active only", kind: "toggle", value: { "@path": "/f/active" } },
        ],
      },
    ],
    dataModel: { f: {} },
  },
  ComparisonTable: {
    components: [
      {
        id: "root",
        component: "ComparisonTable",
        subjects: [{ id: "a", label: "Model A" }, { id: "b", label: "Model B" }],
        rows: [
          { label: "Price per 1M tokens", values: [3, 15], better: "lower" },
          { label: "Vision", values: [true, false] },
        ],
      },
    ],
  },
  Checklist: { components: [{ id: "root", component: "Checklist", items: [{ label: "Plan", checked: true }, { label: "Ship" }] }] },
  StatusList: {
    components: [{ id: "root", component: "StatusList", items: [{ id: "t1", title: "Build API", status: "running", owner: "Developer" }] }],
  },
  Timeline: {
    components: [{ id: "root", component: "Timeline", events: [{ label: "Wave 1 started", timestamp: "10:00", actor: "Kernel", status: "running" }] }],
  },
  AgentRoster: {
    components: [{ id: "root", component: "AgentRoster", agents: [{ role: "architect", status: "active", department: "engineering", taskCount: 3, model: "claude-sonnet" }] }],
  },
  ApprovalCard: {
    components: [
      { id: "root", component: "ApprovalCard", gateId: "g1", gateName: "Deploy to production", reason: "Touches billing", riskLevel: "high", approve: action("approve_gate"), reject: action("reject_gate") },
    ],
  },
  ConflictList: { components: [{ id: "root", component: "ConflictList", items: [{ filePath: "src/a.ts", waveIndex: 1, roles: ["developer", "designer"], status: "open" }] }] },
  EvalTable: { components: [{ id: "root", component: "EvalTable", rows: [{ role: "developer", artifactType: "code", score: 0.92, passed: true }] }] },
  CostBreakdown: {
    components: [{ id: "root", component: "CostBreakdown", currency: "USD", total: 4.2, budget: 5, items: [{ label: "LLM", amount: 4 }, { label: "Compute", amount: 0.2 }] }],
  },
  Button: { components: [{ id: "root", component: "Button", label: "Run again", action: action("rerun", { runId: "r1" }), variant: "tonal" }] },
  TextField: {
    components: [{ id: "root", component: "TextField", label: "Agent name", value: { "@path": "/form/name" }, placeholder: "e.g. Scout" }],
    dataModel: { form: { name: "" } },
  },
  Select: {
    components: [
      { id: "root", component: "Select", label: "Model tier", value: { "@path": "/form/tier" }, options: [{ value: "fast", label: "Fast" }, { value: "best", label: "Best" }] },
    ],
    dataModel: { form: { tier: "fast" } },
  },
  Toggle: { components: [{ id: "root", component: "Toggle", label: "Notify me", value: { "@path": "/form/notify" } }], dataModel: { form: { notify: false } } },
  Form: {
    components: [
      { id: "root", component: "Form", children: ["name"], submit: action("create_agent", { name: { "@path": "/form/name" } }), submitLabel: "Create" },
      { id: "name", component: "TextField", label: "Name", value: { "@path": "/form/name" } },
    ],
    dataModel: { form: { name: "Scout" } },
  },
  Accordion: {
    components: [
      { id: "root", component: "Accordion", sections: [{ title: "Overview", child: "a", open: true }, { title: "Details", child: "b" }] },
      t("a", "Overview panel"),
      t("b", "Details panel"),
    ],
  },
  Stepper: {
    components: [
      {
        id: "root",
        component: "Stepper",
        steps: [
          { label: "Plan", status: "complete" },
          { label: "Build", status: "current", description: "Compiling the bundle" },
          { label: "Deploy" },
        ],
      },
    ],
  },
  KeyValueGrid: {
    components: [{ id: "root", component: "KeyValueGrid", columns: 2, items: { "@path": "/facts" } }],
    dataModel: { facts: [{ key: "Region", value: "eu-west-1" }, { key: "Owner", value: "Ada", hint: "since 2024" }] },
  },
  StatCard: {
    components: [
      {
        id: "root",
        component: "StatCard",
        label: "Weekly active users",
        value: "12,480",
        delta: "+8.2%",
        trend: "up",
        sentiment: "positive",
        sparkline: [3, 5, 4, 7, 9, 8, 12],
        caption: "vs last week",
      },
    ],
  },
  ProgressRing: { components: [{ id: "root", component: "ProgressRing", label: "Tests passing", value: 42, max: 50, tone: "success" }] },
  Gauge: {
    components: [{ id: "root", component: "Gauge", label: "CPU", value: { "@path": "/cpu" }, min: 0, max: 100, unit: "%", warning: 70, critical: 90 }],
    dataModel: { cpu: 76 },
  },
  Heatmap: {
    components: [
      {
        id: "root",
        component: "Heatmap",
        title: "Errors by hour",
        rows: ["Mon", "Tue"],
        columns: ["09", "10", "11"],
        values: [
          [1, 4, null],
          [0, 9, 2],
        ],
      },
    ],
  },
  Treemap: {
    components: [{ id: "root", component: "Treemap", title: "Spend by team", data: { "@path": "/spend" } }],
    dataModel: { spend: [{ label: "Platform", value: 50 }, { label: "Data", value: 30 }, { label: "Web", value: 20 }] },
  },
  Funnel: {
    components: [
      {
        id: "root",
        component: "Funnel",
        title: "Signup funnel",
        stages: [
          { label: "Visited", value: 1000 },
          { label: "Signed up", value: 250 },
          { label: "Activated", value: { "@path": "/activated" } },
        ],
      },
    ],
    dataModel: { activated: 100 },
  },
  DiffView: {
    components: [{ id: "root", component: "DiffView", filePath: "config.yaml", before: "a: 1\nb: 2\nc: 3", after: "a: 1\nb: 20\nc: 3\nd: 4" }],
  },
  Tree: {
    components: [
      {
        id: "root",
        component: "Tree",
        title: "Files",
        nodes: [
          { label: "src", depth: 0, kind: "folder" },
          { label: "app.ts", depth: 1, kind: "file", badge: "M" },
          { label: "README.md", depth: 0, kind: "file" },
        ],
      },
    ],
  },
  Calendar: {
    components: [
      {
        id: "root",
        component: "Calendar",
        month: "2026-03",
        events: [{ date: "2026-03-10", label: "Launch", tone: "accent" }],
        value: { "@path": "/day" },
      },
    ],
    dataModel: { day: "2026-03-10" },
  },
  DatePicker: {
    components: [{ id: "root", component: "DatePicker", label: "Start date", value: { "@path": "/start" }, min: "2026-01-01" }],
    dataModel: { start: "2026-02-01" },
  },
  Slider: {
    components: [{ id: "root", component: "Slider", label: "Budget", value: { "@path": "/budget" }, min: 0, max: 1000, step: 50, unit: "USD" }],
    dataModel: { budget: 300 },
  },
  RadioGroup: {
    components: [
      {
        id: "root",
        component: "RadioGroup",
        label: "Plan",
        value: { "@path": "/plan" },
        options: [
          { value: "free", label: "Free" },
          { value: "pro", label: "Pro", description: "Team features" },
        ],
      },
    ],
    dataModel: { plan: "free" },
  },
  MultiSelect: {
    components: [
      {
        id: "root",
        component: "MultiSelect",
        label: "Channels",
        value: { "@path": "/channels" },
        maxSelected: 2,
        options: [
          { value: "email", label: "Email" },
          { value: "sms", label: "SMS" },
          { value: "push", label: "Push" },
        ],
      },
    ],
    dataModel: { channels: ["email"] },
  },
  TagInput: {
    components: [{ id: "root", component: "TagInput", label: "Labels", value: { "@path": "/tags" }, maxTags: 3, suggestions: ["bug", "infra"] }],
    dataModel: { tags: ["urgent"] },
  },
  FileDropzone: {
    components: [{ id: "root", component: "FileDropzone", label: "Dataset", value: { "@path": "/files" }, accept: ["dataset"], maxFiles: 2 }],
    dataModel: { files: [] },
  },
  Rating: {
    components: [{ id: "root", component: "Rating", label: "How useful was this?", value: { "@path": "/score" }, max: 5 }],
    dataModel: { score: 3 },
  },
  AvatarGroup: {
    components: [
      {
        id: "root",
        component: "AvatarGroup",
        max: 2,
        people: [{ name: "Ada Lovelace", role: "Architect", status: "online" }, { name: "Grace Hopper", status: "busy" }, { name: "Linus" }],
      },
    ],
  },
  EmptyState: {
    components: [
      { id: "root", component: "EmptyState", title: "No runs yet", text: "Start a run to see results.", icon: "chart", action: action("run.start"), actionLabel: "Start run" },
    ],
  },
  Kanban: {
    components: [
      {
        id: "root",
        component: "Kanban",
        columns: [
          { title: "To do", cards: [{ title: "Write spec", badge: "P1", tone: "warning" }] },
          { title: "Done", tone: "success", cards: [{ title: "Set up CI", subtitle: "GitHub Actions" }] },
        ],
      },
    ],
  },
}
