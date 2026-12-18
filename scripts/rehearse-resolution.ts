import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { cp } from "node:fs/promises";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolutionFixture } from "../tests/integration/resolution-fixture";

async function main() {
  const dist =
    process.env.NIVARAN_QA_BUILD === "true" || !existsSync(".next/standalone/server.js")
      ? ".next/site"
      : ".next";
  await cp(dist + "/static", dist + "/standalone/" + dist + "/static", { recursive: true });
  await cp("public/paper",dist+"/standalone/public/paper",{recursive:true});
  const { db, rpc, members, codes } = await resolutionFixture();
  const secret = randomUUID();
  const transport = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (
      req.method !== "POST" ||
      req.headers.apikey !== secret ||
      req.url !== "/rest/v1/rpc/resolution_api"
    ) {
      res.writeHead(403).end("{}");
      return;
    }
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { p_auth, p_op, p_input } = JSON.parse(raw);
      res.end(JSON.stringify(await rpc(p_auth, p_op, p_input)));
    } catch (e) {
      const { code } = e as { code: string };
      console.warn("Resolution request rejected", code);
      res.writeHead(400).end(JSON.stringify({ code, message: "Rejected" }));
    }
  });
  transport.listen(0, "127.0.0.1");
  await once(transport, "listening");
  const addr = transport.address();
  if (!addr || typeof addr === "string") throw Error();
  const port = String(Number(process.env.RESOLUTION_PORT ?? 3477));
  const child = spawn(process.execPath, [dist + "/standalone/server.js"], {
    windowsHide: true,
    stdio: "inherit",
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      PORT: port,
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:" + addr.port,
      SUPABASE_SERVICE_ROLE_KEY: secret,
      OFFICER_DEMO_TOKEN: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      LANGFUSE_SECRET_KEY: "",
      LANGFUSE_PUBLIC_KEY: "",
      SARVAM_API_KEY: "",
      GEMINI_API_KEY: "",
      SANITATION_JOBS_ENABLED: "false",
      RESOLUTION_ENABLED: "true",
      RESOLUTION_TRAINING: "local",
      RESOLUTION_MEMBERS: JSON.stringify(members),
      RESOLUTION_CODES: JSON.stringify(codes),
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  console.log("Disposable five-role training · http://127.0.0.1:" + port + "/resolution");
  const stop = () => child.kill();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  if (process.env.RESOLUTION_TEST === "1") {
    process.stdin.once("end", stop);
    process.stdin.resume();
  }
  const [code] = await once(child, "exit");
  transport.close();
  await db.close();
  process.exitCode = code ?? 0;
}
main().catch(() => {
  console.error("Build the app and check the migrations first.");
  process.exit(1);
});
