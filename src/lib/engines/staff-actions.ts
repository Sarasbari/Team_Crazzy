import type {Desk,Row} from "@/components/resolution/model";

export function actions(d: Desk, r: Row, nowMs?: number): string[] {
  if (d.role === "admin") return r.stage === "CLOSED" ? [] : ["ESCALATE"];
  const workflow: Record<string, Record<string, string[]>> = {
    officer: {
      ROUTING: r.protected ? ["ASSIGN"] : ["ASSIGN", "ASK"],
      MISROUTED: ["ASSIGN"],
      VERIFY: r.disputed ? ["REWORK"] : ["VERIFY", "REWORK"],
      DISPUTED: ["REINSPECT", "REWORK"],
      APPEAL: ["UPHOLD","REINSPECT", "REWORK"],
      INSPECTION: ["REWORK"],
      RESPONSE: [
        ...(r.deadline &&
        nowMs !== undefined &&
        Date.parse(r.deadline) <= nowMs &&
        !r.protected &&
        !r.escalated &&
        !r.disputed
          ? ["ADMIN_CLOSE"]
          : []),
        "REINSPECT",
      ],
    },
    department: {
      ASSIGNED: ["ACCEPT", "RETURN"],
      ACKNOWLEDGED: ["ALLOCATE"],
      BLOCKED: ["ALLOCATE"],
      ALLOCATED: ["ALLOCATE"],

    },
    worker: {
      ALLOCATED: ["START", "BLOCK"],
      RETURNED: ["START"],
      BLOCKED: ["START"],
      STARTED: [
        "SUBMIT",
        "BLOCK",
        ...(!r.protected ? ["PHOTO"] : []),
      ],
    },
  };
  return workflow[d.role]?.[r.stage] ?? [];
}

// Final judgments and evidence release stay in the manual workflow.
export function proposals(d:Desk,r:Row){
  if(r.protected)return [];
  return actions(d,r).filter(a=>!["ADMIN_CLOSE","VERIFY","UPHOLD"].includes(a));
}
