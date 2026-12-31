import {
  compilePostgrestCondition,
  compilePostgrestLogic,
  restIdentifier,
  type RestScalar,
} from "./postgrest-filter";
import { deskTool } from "./portal-tools";
import { request, createServer, type Server } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { connect } from "node:net";
import { cp, stat, readdir } from "node:fs/promises";
import { key, seededCity } from "./seed-city";
import { seedHotspotExamples } from "./demo-hotspots";
import { activateTrainingPolicy } from "./training-policy";
import { digest } from "../../Backend/lib/auth/receipt";
import {
  ensureGatewayTelemetry,
  flushGatewayTelemetry,
  recordGatewayRequest,
} from "../../Backend/lib/telemetry/gateway";

const host = "127.0.0.1";
const isAllowedHost = (headerHost: string | undefined, port: number) =>
  headerHost === `${host}:${port}` ||
  Boolean(headerHost?.endsWith(".ts.net"));
const roles = ["citizen", "officer", "department", "worker", "admin"];
const command = process.argv[2] ?? "all";
const judge = process.env.PAPER_JUDGE==="1";
const qa = process.env.PAPER_QA === "1";
const dev = process.argv.includes("--dev");
// The demo apps run the organizers' V2 rules. The judge rehearsal starts at V1
// so that an update can be activated while it runs.
const policyVersion = Number(process.env.PAPER_POLICY || (dev && !judge && !qa ? 2 : 1));
let base = judge ? 3800 : qa ? 3600 : 3000;
const devControl = judge ? 3797 : qa ? 3597 : 3497;
async function available(first: number) {
  // Windows may allow a loopback bind over an existing wildcard listener.
  const occupied = await Promise.all(
    roles.map(
      (_, i) =>
        new Promise<boolean>((resolve) => {
          const socket = connect(first + i, host);
          socket.once("connect", () => {
            socket.destroy();
            resolve(true);
          });
          socket.once("error", () => resolve(false));
        }),
    ),
  );
  if (occupied.some(Boolean)) return false;
  const probes = roles.map(() => createServer());
  try {
    for (const [i, server] of probes.entries()) await listen(server, first + i);
    return true;
  } catch {
    return false;
  } finally {
    for (const server of probes) if (server.listening) server.close();
  }
}
const speech =
  !qa &&
  process.env.PAPER_PROVIDERS === "1" &&
  !!process.env.SARVAM_API_KEY?.trim();
// distDir is relative to the Next.js project; the standalone server nests under it.
const distDir = qa ? ".next/staff" : ".next/site";
const dist = "Frontend/" + distDir;
const standalone = dist + "/standalone/Frontend";
const control = dev ? devControl : qa ? 3596 : 3496;
const features = {
  NEXT_PUBLIC_M2_PREVIEW: "true",
  NEXT_PUBLIC_M3_COLLECTIVE: "true",
  NEXT_PUBLIC_M4_VILLAGE: "true",
  NEXT_PUBLIC_M5_INTELLIGENCE: "true",
};
const community = new Set(
  [
    "citizen/account",
    "issues",
    "discovery",
    "collective",
    "village",
    "intelligence",
  ].map((name) => "/api/v1/" + name),
);
const gatewayRoutes = new Set([
  "/",
  "/resolution",
  "/my-cases",
  "/icon",
  "/apple-icon",
  "/api/v1/resolution",
  "/api/v1/intake/voice",
  "/api/v1/system/health",
  "/training/news",
  "/training/cases",
  "/training/features",
  "/training/incidents",
  "/training/review",
  "/api/v1/citizen/account",
  "/api/v1/issues",
  "/api/v1/discovery",
  "/api/v1/collective",
  "/api/v1/village",
  "/api/v1/intelligence",
  "/api/v1/open311/georeport/v2/services",
  "/api/v1/open311/georeport/v2/requests",
]);
function telemetryRoute(path: string): string {
  if (gatewayRoutes.has(path)) return path;
  if (/^\/api\/v1\/open311\/georeport\/v2\/requests\/[0-9a-f-]{36}$/i.test(path)) {
    return "/api/v1/open311/georeport/v2/requests/[id]";
  }
  if (/^\/(?:training|api\/v1)\//.test(path)) {
    return path.startsWith("/training/") ? "/training/*" : "/api/v1/*";
  }
  if (/^\/my-cases\/[^/]+$/.test(path)) return "/my-cases/[id]";
  if (path.startsWith("/_next/static/")) return "/_next/static/*";
  if (path.startsWith("/paper/")) return "/paper/*";
  if (path.startsWith("/fonts/")) return "/fonts/*";
  return "/*";
}
const url = (port: number) => "http://" + host + ":" + port;

async function listen(server: Server, port = 0) {
  server.listen(port, host);
  await once(server, "listening");
  return (server.address() as { port: number }).port;
}
async function build() {
  const stamp = await stat(standalone + "/server.js").catch(() => null);
  const inputs = [
    "package.json",
    "Frontend/next.config.ts",
    "Other_Files/scripts/portals.ts",
    ...(await readdir("Backend", { recursive: true })).map((p) => "Backend/" + p),
    ...(await readdir("Frontend/app", { recursive: true })).map((p) => "Frontend/app/" + p),
    ...(await readdir("Frontend/components", { recursive: true })).map((p) => "Frontend/components/" + p),
  ];
  if (
    stamp &&
    (await Promise.all(inputs.map((p) => stat(p)))).every(
      (s) => s.mtimeMs < stamp.mtimeMs,
    )
  )
    return;
  const child = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "build", "Frontend", "--webpack"],
    {
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        ...features,
        NIVARAN_QA_BUILD: qa ? "staff" : "true",
      },
    },
  );
  if ((await once(child, "exit"))[0] !== 0)
    throw Error("Paper City build failed");
}

async function main() {
  if(judge && (!dev||qa||!process.env.GEMINI_API_KEY||process.env.PAPER_PROVIDERS!=="1"))throw Error("Judge mode requires a local provider-enabled dev server");
  const verify = command === "verify-agent";
  if (!verify) ensureGatewayTelemetry();
  const controls =
    !dev && ["seed", "reset"].includes(command)
      ? [devControl, control]
      : [control];
  for (const coordinator of verify ? [] : controls) {
    const existing = await fetch(url(coordinator) + "/" + command, {
      method: "POST",
      headers: { "x-paper-city": "local" },
    }).catch(() => null);
    if (existing) {
      if (!existing.ok)
        throw Error("Coordinator busy or port 3496 unavailable");
      console.log(
        "Coordinator " + coordinator + " · " + (await existing.text()),
      );
      return;
    }
  }
  if (command === "reset" || command === "seed") {
    const city = await seededCity();
    await city.db.close();
    console.log("Seed verified. The next launch starts with a fresh database.");
    return;
  }
  let ready = false;
  const running = new Map<string, Server>();
  const gateway = createServer(async (req, res) => {
    if (
      req.headers.host !== host + ":" + control ||
      req.headers.origin ||
      req.headers["x-paper-city"] !== "local" ||
      req.method !== "POST"
    )
      return res.writeHead(403).end();
    while (!ready && !res.destroyed)
      await new Promise((resolve) => setTimeout(resolve, 500));
    if (res.destroyed) return;
    try {
      res.end(await start(req.url!.slice(1)));
    } catch {
      res.writeHead(409).end();
    }
  });
  if(!verify) await listen(gateway, control);
  if (!verify && dev && !(await available(base))) {
    base += 100;
    if (!(await available(base)))
      throw Error(
        "Both five-port ranges are occupied. Stop a previous portal launcher.",
      );
    console.log("Default ports in use. Starting the five portals from " + base);
  }
  if (!verify && !dev) {
    await build();
    await cp(dist + "/static", standalone + "/" + distDir + "/static", {
      recursive: true,
    });
    await cp("Frontend/public", standalone + "/public", { recursive: true });
  }
  const historyLimit=verify?4:!qa&&process.env.PAPER_PROVIDERS==="1"?Number(process.env.PAPER_HISTORY_LIMIT||0):0;
  let city = await seededCity(historyLimit);
  await activateTrainingPolicy(city, policyVersion);
  // Two made-up patterns for the judge demo, in this disposable database only.
  if (dev) await seedHotspotExamples(city.db);
  // The disposable demo has no scheduler, so reminders and escalations are swept here.
  // `city` is read each time because a reset replaces it.
  if (dev)
    setInterval(() => {
      void city.db.query("select followup_sweep(), escalate_sweep()").catch(() => {});
    }, 60_000).unref();
  const secret = key(),
    resident = key(),
    review = key(),
    publish = key();
  const restTables = new Set([
    "policy_state",
    "policy_versions",
    "policy_cases",
    "policy_log",
    "policy_decisions",
    "action_logs",
    "citizen_messages",
    "ai_decision_cache",
    "analysis_jobs",
    "archive_manifests",
    "case_intake_private",
    "category_master",
    "civic_delivery",
    "civic_preferences",
    "civic_project_register",
    "citizen_cases",
    "citizen_profiles",
    "cleanup_assessments",
    "cleanup_checks",
    "cleanup_dispatches",
    "cleanup_events",
    "cleanup_job_reports",
    "cleanup_jobs",
    "cleanup_receipts",
    "cleanup_runs",
    "cleanup_sites",
    "collective_entries",
    "collective_events",
    "collective_staff",
    "community_interest",
    "consent_receipts",
    "department_sla_rollups",
    "departments",
    "discovery_counts",
    "discovery_places",
    "discovery_preferences",
    "discovery_seen",
    "discovery_subscriptions",
    "discovery_threshold",
    "erasure_ledger",
    "erasure_requests",
    "grievance_appeals",
    "grievance_embeddings",
    "grievances",
    "incident_groups",
    "incident_members",
    "issue_milestones",
    "issue_policy",
    "issue_publications",
    "issue_reviewers",
    "locality_aliases",
    "media_entity_links",
    "media_objects",
    "notification_outbox",
    "queue_counters",
    "repair_clips",
    "residence_events",
    "residence_requests",
    "residence_reviewers",
    "resolution_access",
    "resolution_cases",
    "resolution_checks",
    "resolution_dispute_files",
    "resolution_erasure_log",
    "resolution_events",
    "resolution_evidence",
    "resolution_followups",
    "hotspot_reviews",
    "resolution_evidence_ai",
    "resolution_evidence_decisions",
    "resolution_evidence_policy",
    "resolution_members",
    "resolution_messages",
    "resolution_orders",
    "resolution_policies",
    "resolution_proof",
    "resolution_release",
    "resolution_replays",
    "resolution_sessions",
    "resolution_site_reports",
    "resolution_sites",
    "resolution_task_history",
    "resolution_tasks",
    "village_ballots",
    "village_bookmarks",
    "village_grants",
    "village_history",
    "village_items",
    "webhook_deliveries",
  ]);
  const rpcFunctions = new Set([
    "citizen_case_action",
    "staff_case_additions",
    "policy_activate",
    "policy_case_state",
    "policy_rewind",
    "policy_local_rule",
    "policy_log_rejection",
    "policy_mark_demo_case",
    "policy_open_cases",
    "policy_save_answers",
    "assign_grievance_tx",
    "case_task",
    "case_step",
    "case_duplicate",
    "own_report",
    "evidence_check",
    "followup_check",
    "staff_account",
    "escalation_check",
    "hotspot_check",
    "resolution_photo",
    "citizen_account",
    "citizen_safe_texts",
    "civic_intelligence",
    "claim_analysis_job",
    "claim_outbox_batch",
    "cleanup_api",
    "collective",
    "complete_outbox_item",
    "compute_department_sla_stats",
    "count_recurrences",
    "create_intake",
    "paper_claim",
    "discovery",
    "find_recent_category_candidates",
    "finish_analysis",
    "list_citizen_cases",
    "match_similar_grievances",
    "match_similar_grievances_v2",
    "publication_review",
    "reconcile_queue_counters",
    "refresh_department_sla_rollups",
    "district_interventions",
    "receipt_activity",
    "receipt_extras",
    "save_contact",
    "claim_citizen_messages",
    "finish_citizen_message",
    "claim_staff_messages",
    "finish_staff_message",
    "auto_resolve_case",
    "monitor_deadlines",
    "escalate_sweep",
    "followup_sweep",
    "resolution_workspace",
    "resolve_staff_memberships",
    "reveal_identity",
    "review_case",
    "save_citizen_case",
    "sync_grievance_sequence",
    "village_board",
  ]);
  const actorScopedProcedures = new Set([
    "citizen_account",
    "publication_review",
    "discovery",
    "collective",
    "village_board",
    "civic_intelligence",
  ]);
  const knownActors = new Set([city.actor, city.reviewer, city.publisher]);
  const rpcMetaCache = new Map<string, Array<{ args: string[]; set: boolean }>>();

  function toSqlParam(value: unknown): RestScalar {
    if (value === undefined || value === null) return null;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      return value;
    }
    if (value instanceof Date) return value.toISOString();
    return JSON.stringify(value);
  }

  function jsonBody(payload: unknown): string {
    return JSON.stringify(payload, (_key, value) =>
      typeof value === "bigint" ? value.toString() : value,
    );
  }

  function restColumns(select: string): string {
    const trimmed = select.trim();
    if (!trimmed || trimmed === "*") return "*";
    return trimmed
      .split(",")
      .map((part) => {
        const text = part.trim();
        const alias = text.indexOf(":");
        if (alias > 0) {
          return (
            restIdentifier(text.slice(alias + 1).trim()) +
            " AS " +
            restIdentifier(text.slice(0, alias).trim())
          );
        }
        return restIdentifier(text);
      })
      .join(", ");
  }

  function parseRestFilters(requestUrl: URL, params: RestScalar[]): string[] {
    const conditions: string[] = [];
    const reserved = new Set([
      "select",
      "order",
      "limit",
      "offset",
      "on_conflict",
      "columns",
    ]);
    for (const [key, value] of requestUrl.searchParams) {
      if (reserved.has(key)) continue;
      if (key === "or") {
        conditions.push("(" + compilePostgrestLogic(value, params, "or") + ")");
      } else if (key === "and") {
        conditions.push("(" + compilePostgrestLogic(value, params, "and") + ")");
      } else if (key.includes(".")) {
        throw new Error("Unsupported relationship filter");
      } else {
        conditions.push(compilePostgrestCondition(key, value, params));
      }
    }
    return conditions;
  }

  function parseRestOrder(requestUrl: URL): string[] {
    const orderParts: string[] = [];
    for (const rawOrder of requestUrl.searchParams.getAll("order")) {
      for (const rawPart of rawOrder.split(",")) {
        const part = rawPart.trim();
        if (!part) continue;
        const [columnPart, directionPart, nullsPart] = part.split(".");
        const column = restIdentifier(columnPart ?? "");
        const direction = directionPart?.toLowerCase() === "desc" ? "DESC" : "ASC";
        const nulls =
          nullsPart?.toLowerCase() === "nullsfirst"
            ? " NULLS FIRST"
            : nullsPart?.toLowerCase() === "nullslast"
              ? " NULLS LAST"
              : "";
        orderParts.push(column + " " + direction + nulls);
      }
    }
    return orderParts;
  }

  function parseRestPaging(requestUrl: URL) {
    const rawLimit = Number(requestUrl.searchParams.get("limit"));
    const rawOffset = Number(requestUrl.searchParams.get("offset"));
    return {
      limit:
        Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 5000) : 5000,
      offset: Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0,
    };
  }

  function parsePrefer(req: import("node:http").IncomingMessage) {
    const raw = req.headers.prefer;
    const text = Array.isArray(raw) ? raw.join(",") : (raw ?? "");
    return {
      returnRepresentation: /(?:^|,)\s*return=representation\b/i.test(text),
      count: /(?:^|,)\s*count=(?:exact|planned|estimated)\b/i.test(text),
      resolution: /(?:^|,)\s*resolution=merge-duplicates\b/i.test(text)
        ? ("merge" as const)
        : /(?:^|,)\s*resolution=ignore-duplicates\b/i.test(text)
          ? ("ignore" as const)
          : null,
    };
  }

  function sendRestRows(
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
    rows: unknown[],
    extraHeaders: Record<string, string> = {},
    status = 200,
  ) {
    const singular = String(req.headers.accept ?? "").includes(
      "application/vnd.pgrst.object+json",
    );
    if (singular) {
      if (rows.length !== 1) {
        res.writeHead(406, extraHeaders).end(
          JSON.stringify({
            code: "PGRST116",
            details:
              "Results contain " + rows.length + " row" + (rows.length === 1 ? "" : "s"),
            hint: null,
            message: "JSON object requested, multiple (or no) rows returned",
          }),
        );
        return;
      }
      res.writeHead(status, extraHeaders).end(jsonBody(rows[0]));
      return;
    }
    res.writeHead(status, extraHeaders).end(jsonBody(rows));
  }

  async function readRequestBody(req: import("node:http").IncomingMessage): Promise<string> {
    let raw = "";
    for await (const part of req) raw += part;
    return raw;
  }

  async function handleRestSelect(
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
    table: string,
    requestUrl: URL,
  ) {
    const columns = restColumns(requestUrl.searchParams.get("select") ?? "*");
    const params: RestScalar[] = [];
    const conditions = parseRestFilters(requestUrl, params);
    const orderParts = parseRestOrder(requestUrl);
    const { limit, offset } = parseRestPaging(requestUrl);
    const prefer = parsePrefer(req);
    const tableSql = restIdentifier(table);
    const where = conditions.length > 0 ? " WHERE " + conditions.join(" AND ") : "";
    const sql =
      "SELECT " +
      columns +
      " FROM " +
      tableSql +
      where +
      (orderParts.length > 0 ? " ORDER BY " + orderParts.join(", ") : "") +
      " LIMIT " +
      limit +
      " OFFSET " +
      offset;
    const result = await city.db.query<Record<string, unknown>>(sql, params);
    const headers: Record<string, string> = {};
    if (prefer.count || req.method === "HEAD") {
      const countResult = await city.db.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM " + tableSql + where,
        params,
      );
      const total = countResult.rows[0]?.n ?? 0;
      headers["content-range"] =
        req.method !== "HEAD" && result.rows.length > 0
          ? offset + "-" + (offset + result.rows.length - 1) + "/" + total
          : "*/" + total;
    }
    if (req.method === "HEAD") {
      res.writeHead(200, headers).end();
      return;
    }
    sendRestRows(req, res, result.rows as unknown[], headers);
  }

  async function primaryKeyColumns(table: string): Promise<string[]> {
    const result = await city.db.query<{ column_name: string }>(
      `SELECT a.attname AS column_name
       FROM pg_index i
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
       WHERE i.indrelid = $1::regclass AND i.indisprimary
       ORDER BY a.attnum`,
      [restIdentifier(table)],
    );
    return result.rows.map((row) => row.column_name);
  }

  async function handleRestInsert(
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
    table: string,
    requestUrl: URL,
    rawBody: string,
  ) {
    const body = rawBody.trim() ? JSON.parse(rawBody) : [];
    const rows: Record<string, unknown>[] = Array.isArray(body)
      ? body
      : body && typeof body === "object"
        ? [body as Record<string, unknown>]
        : [];
    if (rows.length === 0) {
      res.writeHead(201).end();
      return;
    }
    const prefer = parsePrefer(req);
    const columnParam = requestUrl.searchParams.get("columns");
    let columns: string[];
    if (columnParam) {
      columns = columnParam
        .split(",")
        .map((column) => column.trim().replace(/^"|"$/g, ""))
        .filter(Boolean);
    } else {
      const keys = new Set<string>();
      for (const row of rows) {
        if (row && typeof row === "object") {
          for (const key of Object.keys(row)) keys.add(key);
        }
      }
      columns = [...keys];
    }
    if (columns.length === 0) throw new Error("No columns to insert");
    const params: RestScalar[] = [];
    const tuples = rows.map((row) => {
      const values = columns.map((column) => {
        const source =
          row && typeof row === "object" ? row[column] : undefined;
        params.push(toSqlParam(source));
        return "$" + params.length;
      });
      return "(" + values.join(", ") + ")";
    });
    let sql =
      "INSERT INTO " +
      restIdentifier(table) +
      " (" +
      columns.map((column) => restIdentifier(column)).join(", ") +
      ") VALUES " +
      tuples.join(", ");
    if (prefer.resolution) {
      const requested = (requestUrl.searchParams.get("on_conflict") ?? "")
        .split(",")
        .map((column) => column.trim())
        .filter(Boolean);
      const target = requested.length > 0 ? requested : await primaryKeyColumns(table);
      const targetSql =
        target.length > 0
          ? " (" + target.map((column) => restIdentifier(column)).join(", ") + ")"
          : "";
      if (prefer.resolution === "ignore") {
        sql += " ON CONFLICT" + targetSql + " DO NOTHING";
      } else {
        const updates = columns.filter((column) => !target.includes(column));
        sql +=
          updates.length > 0
            ? " ON CONFLICT" +
              targetSql +
              " DO UPDATE SET " +
              updates
                .map(
                  (column) =>
                    restIdentifier(column) +
                    " = EXCLUDED." +
                    restIdentifier(column),
                )
                .join(", ")
            : " ON CONFLICT" + targetSql + " DO NOTHING";
      }
    }
    const returning = prefer.returnRepresentation
      ? " RETURNING " +
        restColumns(requestUrl.searchParams.get("select") ?? "*")
      : "";
    const result = await city.db.query<Record<string, unknown>>(sql + returning, params);
    const headers: Record<string, string> = {};
    if (prefer.count) {
      headers["content-range"] =
        "*/" + (result.affectedRows ?? result.rows.length);
    }
    if (prefer.returnRepresentation) {
      sendRestRows(req, res, result.rows as unknown[], headers, 201);
      return;
    }
    res.writeHead(201, headers).end();
  }

  async function handleRestUpdate(
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
    table: string,
    requestUrl: URL,
    rawBody: string,
  ) {
    const body = rawBody.trim() ? JSON.parse(rawBody) : {};
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("Expected JSON object body");
    }
    const entries = Object.entries(body as Record<string, unknown>);
    if (entries.length === 0) throw new Error("No columns to update");
    const prefer = parsePrefer(req);
    const params: RestScalar[] = entries.map(([, value]) => toSqlParam(value));
    const setSql = entries
      .map(([column], index) => restIdentifier(column) + " = $" + (index + 1))
      .join(", ");
    const conditions = parseRestFilters(requestUrl, params);
    const where = conditions.length > 0 ? " WHERE " + conditions.join(" AND ") : "";
    const returning = prefer.returnRepresentation
      ? " RETURNING " +
        restColumns(requestUrl.searchParams.get("select") ?? "*")
      : "";
    const result = await city.db.query<Record<string, unknown>>(
      "UPDATE " +
        restIdentifier(table) +
        " SET " +
        setSql +
        where +
        returning,
      params,
    );
    const headers: Record<string, string> = {};
    if (prefer.count) {
      headers["content-range"] =
        "*/" + (result.affectedRows ?? result.rows.length);
    }
    if (prefer.returnRepresentation) {
      sendRestRows(req, res, result.rows as unknown[], headers, 200);
      return;
    }
    res.writeHead(204, headers).end();
  }

  async function handleRestDelete(
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
    table: string,
    requestUrl: URL,
  ) {
    const prefer = parsePrefer(req);
    const params: RestScalar[] = [];
    const conditions = parseRestFilters(requestUrl, params);
    const where = conditions.length > 0 ? " WHERE " + conditions.join(" AND ") : "";
    const returning = prefer.returnRepresentation
      ? " RETURNING " +
        restColumns(requestUrl.searchParams.get("select") ?? "*")
      : "";
    const result = await city.db.query<Record<string, unknown>>(
      "DELETE FROM " + restIdentifier(table) + where + returning,
      params,
    );
    const headers: Record<string, string> = {};
    if (prefer.count) {
      headers["content-range"] =
        "*/" + (result.affectedRows ?? result.rows.length);
    }
    if (prefer.returnRepresentation) {
      sendRestRows(req, res, result.rows as unknown[], headers, 200);
      return;
    }
    res.writeHead(204, headers).end();
  }

  async function rpcSignatures(name: string) {
    const cached = rpcMetaCache.get(name);
    if (cached) return cached;
    const result = await city.db.query<{
      argnames: string[] | null;
      pronargs: number;
      proretset: boolean;
      ret: string;
    }>(
      `SELECT p.proargnames AS argnames, p.pronargs, p.proretset,
              format_type(p.prorettype, NULL) AS ret
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = $1
       ORDER BY p.pronargs ASC`,
      [name],
    );
    const signatures = result.rows.map((row) => ({
      args: (row.argnames ?? []).slice(0, row.pronargs),
      set: row.proretset || row.ret === "record",
    }));
    rpcMetaCache.set(name, signatures);
    return signatures;
  }

  async function handleRpc(
    res: import("node:http").ServerResponse,
    name: string,
    rawBody: string,
  ) {
    const parsed = rawBody.trim() ? JSON.parse(rawBody) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected JSON object body");
    }
    const payload = parsed as Record<string, unknown>;
    if (name === "resolution_workspace") {
      const result = await city.rpc(
        String(payload.p_auth ?? ""),
        String(payload.p_op ?? ""),
        (payload.p_input ?? {}) as Record<string, unknown>,
      );
      res.writeHead(200).end(jsonBody(result));
      return;
    }
    if (!rpcFunctions.has(name)) return void res.writeHead(403).end();
    if (actorScopedProcedures.has(name) && !knownActors.has(String(payload.p_actor))) {
      return void res.writeHead(403).end();
    }
    const signatures = await rpcSignatures(name);
    if (signatures.length === 0) {
      throw Object.assign(new Error("Function not found: " + name), { code: "42883" });
    }
    const keys = Object.keys(payload);
    const chosen =
      signatures.find(
        (signature) =>
          signature.args.length === keys.length &&
          keys.every((key) => signature.args.includes(key)),
      ) ??
      signatures.find((signature) =>
        keys.every((key) => signature.args.includes(key)),
      ) ??
      signatures[0]!;
    const params: RestScalar[] = [];
    const named: string[] = [];
    for (const arg of chosen.args) {
      if (!Object.hasOwn(payload, arg)) continue;
      params.push(toSqlParam(payload[arg]));
      named.push(restIdentifier(arg) + " => $" + params.length);
    }
    const callSql = restIdentifier(name) + "(" + named.join(", ") + ")";
    if (chosen.set) {
      const result = await city.db.query("SELECT * FROM " + callSql, params);
      res.writeHead(200).end(jsonBody(result.rows));
      return;
    }
    const result = await city.db.query<{ result: unknown }>(
      "SELECT " + callSql + " AS result",
      params,
    );
    res.writeHead(200).end(jsonBody(result.rows[0]?.result ?? null));
  }

  const transport = createServer(async (req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.headers.apikey !== secret) return res.writeHead(403).end();
    try {
      const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const path = requestUrl.pathname;
      if (path.startsWith("/rest/v1/rpc/") && req.method === "POST") {
        const name = path.slice("/rest/v1/rpc/".length);
        return await handleRpc(res, name, await readRequestBody(req));
      }
      if (path.startsWith("/rest/v1/") && path !== "/rest/v1/") {
        const table = path.slice("/rest/v1/".length);
        if (!restTables.has(table)) return res.writeHead(404).end();
        if (req.method === "GET" || req.method === "HEAD") {
          return await handleRestSelect(req, res, table, requestUrl);
        }
        if (req.method === "POST") {
          return await handleRestInsert(
            req,
            res,
            table,
            requestUrl,
            await readRequestBody(req),
          );
        }
        if (req.method === "PATCH") {
          return await handleRestUpdate(
            req,
            res,
            table,
            requestUrl,
            await readRequestBody(req),
          );
        }
        if (req.method === "DELETE") {
          return await handleRestDelete(req, res, table, requestUrl);
        }
        return res.writeHead(405).end();
      }
      if (req.method === "GET" && path === "/auth/v1/user") {
        const auth = String(req.headers.authorization ?? "");
        const user =
          auth === "Bearer " + review
            ? city.reviewer
            : auth === "Bearer " + publish
              ? city.publisher
              : auth === "Bearer " + resident
                ? city.actor
                : null;
        if (!user) return res.writeHead(401).end();
        return res.end(
          JSON.stringify({
            id: user,
            email_confirmed_at: "2026-01-01",
            identities: [
              { provider: "google", identity_data: { email_verified: true } },
            ],
          }),
        );
      }
      return res.writeHead(403).end();
    } catch (error) {
      const failure = error as {
        code?: string;
        message?: string;
        detail?: string;
        hint?: string;
      };
      const status =
        failure.code === "23505" || failure.code === "23503"
          ? 409
          : failure.code === "42501"
            ? 403
            : failure.code === "P0002" || failure.code === "PGRST116"
              ? 404
              : 400;
      return res.writeHead(status).end(
        JSON.stringify({
          code: failure.code,
          message: failure.message ?? "Rejected",
          details: failure.detail ?? null,
          hint: failure.hint ?? null,
        }),
      );
    }
  });
  const bridge = await listen(transport);
  if(judge){
    process.env.NEXT_PUBLIC_SUPABASE_URL=url(bridge);
    process.env.SUPABASE_SERVICE_ROLE_KEY=secret;
    const {prepareClock}=await import("./judge-clock");
    await prepareClock(city);
  }
  if(verify){
    Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:url(bridge),SUPABASE_SERVICE_ROLE_KEY:secret,
      RESOLUTION_TRAINING:"local",RESOLUTION_ENABLED:"true"});
    try {
      const {verifyAgent}=await import("./verify-agent");
      await verifyAgent(city);
    } finally {
      transport.close();
      await city.db.close();
    }
    return;
  }
  const probe = createServer();
  const port = await listen(probe);
  probe.close();
  const child = spawn(
    process.execPath,
    dev
      ? [
          "node_modules/next/dist/bin/next",
          "dev",
          "Frontend",
          "--turbopack",
          "-H",
          host,
          "-p",
          String(port),
        ]
      : [standalone + "/server.js"],
    {
      windowsHide: true,
      stdio: "inherit",
      env: {
        ...process.env,
        ...features,
        PAPER_DEV: dev && !qa && !judge ? "1" : "0",
        ...(dev && (qa||judge) ? {NIVARAN_QA_BUILD:"main"} : {}),
        HOSTNAME: host,
        PORT: String(port),
        NEXT_PUBLIC_SUPABASE_URL: url(bridge),
        SUPABASE_SERVICE_ROLE_KEY: secret,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
        OFFICER_DEMO_TOKEN: "",
        GEMINI_API_KEY:
          !qa && process.env.PAPER_PROVIDERS === "1"
            ? process.env.GEMINI_API_KEY
            : "",
        SARVAM_API_KEY: speech ? process.env.SARVAM_API_KEY : "",
        LANGFUSE_SECRET_KEY: !qa && process.env.PAPER_PROVIDERS==="1" ? process.env.LANGFUSE_SECRET_KEY ?? "" : "",
        LANGFUSE_PUBLIC_KEY: !qa && process.env.PAPER_PROVIDERS==="1" ? process.env.LANGFUSE_PUBLIC_KEY ?? "" : "",
        RESOLUTION_ENABLED: "true",
        RESOLUTION_TRAINING: "local",
        RESOLUTION_MEMBERS: "[]",
        RESOLUTION_CODES: "{}",
        RESOLUTION_DEMO_ACCESS: key(),
        PAPER_PORTALS: "1", PAPER_BASE: String(base),
        SANITATION_JOBS_ENABLED: "false",
      },
    },
  );
  process.on("exit", () => child.kill());
  child.on("exit", () => process.exit(1));
  for (const signal of ["SIGTERM", "SIGINT"])
    process.once(signal, () => {
      void flushGatewayTelemetry().finally(() => process.exit(0));
    });
  for (let i = 0; i < 450; i++) {
    const probeResponse = await fetch(url(port), {
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (probeResponse) {
      await probeResponse.body?.cancel();
      if (probeResponse.ok) break;
      throw Error("Paper City failed to render: HTTP " + probeResponse.status);
    }
    if (i === 449) throw Error("Internal server unavailable after 90 seconds");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  function portal(role: string, external: number) {
    const citizen = role === "citizen";
    return createServer(async (req, res) => {
      const startedAt = performance.now();
      let forwarded = false;
      const requestPath = req.url?.split("?")[0] || "/";
      res.once("finish", () => {
        if (forwarded) return;
        recordGatewayRequest({
          role,
          method: req.method || "GET",
          route: telemetryRoute(requestPath),
          status: res.statusCode,
          durationMs: performance.now() - startedAt,
        });
      });
      try {
        if (
          (judge && req.headers.host!==host+":"+external) ||
          !isAllowedHost(req.headers.host, external) ||
          (req.headers.origin && req.headers.origin !== url(external))
        )
          return res.writeHead(403).end();
        const path = req.url!.split("?")[0]!;
        res.setHeader("Cache-Control", "private, no-store");
        if (citizen && path === "/training/news" && req.method === "GET")
          return res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify(city.edition));
        if (citizen && path === "/training/cases" && req.method === "GET") {
          const rows = await city.db.query<{ id: string }>(
            `select report id,stage,complaint_text title,category_id category,
            submission_date::text filed,c.department,due_at due,g.subcategory "categoryName",d.department_name "departmentName"
            from resolution_cases c join grievances g on g.grievance_id=c.report left join departments d on d.department_id=c.department
            where report=any($1::text[]) order by stage in ('NEEDS_INFO','RESPONSE') desc,submission_date desc,report desc`,
            [[...city.receipts.keys()]],
          );
          return res.writeHead(200, { "content-type": "application/json" }).end(
            JSON.stringify(
              rows.rows.map((row) => ({
                ...row,
                secret: city.receipts.get(row.id),
              })),
            ),
          );
        }
        if (citizen && path === "/training/features" && req.method === "GET")
          return res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify({ speech,analysis:!qa && process.env.PAPER_PROVIDERS==="1" && !!process.env.GEMINI_API_KEY }));
        if (
          citizen &&
          path === "/api/v1/intake/voice" &&
          req.method === "POST"
        ) {
          const mime = req.headers["content-type"] ?? "";
          if (
            !speech ||
            !mime.startsWith("multipart/form-data;") ||
            req.headers.origin !== url(external)
          )
            return res.writeHead(403).end();
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 6_000_000) return res.writeHead(413).end();
            chunks.push(chunk);
          }
          const voice = await fetch(url(port) + path, {
            method: "POST",
            headers: { "content-type": mime },
            body: Buffer.concat(chunks),
          });
          forwarded = true;
          return res
            .writeHead(voice.status, { "content-type": "application/json" })
            .end(await voice.text());
        }
        const headers = new Headers(); headers.set("x-paper-gateway","1");
        let body: string | undefined,
          op = "",
          receipt = "";
        const person = req.headers["x-training-person"];
        // A policy version activated during the demo can add departments.
        if (person) await city.ensureStaff();
        if (
          person &&
          (typeof person !== "string" ||
            !city.members.some((m) => m.role === role && m.person === person))
        )
          return res.writeHead(403).end();
        const session = person
          ? await city.sessionFor(role, person)
          : city.sessions.get(role);
        const communityStaff = role === "officer" || role === "admin";
        if (!citizen && path.startsWith("/training/") && session) {
          const result = await deskTool(city, role, session, path, req);
          return res
            .writeHead(result.status, { "content-type": "application/json" })
            .end(JSON.stringify(result.data));
        }
        if (
          (citizen || communityStaff) &&
          community.has(path) &&
          req.method === "POST"
        ) {
          if (!citizen) {
            if (
              !session ||
              !(
                role === "officer"
                  ? [
                      "village",
                      "citizen/account",
                      "issues",
                      "collective",
                      "discovery",
                      "intelligence",
                    ]
                  : ["village", "intelligence"]
              ).some((s) => path === "/api/v1/" + s)
            )
              return res.writeHead(403).end();
            const desk = await city.rpc(digest(session), "list", {
              filter: "all",
              offset: 0,
              limit: 1,
              search: "",
            });
            if (desk.person !== (role === "officer" ? "Mira" : "Dev"))
              return res.writeHead(403).end();
          }
          if (!req.headers["content-type"]?.startsWith("application/json"))
            return res.writeHead(415).end();
          body = "";
          req.setEncoding("utf8");
          for await (const part of req) {
            body += part;
            if (body.length > 2500000 /* account */) return res.writeHead(413).end();
          }
          headers.set("content-type", "application/json");
          headers.set(
            "authorization",
            "Bearer " +
              (citizen ? resident : role === "officer" ? review : publish),
          );
        } else if (
          citizen &&
          path === "/api/v1/open311/georeport/v2/requests" &&
          req.method === "POST"
        ) {
          if (!req.headers["content-type"]?.startsWith("application/json"))
            return res.writeHead(415).end();
          body = "";
          req.setEncoding("utf8");
          for await (const part of req) {
            body += part;
            if (body.length > 64 * 1024) return res.writeHead(413).end();
          }
          headers.set("content-type", "application/json");
          headers.set("authorization", "Bearer " + resident);
          const idem = req.headers["idempotency-key"];
          if (typeof idem === "string" && idem.trim())
            headers.set("idempotency-key", idem.trim().slice(0, 128));
        } else if (
          citizen &&
          /^\/api\/v1\/grievances\/GRV-\d{5,}\/questions$/.test(path) &&
          (req.method === "GET" || req.method === "POST")
        ) {
          headers.set("x-receipt-token", String(req.headers["x-receipt-token"] ?? ""));
          if (req.method === "POST") {
            body = "";
            req.setEncoding("utf8");
            for await (const part of req) {
              body += part;
              if (body.length > 4000) return res.writeHead(413).end();
            }
            headers.set("content-type", "application/json");
          }
        } else if (citizen && req.method === "POST" &&
          (path === "/api/v1/resolution/followup" || path === "/api/v1/resolution/escalation")) {
          body = "";
          req.setEncoding("utf8");
          for await (const part of req) {
            body += part;
            if (body.length > 500) return res.writeHead(413).end();
          }
          headers.set("content-type", "application/json");
          headers.set("x-receipt-token", String(req.headers["x-receipt-token"] ?? ""));
        } else if (
          req.method === "POST" &&
          ((role === "admin" && path === "/api/v1/resolution/policy") ||
            (communityStaff && path === "/api/v1/resolution/safety") ||
            ((communityStaff || role === "department") && path === "/api/v1/resolution/tasks") ||
            ((role === "officer" || role === "department") && path === "/api/v1/resolution/evidence") ||
            (role === "officer" && path === "/api/v1/resolution/followup") ||
            (role === "officer" && path === "/api/v1/resolution/hotspots") ||
            (role === "officer" && path === "/api/v1/resolution/duplicates") ||
            (role === "officer" && path === "/api/v1/resolution/escalation"))
        ) {
          body = "";
          req.setEncoding("utf8");
          for await (const part of req) {
            body += part;
            if (body.length > 1_700_000) return res.writeHead(413).end();
          }
          headers.set("content-type", "application/json");
          headers.set("cookie", "nivaran_desk=" + session);
        } else if (path === "/api/v1/resolution" && req.method === "POST") {
          if (!req.headers["content-type"]?.startsWith("application/json"))
            return res.writeHead(415).end();
          body = "";
          req.setEncoding("utf8");
          for await (const part of req) {
            body += part;
            if (body.length > 21000000) return res.writeHead(413).end();
          }
          op = JSON.parse(body).op;
          if (
            ["login", "logout", "switch"].includes(op) ||
            citizen !==
              ["track", "respond", "comparison", "demo_intake","community","interest","draft","subscribe"].includes(op)
          )
            return res.writeHead(403).end();
          headers.set("content-type", "application/json");
          if (citizen) {
            headers.set("authorization","Bearer "+resident);
            receipt = String(req.headers["x-receipt-token"] ?? "");
            headers.set("x-receipt-token", receipt);
            headers.set(
              "x-prior-receipt",
              String(req.headers["x-prior-receipt"] ?? ""),
            );
          } else headers.set("cookie", "nivaran_desk=" + session);
        } else if (
          req.method !== "GET" ||
          !(
            path === "/" ||
            (dev && /^\/_next\/static\/[\w./%+@\[\]()-]+$/.test(path)) ||
            (role === "admin" && path === "/api/v1/system/health") ||
            /^\/api\/v1\/open311\/georeport\/v2\/(?:services|requests(?:\/[0-9a-f-]{36})?)$/.test(path) ||
            /^\/(?:_next\/static|paper|fonts)\/[\w./%+-]+$/.test(path) ||
            (citizen
              ? /^\/my-cases(?:\/GRV-\d+)?$/.test(path)
              : path === "/resolution") ||
            /^\/(icon|apple-icon)$/.test(path)
          ) ||
          path.includes("..") ||
          /%2e/i.test(path)
        )
          return res.writeHead(404).end();
        if (req.headers.range && path === "/paper/journey.webm")
          headers.set("range", req.headers.range);
        const target = !citizen && path === "/" ? "/resolution" : req.url!;
        const response = await fetch(url(port) + target, {
          method: req.method,
          headers,
          body,
          redirect: "manual",
        });
        forwarded = true;
        const bytes = Buffer.from(await response.arrayBuffer());
        if (op === "list" && response.ok && !citizen) {
          const desk = JSON.parse(bytes.toString());
          if (desk.role !== role) return res.writeHead(403).end();
          await city.ensureStaff();
          desk.trainingPeople = city.members
            .filter((m) => m.role === role)
            .map((m) => m.person);
          return res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify(desk));
        }
        if (op === "demo_intake" && response.ok) {
          const { report } = JSON.parse(bytes.toString());
          const own = await city.db.query(
            "select 1 from grievances where grievance_id=$1 and receipt_hash=$2",
            [report, digest(receipt)],
          );
          if (own.rows.length) {
            const linked = await city.db.query(
              "insert into citizen_cases(grievance_id,citizen_id) select grievance_id,$2 from grievances where grievance_id=$1 and not sensitive and not identity_hiding on conflict do nothing returning grievance_id",
              [report, city.actor],
            );
            if (linked.rows.length) city.receipts.set(report, receipt);
          }
        }
        for (const h of [
          "accept-ranges",
          "content-range",
          "content-type",
          "content-security-policy",
          "x-content-type-options",
          "x-frame-options",
        ])
          if (response.headers.has(h))
            res.setHeader(h, response.headers.get(h)!);
        res.writeHead(response.status).end(bytes);
      } catch {
        res.writeHead(400).end();
      }
    });
  }

  async function start(action: string) {
    if (action === "reset") {
      const old = city;
      city = await seededCity(historyLimit);
      await activateTrainingPolicy(city, policyVersion);
      if (dev) await seedHotspotExamples(city.db);
      if(judge)await (await import("./judge-clock")).prepareClock(city);
      await old.db.close();
      return "Training data reset. Refresh tabs.";
    }
    if (action === "seed") return "Training database already seeded.";
    const links = [];
    for (const role of action === "all" ? roles : [action]) {
      if (!roles.includes(role)) throw Error("Unknown portal");
      const external = base + roles.indexOf(role);
      if (!running.has(role)) {
        const server = portal(role, external);
        if (dev)
          server.on("upgrade", (req, socket, head) => {
            if (
              !isAllowedHost(req.headers.host, external) ||
              req.headers.origin !== url(external) ||
              !["/_next/hmr", "/_next/webpack-hmr"].includes(
                req.url?.split("?")[0] ?? "",
              )
            )
              return socket.destroy();
            const upstream = request({
              hostname: host,
              port,
              path: req.url,
              headers: {
                connection: "Upgrade",
                upgrade: "websocket",
                origin: url(port),
                "sec-websocket-key": req.headers["sec-websocket-key"]!,
                "sec-websocket-version": "13",
              },
            });
            upstream
              .on("upgrade", (response, peer, extra) => {
                socket.write(
                  "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: " +
                    response.headers["sec-websocket-accept"] +
                    "\r\n\r\n",
                );
                if (head.length) peer.write(head);
                if (extra.length) socket.write(extra);
                socket
                  .on("error", () => peer.destroy())
                  .on("close", () => peer.destroy());
                peer
                  .on("error", () => socket.destroy())
                  .on("close", () => socket.destroy());
                peer.pipe(socket).pipe(peer);
              })
              .on("error", () => socket.destroy())
              .on("response", () => socket.destroy())
              .end();
          });
        await listen(server, external);
        running.set(role, server);
      }
      links.push(role + " " + url(external));
      if (process.env.PAPER_NO_OPEN !== "1") {
        const browser =
          process.platform === "win32"
            ? "explorer.exe"
            : process.platform === "darwin"
              ? "open"
              : "xdg-open";
        spawn(browser, [url(external)], {
          windowsHide: true,
          stdio: "ignore",
        }).on("error", () => {});
      }
    }
    return links.join("\n");
  }
  console.log(await start(command));
  ready = true;
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
