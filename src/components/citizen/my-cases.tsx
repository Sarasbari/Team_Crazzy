"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { googleLogin, newCitizenClient, type Account } from "./account-session";
import { AccountControls } from "./account-controls";
import { CaseHistory } from "./case-history";
import { Residence } from "./residence";

import type { Copy } from "@/components/resolution/model";
import styles from "./my-cases.module.css";
import {GoogleButton} from "./google-button";
import {useClerkGoogle} from "./clerk-auth";
import {FolderClosed, LogOut} from "lucide-react";

export type CasesProps = { t: Copy; account: Account; track?: (id: string) => void; draft?: () => void; id?: string; secret?: string };
type Props=CasesProps & {trigger?:React.Ref<HTMLButtonElement>;onDismiss?:()=>void};
export function MyCases({trigger,onDismiss,...props}: Props) {
  const {t}=props;
  const router = useRouter();
  return <div className={styles.entry}>
    <button ref={trigger} type="button" className={styles.trigger} onClick={()=>{
      router.push("/my-cases", { scroll: true });
    }}>
      <FolderClosed size={19} aria-hidden/>{props.id&&props.account.outcome!=="saved"?t("Save to My Cases","मेरी शिकायतों में जोड़ें","माझ्या तक्रारींमध्ये जोडा"):t("My Cases","मेरी शिकायतें","माझ्या तक्रारी")}
    </button>
    {!onDismiss&&props.account.session&&<button type="button" onClick={props.account.signOut}><LogOut size={18}/>{t("Sign out","साइन आउट","साइन आउट")}</button>}
  </div>
}

export function CaseSession({ t, id, secret, account, track, close, entry, profileOnly }: Props & { close: () => void; entry?:boolean;profileOnly?:boolean }) {
  const client = useRef<SupabaseClient | null>(account.session?.db ?? null);
  const active = useRef(true);
  const [phone, setPhone] = useState("");
  // Phone sign-in remains only for the browser tests' fixture backend.
  const phoneEnabled=process.env.NEXT_PUBLIC_SUPABASE_URL==="http://127.0.0.1:38912";
  const clerkGoogle = useClerkGoogle();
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
      picture:session.user.identities?.find(i=>i.provider==="google")?.identity_data?.picture, id: session.user.id, email:session.user.email, signedAt: account.session?.signedAt ?? Date.now(),
      google: !!session.user.identities?.some(identity => identity.provider === "google"),
      phone: !!session.user.phone_confirmed_at,
    });
    if(entry&&!signedIn&&!id)close();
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

  if(profileOnly&&account.session)return <>
    <header><h2>{t("My profile","मेरी प्रोफ़ाइल","माझी माहिती")}</h2>
      <button type="button" onClick={close}>{t("Close","बंद करें","बंद करा")}</button>
    </header>
    <div className="js-identity">{account.session.picture
      // eslint-disable-next-line @next/next/no-img-element
      ?<img src={account.session.picture} alt="" width={44} height={44} referrerPolicy="no-referrer" style={{borderRadius:"50%"}}/>
      :<b aria-hidden>{(account.session.email||"N")[0]?.toUpperCase()}</b>}
      <div><strong dir="auto">{account.session.email||t("Citizen","नागरिक","नागरिक")}</strong>
        <div>{account.session.local?t("Local demo","स्थानीय डेमो","स्थानिक डेमो"):account.session.google?"Google":t("Mobile","मोबाइल","मोबाईल")} ✓</div></div></div>
    <Residence picture={account.session.picture} token={account.session.token} t={t}/>
    {!account.session.local&&<AccountControls session={account.session} t={t} linked={result=>accept(account.session!.db!,result)}/>}
    <button type="button" onClick={()=>{account.signOut();close()}}>{t("Sign out","साइन आउट","साइन आउट")}</button>
  </>;
  return <>
    {!entry&&<><header>
      <h2>{t("My Cases", "मेरी शिकायतें", "माझ्या तक्रारी")}</h2>
      <button type="button" onClick={() => {
        if (signedIn) account.signOut();
        close();
      }}>{signedIn ? t("Sign out", "साइन आउट", "साइन आउट") : t("Close", "बंद करें", "बंद करा")}</button>
    </header>
    {!signedIn&&<div className={styles.art} aria-hidden/>}
    {!signedIn&&<h3>{t("Welcome to NivaranOS","निवारण में आपका स्वागत है","निवारणमध्ये आपले स्वागत आहे")}</h3>}
    <p>{t("Save cases and follow local updates here. Sign out on shared phones.",
      "नई शिकायतें सहेजने के लिए साइन इन रहें। साझा फोन पर साइन आउट करें।", "नवीन तक्रारी जतन करण्यासाठी साइन इन रहा. सामायिक फोनवर साइन आउट करा.")}</p>
    </>}
    {!signedIn&&<GoogleButton disabled={busy} onClick={() => void run(async () => {
      if (clerkGoogle) {
        await clerkGoogle();
        if (entry && !id && active.current) close();
        return;
      }
      const db = client.current ??= await newCitizenClient();
      accept(db, await googleLogin(db));
    })}>{t("Continue with Google", "Google से जारी रखें", "Google सह पुढे जा")}</GoogleButton>}
    {!signedIn&&clerkGoogle&&<div id="clerk-captcha"/>}
    {!signedIn&&phoneEnabled&&<div className={styles.divider}>{t("or use your phone","या मोबाइल से","किंवा मोबाइल वापरा")}</div>}
    {!signedIn ? phoneEnabled&&<>
    <form key={phone} onSubmit={event => {
      event.preventDefault();
      const value = String(new FormData(event.currentTarget).get("value")).trim();
      void run(async () => {
        const db = client.current ??= await newCitizenClient();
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
      <CaseHistory key={revision} token={account.session!.token} t={t} onExpired={expire}
        track={track && (report => { close(); track(report); })} />
      <details open={!!id}><summary>{t("Link a receipt or manage account","रसीद या खाता","पावती किंवा खाते")}</summary>
      <section className="js-profile">
        <div className="nv-kicker">{t("My profile","मेरी प्रोफ़ाइल","माझी माहिती")}</div>
        <strong>{account.session!.local?t("Local demo","स्थानीय डेमो","स्थानिक डेमो"):account.session!.google?"Google":t("Mobile","मोबाइल","मोबाईल")} · {t("Signed in","साइन इन किया","साइन इन केले")}</strong>
        {account.session!.email&&<p dir="auto">{account.session!.email}</p>}
      <Residence picture={account.session!.picture} token={account.session!.token} t={t} />
      </section>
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

      {!account.session!.local&&<AccountControls session={account.session!} t={t} linked={result => accept(account.session!.db!, result)} />}</details>
    </>}
    {!entry&&<details>
      <summary>{t("Recover access","खाता वापस पाएँ","खाते परत मिळवा")}</summary>
      <p>{t("Try your other linked sign-in. For an unsaved receipt, sign in and enter its ID and private code. If you lost both methods or the code, take your receipt to the local grievance office for an ownership check. Never share an OTP.",
        "दूसरे जुड़े माध्यम से साइन इन करें। रसीद जोड़ने के लिए उसका नंबर और निजी कोड डालें। कोड खोने पर रसीद लेकर स्थानीय शिकायत कार्यालय जाएँ। ओटीपी साझा न करें।",
        "दुसऱ्या जोडलेल्या पद्धतीने साइन इन करा. पावती जोडण्यासाठी क्रमांक आणि खाजगी कोड वापरा. कोड हरवल्यास पावती घेऊन स्थानिक तक्रार कार्यालयात जा. ओटीपी देऊ नका.")}</p>
    </details>}
    <div role="status">{busy ? t("Please wait…", "कृपया प्रतीक्षा करें…", "कृपया थांबा…") : message}</div>
  </>;
}
