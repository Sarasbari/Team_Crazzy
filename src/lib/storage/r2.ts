/**
 * Private Cloudflare R2 storage adapter (pure Web Crypto AWS SigV4 presigner).
 *
 * Zero `@aws-sdk/client-s3` dependency so it runs cleanly inside Cloudflare Workers
 * (`workerd`) under the 64 MiB bundle limit. Feature-gated behind NIVARAN_R2_ENABLED=true.
 */

export type MediaPurpose =
  | "citizen_site"
  | "citizen_voice"
  | "worker_before"
  | "worker_after"
  | "dispute"
  | "avatar"
  | "collective"
  | "clip";

const ALLOWED_TYPES: Record<MediaPurpose, readonly string[]> = {
  citizen_site: ["image/jpeg", "image/png", "image/webp"],
  worker_before: ["image/jpeg", "image/png", "image/webp"],
  worker_after: ["image/jpeg", "image/png", "image/webp"],
  dispute: ["image/jpeg", "image/png", "image/webp"],
  avatar: ["image/jpeg", "image/png", "image/webp"],
  collective: ["image/jpeg", "image/png", "image/webp"],
  citizen_voice: ["audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav"],
  clip: ["video/webm", "video/mp4"],
};

const MAX_BYTES: Record<MediaPurpose, number> = {
  citizen_site: 12 * 1024 * 1024,
  worker_before: 12 * 1024 * 1024,
  worker_after: 12 * 1024 * 1024,
  dispute: 12 * 1024 * 1024,
  avatar: 2 * 1024 * 1024,
  collective: 5 * 1024 * 1024,
  citizen_voice: 15 * 1024 * 1024,
  clip: 25 * 1024 * 1024,
};

export function isR2Enabled(): boolean {
  return process.env.NIVARAN_R2_ENABLED === "true";
}

export function validateUploadSpec(params: {
  purpose: MediaPurpose;
  contentType: string;
  byteSize: number;
}): { ok: true } | { ok: false; reason: string } {
  const allowed = ALLOWED_TYPES[params.purpose];
  if (!allowed.includes(params.contentType)) {
    return { ok: false, reason: `Unsupported media type ${params.contentType} for ${params.purpose}` };
  }
  const max = MAX_BYTES[params.purpose];
  if (!Number.isFinite(params.byteSize) || params.byteSize <= 0 || params.byteSize > max) {
    return { ok: false, reason: `Upload size must be between 1 and ${max} bytes` };
  }
  return { ok: true };
}

/**
 * Generates server-owned storage keys only; never accepts client-supplied paths.
 */
export function buildServerObjectKey(params: {
  stage: "quarantine" | "sanitized";
  purpose: MediaPurpose;
  scopeId: string;
  extension: string;
}): string {
  const safeScope = params.scopeId.replace(/[^A-Za-z0-9_-]/g, "");
  const safeExt = params.extension.replace(/[^a-z0-9]/gi, "").toLowerCase() || "bin";
  return `${params.stage}/${params.purpose}/${safeScope}/${crypto.randomUUID()}.${safeExt}`;
}

export function verifyImageMagicBytes(bytes: Uint8Array, claimedType: string): boolean {
  if (bytes.length < 12) return false;
  if (claimedType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (claimedType === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (claimedType === "image/webp") {
    const riff = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
    const webp = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
    return riff === "RIFF" && webp === "WEBP";
  }
  return false;
}

async function hmacSha256(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const keyBytes = key instanceof Uint8Array ? key : new Uint8Array(key);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
}

async function sha256Hex(data: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export function getR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET_NAME?.trim() || "nivaran-private";
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

export async function createPresignedR2Url(params: {
  method: "PUT" | "GET" | "DELETE";
  objectKey: string;
  expiresSeconds?: number;
  contentType?: string;
  config?: R2Config;
  now?: Date;
}): Promise<string> {
  const cfg = params.config ?? getR2Config();
  if (!cfg) {
    throw new Error("R2 storage credentials are not configured.");
  }
  const expires = Math.max(30, Math.min(params.expiresSeconds ?? 120, 600));
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = "auto";
  const service = "s3";
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const cleanKey = params.objectKey.replace(/^\/+/, "");
  const canonicalUri = `/${cfg.bucket}/${cleanKey.split("/").map(encodeURIComponent).join("/")}`;
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  const signedHeaders = params.contentType ? "content-type;host" : "host";
  const query = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${cfg.accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expires),
    "X-Amz-SignedHeaders": signedHeaders,
  });
  query.sort();

  const canonicalHeaders = params.contentType
    ? `content-type:${params.contentType}\nhost:${host}\n`
    : `host:${host}\n`;
  const canonicalRequest = [
    params.method,
    canonicalUri,
    query.toString(),
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = await hmacSha256(new TextEncoder().encode(`AWS4${cfg.secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, "aws4_request");
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  query.set("X-Amz-Signature", signature);
  return `https://${host}${canonicalUri}?${query.toString()}`;
}
