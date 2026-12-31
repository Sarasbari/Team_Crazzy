/**
 * The program on the phone line: Exotel opens a WebSocket here for each call.
 * It is also the only public door to this laptop. Besides the call socket it
 * serves the web call page, and passes the WhatsApp webhook on to the web app.
 * Nothing else gets through.
 */
import { createHmac } from "node:crypto";
import { createServer, request as forward, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WebSocketServer } from "ws";

import { logEvent } from "@/lib/observability/logger";
import type { PageHandler } from "./call-page";
import { voiceStream, type StreamDeps } from "./voice-stream";
import { sameSecret, type Env } from "./whatsapp";

const WEBHOOK = "/api/v1/whatsapp/webhook";
/** All that the webhook needs; anything else a stranger sends is dropped. */
const FORWARDED = ["content-type", "content-length", "user-agent", "x-hub-signature-256"];
const APP_TIMEOUT_MS = 65_000;
const MAX_MESSAGE_BYTES = 64 * 1024;
const START_TIMEOUT_MS = 10_000;
const MIN_SECRET = 32;

/** The password on the call socket. Derived from the bot key unless one is set. */
export function voiceSecret(env: Env): string {
  const set = env.VOICE_STREAM_SECRET?.trim();
  if (set) {
    if (set.length < MIN_SECRET) throw new Error(`VOICE_STREAM_SECRET must be at least ${MIN_SECRET} characters`);
    return set;
  }
  const key = env.BOT_RECEIPT_KEY ?? "";
  if (key.length < MIN_SECRET) throw new Error("BOT_RECEIPT_KEY is not set");
  return createHmac("sha256", key).update("voice-stream").digest("base64url");
}

export interface Tunnel {
  public_url?: string;
  config?: { addr?: string };
}

/** The address to paste into Exotel, from what ngrok reports it is serving. */
export function callUrl(tunnels: Tunnel[], port: number, secret: string): string | null {
  const host = tunnels.find((t) => t.config?.addr?.endsWith(`:${port}`) && t.public_url?.startsWith("https://"))
    ?.public_url?.slice("https://".length);
  return host ? `wss://${host}/voice/${secret}` : null;
}

const pathOf = (request: IncomingMessage) => (request.url ?? "").split("?", 1)[0]!;

/** Accepts the secret as the last part of the path, or as the Basic password. */
function authorised(request: IncomingMessage, secret: string): boolean {
  const path = pathOf(request);
  if (path.startsWith("/voice/")) return sameSecret(path.slice("/voice/".length), secret);
  if (path !== "/voice") return false;
  const basic = /^Basic\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1] ?? "";
  const given = Buffer.from(basic, "base64").toString("utf8");
  return sameSecret(given.slice(given.indexOf(":") + 1), secret);
}

function passOn(incoming: IncomingMessage, outgoing: ServerResponse, port: number): void {
  if (pathOf(incoming) !== WEBHOOK || !["GET", "POST"].includes(incoming.method ?? "")) {
    outgoing.writeHead(404).end();
    return;
  }
  const headers = Object.fromEntries(FORWARDED.flatMap((name) =>
    incoming.headers[name] ? [[name, incoming.headers[name]]] : []));
  const upstream = forward(
    { host: "127.0.0.1", port, method: incoming.method, path: incoming.url, headers },
    (answer) => {
      outgoing.writeHead(answer.statusCode ?? 502, { "content-type": answer.headers["content-type"] ?? "text/plain" });
      answer.pipe(outgoing);
    },
  );
  upstream.setTimeout(APP_TIMEOUT_MS, () => upstream.destroy(new Error("timeout")));
  upstream.on("error", (error) => {
    logEvent("warn", "call.forward.failed", { error: error.message });
    if (!outgoing.headersSent) outgoing.writeHead(502);
    outgoing.end();
  });
  incoming.pipe(upstream);
}

export interface VoiceServerOptions {
  secret: string;
  /** Where the web app listens on this laptop. */
  upstreamPort: number;
  stream: StreamDeps;
  /** The web call page, when it is to be served. */
  page?: PageHandler;
}

export function createVoiceServer({ secret, upstreamPort, stream, page }: VoiceServerOptions): Server {
  const server = createServer((request, response) => {
    if (!page?.(request, response)) passOn(request, response, upstreamPort);
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  server.on("upgrade", (request, socket, head) => {
    socket.on("error", () => socket.destroy());
    if (!authorised(request, secret)) {
      logEvent("warn", "call.socket.refused", {});
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, socket, head, (line) => {
      const call = voiceStream({ send: (data) => line.send(data), close: () => line.close() }, stream);
      const waiting = setTimeout(() => {
        if (!call.started()) line.close();
      }, START_TIMEOUT_MS);
      waiting.unref();
      line.on("message", (data) => void call.receive(String(data)));
      line.on("close", () => {
        clearTimeout(waiting);
        call.closed();
      });
      line.on("error", () => line.terminate());
    });
  });
  return server;
}
