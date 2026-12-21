import { digest } from "@/lib/auth/receipt";
import { citizenId } from "@/lib/auth/citizen";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit } from "@/lib/http/guards";

const caseId = /^GRV-\d{5,12}$/;
function respond(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function cases(request: Request, save: boolean) {
  const limited = enforceRateLimit(request, save ? "case-save" : "case-list", {
    limit: save ? 15 : 60, windowMs: 60_000,
  });
  if (limited) return limited;
  try {
    const db = getSupabaseAdmin();
    const owner = await citizenId(db, request);
    if (!owner) return respond({ error: "SIGN_IN" }, 401);

    if (save) {
      const id = request.headers.get("x-grievance-id") ?? "";
      const secret = request.headers.get("x-receipt-token") ?? "";
      if (!caseId.test(id) || !/^[a-f0-9]{64}$/.test(secret))
        return respond({ error: "INVALID_RECEIPT" }, 400);
      const result = await db.rpc("save_citizen_case", {
        p_owner: owner, p_case: id, p_digest: digest(secret),
      });
      if (result.error) throw Error();
      return result.data === true ? respond({ saved: true }) : respond({ error: "UNAVAILABLE" }, 403);
    }

    const params = new URL(request.url).searchParams;
    const after = params.get("after");
    if (after !== null && !caseId.test(after)) return respond({ error: "INVALID_CURSOR" }, 400);
    if (params.has("view")) {
      const view = params.get("view")!;
      const digits = (params.get("q") ?? "").trim().replace(/^GRV-?/i, "");
      if (!["all","active","resolved","overdue"].includes(view) || !/^\d{0,12}$/.test(digits))
        return respond({ error: "INVALID_SEARCH" }, 400);
      // Apply ownership and the same protection rules as list_citizen_cases before paging.
      let query = db.from("grievances")
        .select("grievance_id,status,submission_date,due_at,department_id,category_id,subcategory,citizen_cases!inner(citizen_id)")
        .eq("citizen_cases.citizen_id", owner)
        .eq("sensitive", false).eq("identity_hiding", false)
        .not("workflow_stage","in","(ANALYSIS_PENDING,ANALYZING,FAILED_ANALYSIS)");
      if (digits) query = query.like("grievance_id", "%" + digits + "%");
      if (after) query = query.lt("grievance_id", after);
      if (view === "resolved") query = query.in("status", ["Resolved","Closed"]);
      if (view === "active" || view === "overdue") query = query.in("status", ["Submitted","In Progress"]);
      if (view === "overdue") query = query.lt("due_at", new Date().toISOString());
      const result = await query.order("grievance_id", { ascending: false }).limit(21);
      if (result.error || !result.data) throw Error();
      const items = result.data.slice(0,20).map(row => ({
        id: row.grievance_id, status: row.status, filed: row.submission_date,
        due: row.due_at, department: row.department_id, category:row.category_id, label:row.subcategory,
      }));
      return respond({items, next: result.data.length > 20 ? items.at(-1)?.id ?? null : null});
    }
    const { data, error: failure } = await db.rpc("list_citizen_cases", {
      p_owner: owner, p_after: after,
    });
    if (failure || !Array.isArray(data)) throw Error();
    const items = data.slice(0, 20).map(({ case_id, case_status, filed }) => ({
      id: case_id, status: case_status, filed,
    }));
    return respond({ items, next: data.length > 20 ? items.at(-1)?.id ?? null : null });
  } catch {
    return respond({ error: "SERVICE_UNAVAILABLE" }, 503);
  }
}

export function GET(request: Request) {
  return cases(request, false);
}

export function POST(request: Request) {
  return cases(request, true);
}
