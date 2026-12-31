"use client";
import { useState,useEffect } from "react";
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
  const [available,setAvailable]=useState("");
  useEffect(()=>{
    let active=true;
    store(scope).then(value=>{if(active&&value)setAvailable(scope)}).catch(()=>{});
    return ()=>{active=false};
  },[scope]);
  if(!available||available!==scope)return null;
  async function run(action:"open"|"delete"){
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
              t("Restore this draft and remove the saved copy from this device?", "ड्राफ्ट खोलें?", "मसुदा उघडायचा?"),
            )
          )
            return;
          restore(JSON.parse(new TextDecoder().decode(plain)));
        } else if(!confirm(t("Delete saved draft?","ड्राफ्ट हटाएँ?","मसुदा हटवायचा?")))return;
        await store(scope,null);
      }
      setAvailable("");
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
        <LockKeyhole size={16} /> {t("Recover previous draft", "पुराना ड्राफ्ट खोलें", "जुना मसुदा उघडा")}
      </summary>
      <p>
        {t(
          "Enter your previous PIN. Recovery removes the saved copy.",
          "पुराना पिन डालें। खोलने पर सहेजी प्रति हटेगी।",
          "जुना पिन टाका. उघडल्यावर प्रत हटेल.",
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
        {(["open", "delete"] as const).map((a, i) => (
          <button
            key={a}
            type="button"
            disabled={busy || !/^\d{8,16}$/.test(pin)}
            onClick={() => run(a)}
          >
            {
              [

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
