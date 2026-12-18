/**
 * The landing page's sample session: A2UI v1.0 components in the Forge Ember
 * catalog, rendered by the same registry the OS shell uses. Every component
 * here is validated against the catalog in LandingPage.test.tsx.
 *
 * This is sample data and the page says so on its face. Roles are the real
 * ORG_BLUEPRINT roles; the run steps are the real lifecycle (STEPS).
 */
import type { A2UIComponent } from "../../../os/contracts";

export type GateState = "waiting" | "approved" | "rejected";

export interface Pane {
  id: "agents" | "tasks" | "diff" | "plan";
  title: string;
  components: A2UIComponent[];
}

export function agentsPane(): Pane {
  return {
    id: "agents",
    title: "Org",
    components: [
      {
        id: "root",
        component: "AgentRoster",
        agents: [
          { role: "Product Lead", status: "completed", department: "product", taskCount: 2 },
          { role: "Architect", status: "completed", department: "engineering", taskCount: 3 },
          { role: "Frontend Engineer", status: "active", department: "engineering", taskCount: 4 },
          { role: "Backend Engineer", status: "active", department: "engineering", taskCount: 5 },
          { role: "QA", status: "idle", department: "quality", taskCount: 2 },
          { role: "Security", status: "idle", department: "quality", taskCount: 1 },
        ],
      },
    ],
  };
}

export function tasksPane(intent: string): Pane {
  return {
    id: "tasks",
    title: "Tasks",
    components: [
      {
        id: "root",
        component: "StatusList",
        items: [
          { id: "t1", title: "Write the plan and task graph", status: "completed", owner: "Product Lead", detail: intent.slice(0, 120) },
          { id: "t2", title: "Data model and API", status: "running", owner: "Backend Engineer" },
          { id: "t3", title: "Screens and navigation", status: "running", owner: "Frontend Engineer" },
          { id: "t4", title: "Tests and security scan", status: "pending", owner: "QA" },
        ],
      },
    ],
  };
}

export function diffPane(): Pane {
  return {
    id: "diff",
    title: "Change",
    components: [
      {
        id: "root",
        component: "CodeView",
        filePath: "api/routes/orders.py",
        language: "diff",
        diff: true,
        code: [
          " @router.get(\"/orders/{order_id}\")",
          "-def get_order(order_id: str):",
          "-    return db.orders.find_one({\"_id\": order_id})",
          "+def get_order(order_id: str, user: User = Depends(current_user)):",
          "+    order = db.orders.find_one({\"_id\": order_id, \"owner\": user.id})",
          "+    if order is None:",
          "+        raise HTTPException(404)",
          "+    return order",
        ].join("\n"),
      },
    ],
  };
}

export function planPane(step: number): Pane {
  const labels = ["Plan", "Build", "Verify", "Ship"];
  const notes = [
    "Goals, architecture and a task graph",
    "Specialists in isolated workspaces",
    "Syntax, tests and a security scan",
    "Waits at the gate if you turn it on",
  ];
  return {
    id: "plan",
    title: "Run",
    components: [
      {
        id: "root",
        component: "Stepper",
        orientation: "vertical",
        steps: labels.map((label, i) => ({
          label,
          description: notes[i],
          status: i < step ? "complete" : i === step ? "current" : "pending",
        })),
      },
    ],
  };
}

export function gateComponents(state: GateState, decidedAt: string | null): A2UIComponent[] {
  const events = [
    { label: "Plan approved", actor: "You", timestamp: "Plan", status: "completed" },
    { label: "4 tasks built in isolated workspaces", actor: "Kernel", timestamp: "Build", status: "completed" },
    { label: "Checks passed: syntax, tests, security scan", actor: "QA", timestamp: "Verify", status: "completed" },
    state === "waiting"
      ? { label: "Release is waiting for your sign-off", actor: "Release", timestamp: "Ship", status: "pending" }
      : {
          label: state === "approved" ? "Approved. Written to the audit log." : "Rejected. Written to the audit log.",
          actor: "You",
          timestamp: decidedAt ?? "Ship",
          status: state === "approved" ? "completed" : "rejected",
        },
  ];
  const timeline: A2UIComponent = { id: "log", component: "Timeline", events };
  if (state !== "waiting") return [{ id: "root", component: "Column", gap: "sm", children: ["log"] }, timeline];
  return [
    { id: "root", component: "Column", gap: "md", children: ["gate", "log"] },
    {
      id: "gate",
      component: "ApprovalCard",
      gateId: "delivery",
      gateName: "Release to production",
      reason: "Delivery gate is on for this project. Nothing ships until you decide.",
      // The product rates its pre-delivery gate high risk (governance.approvals), so Approve asks to confirm.
      riskLevel: "high",
      approve: { event: { name: "approve_gate" } },
      reject: { event: { name: "reject_gate" } },
    },
    timeline,
  ];
}
