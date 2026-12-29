/**
 * The unfinished report and the report waiting to be sent, kept on this device.
 * Encrypted with a key the browser will use but not hand out. Protected reports never get here.
 */
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";

const DATABASE = "nivaran-outbox";
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const SENSITIVE_CATEGORIES = new Set(["C010", "C017", "C018", "C026", "C030"]);

export type OutboxKind = "draft" | "pending";

/** A report that must not be left on a phone that others may use. */
export function isPrivateReport(text: string, options: { protect?: boolean; category?: string } = {}): boolean {
  return (
    !!options.protect ||
    SENSITIVE_CATEGORIES.has(options.category ?? "") ||
    runPreLlmSafetyScreen(text).pre_screen_sensitive
  );
}

/**
 * Whether sending again could work. A lost connection, a busy or failing server and
 * an expired sign-in can; a report the server refused cannot.
 */
export function isRetryable(error: unknown): boolean {
  const status = error instanceof Error ? Number(error.message) : NaN;
  if (!Number.isInteger(status)) return true;
  return status >= 500 || [401, 408, 429].includes(status);
}

interface Sealed {
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
  saved: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("keys");
      request.result.createObjectStore("items");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  store: "keys" | "items",
  mode: IDBTransactionMode,
  operation: (table: IDBObjectStore) => IDBRequest,
): Promise<T | undefined> {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(store, mode);
      const request = operation(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result as T | undefined);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

async function deviceKey(): Promise<CryptoKey> {
  const existing = await run<CryptoKey>("keys", "readonly", (table) => table.get("device"));
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  try {
    await run("keys", "readwrite", (table) => table.add(key, "device"));
    return key;
  } catch {
    // Another tab made the key first.
    const stored = await run<CryptoKey>("keys", "readonly", (table) => table.get("device"));
    if (!stored) throw Error("Device storage unavailable");
    return stored;
  }
}

const itemKey = (kind: OutboxKind, scope: string) => `${kind}:${scope}`;

export async function saveItem(kind: OutboxKind, scope: string, value: unknown): Promise<void> {
  const id = itemKey(kind, scope);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(id) },
    await deviceKey(),
    new TextEncoder().encode(JSON.stringify(value)),
  );
  const sealed: Sealed = { iv, data, saved: Date.now() };
  await run("items", "readwrite", (table) => table.put(sealed, id));
}

export async function removeItem(kind: OutboxKind, scope: string): Promise<void> {
  await run("items", "readwrite", (table) => table.delete(itemKey(kind, scope)));
}

export async function readItem<T>(kind: OutboxKind, scope: string): Promise<T | null> {
  const id = itemKey(kind, scope);
  const sealed = await run<Sealed>("items", "readonly", (table) => table.get(id));
  if (!sealed) return null;
  if (Date.now() - sealed.saved > KEEP_MS) {
    await removeItem(kind, scope);
    return null;
  }
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: sealed.iv, additionalData: new TextEncoder().encode(id) },
      await deviceKey(),
      sealed.data,
    );
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    await removeItem(kind, scope);
    return null;
  }
}
