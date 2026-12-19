"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { googleLogin, newCitizenClient, type Account } from "./account-session";
import { AccountControls } from "./account-controls";
import { CaseHistory } from "./case-history";
import { Residence } from "./residence";
import { PublicationPreview } from "./publication-preview";
import type { Copy } from "@/components/resolution/model";
import styles from "./my-cases.module.css";

type Props = { t: Copy; account: Account; track?: (id: string) => void; draft?: () => void; id?: string; secret?: string };
export function MyCases(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const { t } = props;
  return (
    <div className={styles.entry}>
      <button type="button" className={styles.trigger} onClick={() => {
        setOpen(true);
        dialog.current?.showModal();
      }}>
        {props.id && props.account.outcome !== "saved" ? t("Save to My Cases", "मेरी शिकायतों में जोड़ें", "माझ्या तक्रारींमध्ये जोडा")
          : t("My Cases", "मेरी शिकायतें", "माझ्या तक्रारी")}
      </button>
      {props.account.session && <button className={styles.trigger} type="button" onClick={props.account.signOut}>
        {t("Sign out", "साइन आउट", "साइन आउट")}
      </button>}
      <dialog ref={dialog} className={styles.panel}
        aria-label={t("My Cases", "मेरी शिकायतें", "माझ्या तक्रारी")}
        onClose={() => setOpen(false)}>
        {open && <CaseSession {...props} close={() => dialog.current?.close()} />}
      </dialog>
    </div>
  );
}

function CaseSession({ t, id, secret, account, track, draft, close }: Props & { close: () => void }) {
  const client = useRef<SupabaseClient | null>(account.session?.db ?? null);
  const active = useRef(true);
  const [phone, setPhone] = useState("");
  const signedIn = !!account.session;
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(!!id && account.outcome === "saved");
  const { setSession } = account;
  const expire = useCallback(() => setSession(null), [setSession]);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  function accept(db: SupabaseClient, session: Session) {
    if (!active.current) return;
    setPhone("");
    setSession({ db, token: session.access_token, expires: (session.expires_at ?? 0) * 1000,
      id: session.user.id, signedAt: account.session?.signedAt ?? Date.now(),
      google: !!session.user.identities?.some(identity => identity.provider === "google"),
      phone: !!session.user.phone_confirmed_at,
    });
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await task();
    } catch {
      setMessage(t("Could not complete this request. Check your details or try again later.",
        "जानकारी जाँचें या बाद में प्रयास करें।", "माहिती तपासा किंवा नंतर प्रयत्न करा."));
    } finally {
      setBusy(false);
    }
  }

  async function request(link: { report: string; code: string }) {
    if (!account.session) throw Error();
    const response = await fetch("/api/v1/citizen/cases", {
      method: "POST", headers: {
        Authorization: "Bearer " + account.session.token,
        "x-grievance-id": link.report, "x-receipt-token": link.code,
      },
    });
    if (response.status === 401) account.signOut();
    if (!response.ok) throw Error();
    setSaved(true);
    setRevision(old => old + 1);
  }

  return <>
    <header>
      <h2>{t("My Cases", "मेरी शिकायतें", "माझ्या तक्रारी")}</h2>
      <button type="button" onClick={() => {
        if (signedIn) account.signOut();
        close();
      }}>{signedIn ? t("Sign out", "साइन आउट", "साइन आउट") : t("Close", "बंद करें", "बंद करा")}</button>
    </header>
    <p>{t("Stay signed in here to save new cases. Sign out on shared phones.",
      "नई शिकायतें सहेजने के लिए साइन इन रहें। साझा फोन पर साइन आउट करें।", "नवीन तक्रारी जतन करण्यासाठी साइन इन रहा. सामायिक फोनवर साइन आउट करा.")}</p>
    {draft && <button type="button" disabled={busy} onClick={() => { close(); draft(); }}>
      {t("Open offline draft","ऑफ़लाइन ड्राफ्ट खोलें","ऑफलाइन मसुदा उघडा")}
    </button>}
    <details>
      <summary>{t("Recover access","खाता वापस पाएँ","खाते परत मिळवा")}</summary>
      <p>{t("Try your other linked sign-in. For an unsaved receipt, sign in and enter its ID and private code. If you lost both methods or the code, take your receipt to the local grievance office for an ownership check. Never share an OTP.",
        "दूसरे जुड़े माध्यम से साइन इन करें। रसीद जोड़ने के लिए उसका नंबर और निजी कोड डालें। कोड खोने पर रसीद लेकर स्थानीय शिकायत कार्यालय जाएँ। ओटीपी साझा न करें।",
        "दुसऱ्या जोडलेल्या पद्धतीने साइन इन करा. पावती जोडण्यासाठी क्रमांक आणि खाजगी कोड वापरा. कोड हरवल्यास पावती घेऊन स्थानिक तक्रार कार्यालयात जा. ओटीपी देऊ नका.")}</p>
    </details>
    {!signedIn ? <>
    <button type="button" disabled={busy} onClick={() => void run(async () => {
      const db = client.current ??= newCitizenClient();
      accept(db, await googleLogin(db));
    })}>{t("Continue with Google", "Google से जारी रखें", "Google सह पुढे जा")}</button>
    <form key={phone} onSubmit={event => {
      event.preventDefault();
      const value = String(new FormData(event.currentTarget).get("value")).trim();
      void run(async () => {
        const db = client.current ??= newCitizenClient();
        if (!phone) {
          const number = "+91" + value;
          const result = await db.auth.signInWithOtp({ phone: number });
          if (result.error) throw result.error;
          setPhone(number);
        } else {
          const result = await db.auth.verifyOtp({ phone, token: value, type: "sms" });
          if (result.error || !result.data.session) throw Error();
          accept(db, result.data.session);
        }
      });
    }}>
      <label>{phone ? t("SMS code for ", "एसएमएस कोड ", "एसएमएस कोड ") + phone
        : t("Mobile number (+91)", "मोबाइल नंबर (+91)", "मोबाइल क्रमांक (+91)")}
        <input required name="value" inputMode="numeric" pattern={phone ? "[0-9]{6}" : "[0-9]{10}"}
          autoComplete={phone ? "one-time-code" : "tel-national"} maxLength={phone ? 6 : 10} />
      </label>
      <button disabled={busy}>{phone ? t("Verify", "सत्यापित करें", "पडताळा") : t("Send code", "कोड भेजें", "कोड पाठवा")}</button>
      {phone && <button disabled={busy} type="button" onClick={() => setPhone("")}>
        {t("Change number or resend", "नंबर बदलें या फिर भेजें", "क्रमांक बदला किंवा पुन्हा पाठवा")}
      </button>}
    </form></> : <>
      <button type="button" onClick={close}>{t("Continue signed in", "साइन इन रहें", "साइन इन रहा")}</button>
      <Residence token={account.session!.token} t={t} />
      <h3>{t("Private history", "निजी सूची", "खाजगी यादी")}</h3>
      <p>{t("Only save your own receipts. Protected cases stay separate. Keep your private code for updates.",
        "केवल अपनी रसीदें जोड़ें। सुरक्षित मामले अलग रहेंगे। निजी कोड संभालें।",
        "फक्त स्वतःच्या पावत्या जोडा. संरक्षित प्रकरणे वेगळी राहतील. खाजगी कोड जपा.")}</p>
      {saved ? <strong>{t("Receipt saved", "रसीद जोड़ी गई", "पावती जोडली")}</strong> :
        <form onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void run(async () => {
            await request({ report: id || String(form.get("report")).trim().toUpperCase(),
              code: secret || String(form.get("code")).trim() });
          });
        }}>
          {id ? <strong>{id}</strong> : <label>{t("Receipt ID", "रसीद आईडी", "पावती क्रमांक")}
            <input name="report" placeholder="GRV-00801" required />
          </label>}
          {!secret && <label>{t("Private code", "निजी कोड", "खाजगी कोड")}
            <input type="password" name="code" autoComplete="off" required pattern="[a-f0-9]{64}" />
          </label>}
          <button disabled={busy}>{t("Save to my account", "मेरे खाते में जोड़ें", "माझ्या खात्यात जोडा")}</button>
        </form>}
      <CaseHistory key={revision} token={account.session!.token} t={t} onExpired={expire}
        track={track && (report => { close(); track(report); })} />
      {process.env.NEXT_PUBLIC_M2_PREVIEW === "true" &&
        <PublicationPreview token={account.session!.token} t={t} />}
      <AccountControls session={account.session!} t={t} linked={result => accept(account.session!.db, result)} />
    </>}
    <div role="status">{busy ? t("Please wait…", "कृपया प्रतीक्षा करें…", "कृपया थांबा…") : message}</div>
  </>;
}
