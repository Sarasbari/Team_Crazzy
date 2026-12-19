"use client";
import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import type { Copy } from "./model";
import type { Proof } from "./site";

export type DraftData = {
  text: string;
  category: string;
  proof?: Proof;
  taluka?: string;
  locality?: string;
  protect?: boolean;
};
type Envelope = { salt: Uint8Array<ArrayBuffer>; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
const encode = (s: string) => new TextEncoder().encode(s);
async function derive(pin: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey("raw", encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
    key,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
async function store(id: string, value?: Envelope | null) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("nivaran-private-drafts", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("drafts");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<Envelope | undefined>((resolve, reject) => {
      const tx = db.transaction("drafts", value === undefined ? "readonly" : "readwrite");
      const table = tx.objectStore("drafts");
      const req = value === null ? table.delete(id) : value ? table.put(value, id) : table.get(id);
      tx.oncomplete = () => resolve(value === undefined ? req.result : undefined);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export function Vault<T>({
  scope,
  data,
  restore,
  t,
}: {
  scope: string;
  data: T;
  restore: (value: T) => void;
  t: Copy;
}) {
  const [pin, setPin] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function run(action: "save" | "open" | "delete") {
    if (busy) return;
    const failure = t(
      "Check the PIN and browser storage.",
      "पिन और स्टोरेज जाँचें।",
      "पिन व साठवण तपासा.",
    );
    setBusy(true);
    setMessage("");
    try {
      const old = await store(scope);
      if (old) {
        const plain = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: old.iv, additionalData: encode(scope) },
          await derive(pin, old.salt),
          old.data,
        );
        if (action === "open") {
          if (
            !confirm(
              t("Replace current entries with this draft?", "ड्राफ्ट खोलें?", "मसुदा उघडायचा?"),
            )
          )
            return;
          restore(JSON.parse(new TextDecoder().decode(plain)));
          setMessage(
            t(
              "Review your draft before sending.",
              "भेजने से पहले जाँचें।",
              "पाठवण्यापूर्वी तपासा.",
            ),
          );
          return;
        }
        if (
          !confirm(
            action === "delete"
              ? t("Delete this draft?", "ड्राफ्ट हटाएँ?", "मसुदा हटवायचा?")
              : t("Replace saved draft?", "ड्राफ्ट बदलें?", "मसुदा बदलायचा?"),
          )
        )
          return;
      } else if (action !== "save") {
        setMessage(t("No draft here.", "ड्राफ्ट नहीं मिला।", "मसुदा नाही."));
        return;
      }
      if (action === "delete") {
        await store(scope, null);
        setMessage(t("Deleted", "हटाया", "हटवला"));
        return;
      }
      const salt = crypto.getRandomValues(new Uint8Array(16)),
        iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: encode(scope) },
        await derive(pin, salt),
        encode(JSON.stringify(data)),
      );
      await store(scope, { salt, iv, data: encrypted });
      setMessage(
        t(
          "Encrypted draft saved on this device.",
          "ड्राफ्ट इस डिवाइस पर सुरक्षित है।",
          "मसुदा या उपकरणावर सुरक्षित आहे.",
        ),
      );
    } catch {
      setMessage(failure);
    } finally {
      setBusy(false);
      setPin("");
    }
  }
  return (
    <details className="rv-vault">
      <summary>
        <LockKeyhole size={16} /> {t("Offline draft", "ऑफ़लाइन ड्राफ्ट", "ऑफलाइन मसुदा")}
      </summary>
      <p>
        {t(
          "One encrypted draft here, including photos. Use 8–16 digits. No PIN recovery or automatic upload. Delete after sending.",
          "फ़ोटो सहित एक ड्राफ्ट। 8–16 अंक। पिन वापस नहीं मिलेगा। भेजने के बाद हटाएँ।",
          "फोटोसह एक मसुदा. ८–१६ अंक. पिन परत मिळणार नाही. पाठवल्यावर हटवा.",
        )}
      </p>
      <label>
        PIN
        <input
          type="password"
          value={pin}
          autoComplete="off"
          maxLength={16}
          inputMode="numeric"
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          onChange={(e) => setPin(e.target.value)}
        />
      </label>
      <div className="rv-flex">
        {(["save", "open", "delete"] as const).map((a, i) => (
          <button
            key={a}
            type="button"
            disabled={busy || !/^\d{8,16}$/.test(pin)}
            onClick={() => run(a)}
          >
            {
              [
                t("Save draft", "सहेजें", "जतन करा"),
                t("Unlock", "खोलें", "उघडा"),
                t("Delete", "हटाएँ", "हटवा"),
              ][i]
            }
          </button>
        ))}
      </div>
      <p role="status">{message}</p>
    </details>
  );
}
