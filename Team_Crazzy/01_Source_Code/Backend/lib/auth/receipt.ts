import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function newReceipt(request: Request) {
  const supplied = request.headers.get("x-receipt-token");
  return supplied && /^[a-f0-9]{64}$/.test(supplied)
    ? supplied
    : randomBytes(32).toString("hex");
}

export function ownsReceipt(request: Request, hash: unknown) {
  const token = request.headers.get("x-receipt-token");
  return (
    !!token &&
    typeof hash === "string" &&
    /^[a-f0-9]{64}$/.test(hash) &&
    timingSafeEqual(Buffer.from(digest(token)), Buffer.from(hash))
  );
}
