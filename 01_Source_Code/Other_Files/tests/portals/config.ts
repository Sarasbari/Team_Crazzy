import http, { type IncomingHttpHeaders } from "node:http";

export const PORTAL_HOST = "127.0.0.1";
export const PORTAL_ROLES = ["citizen", "officer", "department", "worker", "admin"] as const;
export type PortalRole = (typeof PORTAL_ROLES)[number];

export const PORTAL_OFFSETS: Record<PortalRole, number> = {
  citizen: 0,
  officer: 1,
  department: 2,
  worker: 3,
  admin: 4,
};

/** Default dev range, shifted dev range, and QA range. */
export const DEFAULT_PORTAL_BASES = [3000, 3100, 3600] as const;

export function portalPort(base: number, role: PortalRole) {
  return base + PORTAL_OFFSETS[role];
}

export function portalOrigin(base: number, role: PortalRole) {
  return `http://${PORTAL_HOST}:${portalPort(base, role)}`;
}

export type PortalRequestOptions = {
  method?: "GET" | "POST" | "HEAD" | "DELETE";
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
};

export type PortalResponse = {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  text: string;
  durationMs: number;
  json: <T = unknown>() => T;
};

export function requestPortal(
  port: number,
  path: string,
  options: PortalRequestOptions = {},
): Promise<PortalResponse> {
  return new Promise((resolve, reject) => {
    const method = options.method ?? "GET";
    const headers: Record<string, string | number> = {
      accept: "*/*",
      "user-agent": "NivaranOS-portal-smoke/1.0",
      ...options.headers,
    };
    let payload: Buffer | undefined;
    if (options.body !== undefined) {
      payload = Buffer.isBuffer(options.body) ? options.body : Buffer.from(options.body);
      if (!Object.keys(headers).some((name) => name.toLowerCase() === "content-length")) {
        headers["content-length"] = payload.length;
      }
    }
    const startedAt = Date.now();
    const req = http.request(
      {
        hostname: PORTAL_HOST,
        port,
        path,
        method,
        headers,
        timeout: options.timeoutMs ?? 30_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const body = Buffer.concat(chunks);
          const text = body.toString("utf8");
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body,
            text,
            durationMs: Date.now() - startedAt,
            json: <T = unknown>() => JSON.parse(text) as T,
          });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error(`Timed out after ${options.timeoutMs ?? 30_000}ms: ${method} ${path}`));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function allRolesRespond(base: number, timeoutMs: number) {
  const responses = await Promise.all(
    PORTAL_ROLES.map(async (role) => {
      try {
        const res = await requestPortal(portalPort(base, role), "/", { timeoutMs });
        return res.status === 200 && res.text.includes("Nivaran");
      } catch {
        return false;
      }
    }),
  );
  return responses.every(Boolean);
}

export async function detectPortalBase(): Promise<{ base: number; source: "env" | "probe" }> {
  const configured = process.env.PORTAL_BASE?.trim();
  if (configured) {
    const base = Number(configured);
    if (!Number.isInteger(base) || base < 1) {
      throw new Error(`PORTAL_BASE must be a port number, got "${configured}"`);
    }
    if (!(await allRolesRespond(base, 30_000))) {
      throw new Error(
        `PORTAL_BASE=${base} did not respond on all five role ports ` +
          `(${PORTAL_ROLES.map((role) => `${role}=${portalPort(base, role)}`).join(", ")}). ` +
          "Start the portals or unset PORTAL_BASE to auto-detect.",
      );
    }
    return { base, source: "env" };
  }
  for (const base of DEFAULT_PORTAL_BASES) {
    if (await allRolesRespond(base, 10_000)) return { base, source: "probe" };
  }
  throw new Error(
    "No running Paper City portals found on 3000-3004, 3100-3104 or 3600-3604. " +
      "Start them with `PAPER_NO_OPEN=1 npm run dev`, or run the QA build with " +
      "`PAPER_QA=1 PAPER_NO_OPEN=1 npm run demo:all` and set PORTAL_BASE.",
  );
}
