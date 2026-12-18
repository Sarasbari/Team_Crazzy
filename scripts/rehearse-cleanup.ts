import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp } from "node:fs/promises";
import { existsSync } from "node:fs";
import { categories, rehearsal } from "../tests/integration/cleanup-fixture";
import { runGeminiCall1 } from "../src/lib/ai/gemini";
import { dispatchCleanup } from "../src/lib/services/cleanup-jobs";

// Disposable loopback-only PostgreSQL transport for the production Next build.
// No URL, credentials, SQL or target database accepted from the user.
async function main() {
  const dist = process.env.NIVARAN_QA_BUILD === "true" || !existsSync(".next/standalone/server.js") ? ".next/site" : ".next";
  await cp(dist + "/static", dist + "/standalone/" + dist + "/static", { recursive: true });
  const live = process.argv.includes("--live-classification");
  const { db, scope, call } = await rehearsal(
    live
      ? async (text) => {
          const { output } = await runGeminiCall1({
            normalizedText: text,
            categories,
            talukaHint: "Nanded",
            localityHint: "Vazirabad",
          });
          const match = categories.find((c) => c.category_id === output.category_id);
          if (!match || output.sensitive_signals.length || output.confidence < 0.7)
            throw Error("Review required");
          return match;
        }
      : undefined,
  );
  const secret = randomUUID();
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (
      req.method !== "POST" ||
      req.url !== "/rest/v1/rpc/cleanup_api" ||
      req.headers.apikey !== secret
    ) {
      res.writeHead(403).end("{}");
      return;
    }
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      if (body.p_scope !== scope) {
        res.writeHead(403).end("{}");
        return;
      }
      res.end(JSON.stringify(await call(body.p_op, body.p_data)));
    } catch (error) {
      res
        .writeHead(400)
        .end(
          JSON.stringify({ code: (error as { code: string }).code, message: "Cleanup rejected" }),
        );
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("Could not bind rehearsal transport");
  const port = Number(process.env.CLEANUP_PORT ?? 3467);
  const token = process.env.CLEANUP_REHEARSAL_TOKEN || randomUUID();
  const child = spawn(process.execPath, [dist + "/standalone/server.js"], {
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      SANITATION_DEMO_SCOPE: scope,
      SANITATION_JOBS_ENABLED: "true",
      SANITATION_CLASSIFIER: live ? "live" : "fixture",
      OFFICER_DEMO_TOKEN: token,
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:" + addr.port,
      SUPABASE_SERVICE_ROLE_KEY: secret,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      GEMINI_API_KEY: "",
      SARVAM_API_KEY: "",
      LANGFUSE_SECRET_KEY: "",
      LANGFUSE_PUBLIC_KEY: "",
      LANGFUSE_BASEURL: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  console.log("Isolated rehearsal · http://127.0.0.1:" + port + "/cleanup-demo");
  if (!process.env.CLEANUP_REHEARSAL_TOKEN)
    console.log("Temporary local sign-in code (expires on exit):", token);
  const timer = setInterval(
    () => void dispatchCleanup(call).catch(() => console.warn("Dispatch held for review")),
    5000,
  );
  const stop = () => child.kill();
  if (process.env.CLEANUP_REHEARSAL_TOKEN) {
    process.stdin.once("end", stop);
    process.stdin.resume();
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const [code] = await once(child, "exit");
  clearInterval(timer);
  server.close();
  await db.close();
  process.exitCode = code ?? 0;
}
main().catch(() => {
  console.error(
    "Rehearsal stopped. Check build, migrations and any live classification results. No classification override applied.",
  );
  process.exit(1);
});
