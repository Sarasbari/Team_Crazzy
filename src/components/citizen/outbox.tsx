"use client";
import { useCallback, useEffect, useRef, useState } from "react";

import { isRetryable, readItem, removeItem, saveItem } from "@/lib/offline/outbox";
import type { Copy } from "@/components/resolution/model";

const RETRY_MS = 20_000;

interface Options<D, P, R> {
  /** Null until it is known whose storage this is. */
  scope: string | null;
  /** The unfinished report, or null when there is nothing worth keeping. */
  draft: D | null;
  /** The unfinished report is protected: erase any saved copy and save nothing. */
  secret: boolean;
  send: (payload: P) => Promise<R>;
  sent: (result: R, payload: P) => void;
  refused: (error: unknown, payload: P) => void;
}

/**
 * Keeps the unfinished report, and holds a submitted one until the server has it.
 * The payload carries the submission key, so sending it again cannot make a second case.
 */
export function useOutbox<D, P extends { offDevice?: boolean }, R>(options: Options<D, P, R>) {
  const { scope, draft, secret } = options;
  const [resumable, setResumable] = useState<D | null>(null);
  const [waiting, setWaiting] = useState<P | null>(null);
  const [sending, setSending] = useState(false);
  // Online, but the service did not accept the last attempt.
  const [stalled, setStalled] = useState(false);
  const [loaded, setLoaded] = useState<string | null>(null);
  const held = useRef<P | null>(null);
  const wrote = useRef(false);
  const inFlight = useRef(false);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const attempt = useCallback(async () => {
    const payload = held.current;
    if (!payload || inFlight.current || !navigator.onLine) return;
    inFlight.current = true;
    setSending(true);
    const { scope: owner, send, sent, refused } = latest.current;
    try {
      const result = await send(payload);
      held.current = null;
      setWaiting(null);
      setStalled(false);
      if (owner) {
        await removeItem("pending", owner).catch(() => {});
        await removeItem("draft", owner).catch(() => {});
      }
      sent(result, payload);
    } catch (error) {
      setStalled(isRetryable(error) && navigator.onLine);
      if (!isRetryable(error)) {
        held.current = null;
        setWaiting(null);
        if (owner) await removeItem("pending", owner).catch(() => {});
        refused(error, payload);
      }
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }, []);

  useEffect(() => {
    if (!scope) return;
    let active = true;
    Promise.all([readItem<P>("pending", scope), readItem<D>("draft", scope)])
      .then(([pending, saved]) => {
        if (!active) return;
        if (pending) {
          held.current = pending;
          setWaiting(pending);
          void attempt();
        } else setResumable(saved);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoaded(scope);
      });
    return () => {
      active = false;
      // Another resident's waiting report must not be sent under this sign-in.
      held.current = null;
      setWaiting(null);
      setResumable(null);
    };
  }, [scope, attempt]);

  const serialized = draft ? JSON.stringify(draft) : "";
  useEffect(() => {
    if (!scope || loaded !== scope) return;
    if (secret) {
      void removeItem("draft", scope).catch(() => {});
      return;
    }
    if (!serialized) {
      // Only erase what this visit saved; an earlier draft is still waiting to be resumed.
      if (wrote.current) void removeItem("draft", scope).catch(() => {});
      wrote.current = false;
      return;
    }
    const timer = setTimeout(() => {
      // A new report replaces the one offered for resuming.
      setResumable(null);
      wrote.current = true;
      void saveItem("draft", scope, JSON.parse(serialized)).catch(() => {});
    }, 600);
    return () => clearTimeout(timer);
  }, [scope, loaded, secret, serialized]);

  useEffect(() => {
    if (!waiting) return;
    const retry = () => void attempt();
    window.addEventListener("online", retry);
    const timer = setInterval(retry, RETRY_MS);
    return () => {
      window.removeEventListener("online", retry);
      clearInterval(timer);
    };
  }, [waiting, attempt]);

  return {
    resumable,
    waiting,
    sending,
    stalled,
    /** Saved before the first attempt, so closing the page cannot lose it. */
    async submit(payload: P) {
      held.current = payload;
      setWaiting(payload);
      if (scope) {
        if (payload.offDevice) await removeItem("pending", scope).catch(() => {});
        else await saveItem("pending", scope, payload).catch(() => {});
      }
      await attempt();
    },
    retry: () => void attempt(),
    /** Takes the waiting report back for editing. */
    async cancel(): Promise<P | null> {
      const payload = held.current;
      if (inFlight.current) return null;
      held.current = null;
      setWaiting(null);
      if (scope) await removeItem("pending", scope).catch(() => {});
      return payload;
    },
    async discard() {
      setResumable(null);
      if (scope) await removeItem("draft", scope).catch(() => {});
    },
    resumed: () => setResumable(null),
  };
}

export function OutboxNotice<P>({
  t,
  outbox,
  resume,
  edit,
}: {
  t: Copy;
  outbox: {
    resumable: unknown;
    waiting: P | null;
    sending: boolean;
    stalled?: boolean;
    retry: () => void;
    cancel: () => Promise<P | null>;
    discard: () => Promise<void>;
  };
  resume: () => void;
  edit: (payload: P) => void;
}) {
  if (outbox.waiting)
    return (
      <div className="rv-card" role="status" data-outbox="waiting">
        <strong>
          {outbox.sending
            ? t("Sending your report…", "शिकायत भेजी जा रही है…", "तक्रार पाठवत आहे…")
            : t("Waiting to send", "भेजना बाकी है", "पाठवणे बाकी आहे")}
        </strong>
        <p>
          {outbox.stalled
            ? (outbox.waiting as { offDevice?: boolean }).offDevice
              ? t(
                  "Our service did not respond. We will keep trying. This report is private and not saved on this device, so keep this page open.",
                  "हमारी सेवा से जवाब नहीं मिला। हम कोशिश करते रहेंगे। यह शिकायत निजी है और फ़ोन में सहेजी नहीं गई, इसलिए यह पेज खुला रखें।",
                  "आमच्या सेवेकडून प्रतिसाद मिळाला नाही. आम्ही प्रयत्न करत राहू. ही तक्रार खाजगी आहे आणि फोनमध्ये जतन केलेली नाही, म्हणून हे पान उघडे ठेवा.",
                )
              : t(
                  "Our service did not respond. Your report is saved on this device. We will keep trying, and it will create only one report.",
                  "हमारी सेवा से जवाब नहीं मिला। आपकी शिकायत इस फ़ोन में सहेजी गई है। हम कोशिश करते रहेंगे और एक ही शिकायत बनेगी।",
                  "आमच्या सेवेकडून प्रतिसाद मिळाला नाही. तुमची तक्रार या फोनमध्ये जतन आहे. आम्ही प्रयत्न करत राहू आणि एकच तक्रार तयार होईल.",
                )
            : (outbox.waiting as { offDevice?: boolean }).offDevice
            ? t(
                "This report is private, so it is not saved on this device. Keep this page open; it sends when the connection returns.",
                "यह शिकायत निजी है, इसलिए फ़ोन में सहेजी नहीं गई। यह पेज खुला रखें; नेटवर्क आते ही भेजी जाएगी।",
                "ही तक्रार खाजगी आहे, म्हणून फोनमध्ये जतन केलेली नाही. हे पान उघडे ठेवा; नेटवर्क आल्यावर पाठवली जाईल.",
              )
            : t(
                "Saved on this device. It sends when the connection returns, and will create only one report.",
                "इस फ़ोन में सहेजी गई। नेटवर्क आते ही भेजी जाएगी और एक ही शिकायत बनेगी।",
                "या फोनमध्ये जतन केली. नेटवर्क आल्यावर पाठवली जाईल आणि एकच तक्रार तयार होईल.",
              )}
        </p>
        <div className="rv-flex">
          <button type="button" className="rv-primary" disabled={outbox.sending} onClick={outbox.retry}>
            {t("Try now", "अभी भेजें", "आता पाठवा")}
          </button>
          <button
            type="button"
            disabled={outbox.sending}
            onClick={async () => {
              if (
                !window.confirm(
                  t(
                    "Stop sending and edit? If it already reached the office, sending again creates a second report.",
                    "भेजना रोककर बदलें? यदि शिकायत पहुँच चुकी है तो दोबारा भेजने पर दूसरी शिकायत बनेगी।",
                    "पाठवणे थांबवून बदलायचे? तक्रार पोहोचली असल्यास पुन्हा पाठवल्यावर दुसरी तक्रार तयार होईल.",
                  ),
                )
              )
                return;
              const payload = await outbox.cancel();
              if (payload) edit(payload);
            }}
          >
            {t("Stop and edit", "रोककर बदलें", "थांबवून बदला")}
          </button>
        </div>
      </div>
    );
  if (!outbox.resumable) return null;
  return (
    <div className="rv-card" role="status" data-outbox="draft">
      <strong>{t("You have an unfinished report", "आपकी एक अधूरी शिकायत है", "तुमची एक अपूर्ण तक्रार आहे")}</strong>
      <div className="rv-flex">
        <button type="button" className="rv-primary" onClick={resume}>
          {t("Resume", "जारी रखें", "पुढे सुरू ठेवा")}
        </button>
        <button type="button" onClick={() => void outbox.discard()}>
          {t("Discard", "हटाएँ", "काढून टाका")}
        </button>
      </div>
    </div>
  );
}
