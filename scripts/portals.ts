import { deskTool } from "./portal-tools";
import { request, createServer, type Server } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { connect } from "node:net";
import { cp, stat, readdir } from "node:fs/promises";
import { key, seededCity } from "./seed-city";
import { digest } from "../src/lib/auth/receipt";
import {
  ensureGatewayTelemetry,
  flushGatewayTelemetry,
  recordGatewayRequest,
} from "../src/lib/telemetry/gateway";

const host = "127.0.0.1";
const roles = ["citizen", "officer", "department", "worker", "admin"];
const command = process.argv[2] ?? "all";
const qa = process.env.PAPER_QA === "1";
const dev = process.argv.includes("--dev");
let base = qa ? 3600 : 3000;
const devControl = qa ? 3597 : 3497;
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
const dist = qa ? ".next/staff" : ".next/site";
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
const procedures = new Map(
  [
    "citizen_account",
    "publication_review",
    "discovery",
    "collective",
    "village_board",
    "civic_intelligence",
  ].map((name) => ["/rest/v1/rpc/" + name, name]),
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
]);
function telemetryRoute(path: string): string {
  if (gatewayRoutes.has(path)) return path;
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
  const stamp = await stat(dist + "/standalone/server.js").catch(() => null);
  const inputs = [
    "package.json",
    "next.config.ts",
    "scripts/portals.ts",
    ...(await readdir("src", { recursive: true })).map((p) => "src/" + p),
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
    ["node_modules/next/dist/bin/next", "build", "--webpack"],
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
  ensureGatewayTelemetry();
  const controls =
    !dev && ["seed", "reset"].includes(command)
      ? [devControl, control]
      : [control];
  for (const coordinator of controls) {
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
  await listen(gateway, control);
  if (dev && !(await available(base))) {
    base += 100;
    if (!(await available(base)))
      throw Error(
        "Both five-port ranges are occupied. Stop a previous portal launcher.",
      );
    console.log("Default ports in use. Starting the five portals from " + base);
  }
  if (!dev) {
    await build();
    await cp(dist + "/static", dist + "/standalone/" + dist + "/static", {
      recursive: true,
    });
    await cp("public", dist + "/standalone/public", { recursive: true });
  }
  let city = await seededCity();
  const secret = key(),
    resident = key(),
    review = key(),
    publish = key();
  const transport = createServer(async (req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.headers.apikey !== secret) return res.writeHead(403).end();
    if (
      req.method === "GET" &&
      req.url === "/auth/v1/user" &&
      [resident, review, publish].some(
        (k) => req.headers.authorization === "Bearer " + k,
      )
    )
      return res.end(
        JSON.stringify({
          id:
            req.headers.authorization === "Bearer " + review
              ? city.reviewer
              : req.headers.authorization === "Bearer " + publish
                ? city.publisher
                : city.actor,
          email_confirmed_at: "2026-01-01",
          identities: [
            { provider: "google", identity_data: { email_verified: true } },
          ],
        }),
      );
    if (
      req.method === "HEAD" &&
      req.url === "/rest/v1/departments?select=department_id"
    ) {
      const count = await city.db.query(
        "select count(*) as n from departments",
      );
      return res
        .writeHead(200, {
          "content-range": "*/" + (count.rows[0] as { n: number }).n,
        })
        .end();
    }
    const procedure = procedures.get(req.url ?? "");
    if (
      (!procedure && req.url !== "/rest/v1/rpc/resolution_workspace") ||
      req.method !== "POST"
    )
      return res.writeHead(403).end();
    try {
      let raw = "";
      for await (const part of req) raw += part;
      const { p_auth, p_op, p_input, p_actor } = JSON.parse(raw);
      if (procedure) {
        if (![city.actor, city.reviewer, city.publisher].includes(p_actor))
          return res.writeHead(403).end();
        const query = await city.db.query<{ result: unknown }>(
          `select ${procedure}($1,$2) result`,
          [p_actor, JSON.stringify(p_input)],
        );
        return res.end(JSON.stringify(query.rows[0]!.result));
      }
      res.end(JSON.stringify(await city.rpc(p_auth, p_op, p_input)));
    } catch (e) {
      res.writeHead(400).end(
        JSON.stringify({
          message: "Rejected",
          code: (e as { code: string }).code,
        }),
      );
    }
  });
  const bridge = await listen(transport);
  const probe = createServer();
  const port = await listen(probe);
  probe.close();
  const child = spawn(
    process.execPath,
    dev
      ? [
          "node_modules/next/dist/bin/next",
          "dev",
          "--turbopack",
          "-H",
          host,
          "-p",
          String(port),
        ]
      : [dist + "/standalone/server.js"],
    {
      windowsHide: true,
      stdio: "inherit",
      env: {
        ...process.env,
        ...features,
        PAPER_DEV: dev ? "1" : "0",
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
        LANGFUSE_SECRET_KEY: "",
        LANGFUSE_PUBLIC_KEY: "",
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
          req.headers.host !== host + ":" + external ||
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
            .end(JSON.stringify({ speech }));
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
              ["track", "respond", "comparison", "demo_intake","community","interest"].includes(op)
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
          } else headers.set("cookie", "nivaran_staff=" + session);
        } else if (
          req.method !== "GET" ||
          !(
            path === "/" ||
            (dev && /^\/_next\/static\/[\w./%+@\[\]()-]+$/.test(path)) ||
            (role === "admin" && path === "/api/v1/system/health") ||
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
      city = await seededCity();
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
              req.headers.host !== host + ":" + external ||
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
