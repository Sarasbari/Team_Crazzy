"use client";

import { useState } from "react";
import { catalogLabel } from "@/lib/i18n/catalog";
import type { Copy } from "@/components/resolution/model";

type Card = {
  category: "C001" | "C003" | "C007";
  department: string;
  taluka: string;
  locality: string;
  status: "Submitted" | "In Progress" | "Resolved" | "Closed";
};
type Review = Card & {id: string; audience: "local" | "public"};
type Decision = {id: string; state: "pending" | "release" | "hold" | "stale"; audience: "local" | "public"};
type Preview = Card & {revision: string; maximum: "local" | "public"};

function IssueCard({card,t}: {card: Card; t: Copy}) {
  const label = {
    C001: t("Road damage","सड़क क्षति","रस्त्याचे नुकसान"),
    C003: t("Pipeline leak","पाइपलाइन रिसाव","जलवाहिनी गळती"),
    C007: t("Open dumping","खुले में कचरा","उघड्यावर कचरा"),
  };
  const status = {
    Submitted: t("Submitted","दर्ज","दाखल"),
    "In Progress": t("In progress","कार्य जारी","काम सुरू"),
    Resolved: t("Resolved","हल किया गया","निराकरण झाले"),
    Closed: t("Closed","बंद","बंद"),
  };
  return <section>
    <h3>{label[card.category]}</h3>
    {card.locality} · {card.taluka}<br />
    {card.category} · {catalogLabel(t,card.department)} · {status[card.status]}
  </section>;
}

export function PublicationPreview({token,t}: {token: string; t: Copy}) {
  const [receipt,setReceipt] = useState("");
  const [result,setResult] = useState<Preview | Decision | Review[] | null>(null);
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const local = t("Verified local residents","सत्यापित स्थानीय निवासी","पडताळलेले स्थानिक रहिवासी");
  const everyone = t("Everyone, including guests","अतिथियों सहित सभी","पाहुण्यांसह सर्व");
  const states = {
    pending: t("Awaiting review","समीक्षा बाकी है","पुनरावलोकन बाकी"),
    hold: t("Withheld","रोक दिया गया","रोखले आहे"),
    release: t("Released","प्रकाशित","प्रकाशित"),
    stale: t("Hidden after a change. Withdraw to start again.","बदलाव के बाद छिपा है। फिर शुरू करने के लिए वापस लें।","बदलानंतर लपवले आहे. पुन्हा सुरू करण्यासाठी मागे घ्या."),
  };

  async function run(input: {op:string; [key:string]:unknown}) {
    setBusy(true);
    setResult(null);
    setNotice("");
    try {
      const response = await fetch("/api/v1/issues",{
        method:"POST", cache:"no-store", body:JSON.stringify(input),
        headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (input.op === "withdraw") setNotice(t("Withdrawn","वापस लिया","मागे घेतले"));
      else if (input.op === "release" || input.op === "hold") setNotice(states[input.op]);
      else setResult(data);
    } catch {
      setNotice(t("Unavailable. Check the saved receipt or sign in again.",
        "उपलब्ध नहीं। सहेदी रसीद जाँचें या फिर साइन इन करें।","उपलब्ध नाही. जतन केलेली पावती तपासा किंवा पुन्हा साइन इन करा."));
    } finally { setBusy(false); }
  }

  return <details onToggle={e=>{ if (!e.currentTarget.open) { setResult(null); setNotice(""); } }}>
    <summary>{t("Community sharing","समुदाय के साथ साझा करें","समुदायासोबत शेअर करा")}</summary>
    <p>{t("Saved cases stay private unless you request sharing and a reviewer approves.",
      "आपके अनुरोध और समीक्षक की मंज़ूरी तक शिकायत निजी रहेगी।",
      "तुमची विनंती आणि पुनरावलोकनकर्त्याची मंजुरी मिळेपर्यंत तक्रार खाजगी राहील.")}</p>
    <form onSubmit={e=>{e.preventDefault(); void run({op:"preview",receipt});}}>
      <label>{t("Saved receipt ID","सहेदी रसीद संख्या","जतन केलेला पावती क्रमांक")}
        <input required disabled={busy} value={receipt} pattern="GRV-[0-9]{5,12}" placeholder="GRV-00801"
          onChange={e=>{setReceipt(e.target.value.trim().toUpperCase());setResult(null);setNotice("");}} />
      </label>
      <button disabled={busy}>{t("Preview sharing","पूर्वावलोकन","पूर्वदृश्य")}</button>
    </form>
    {result && !Array.isArray(result) && ("state" in result ? <>
      <p>{states[result.state]} · {result.audience==="local"?local:everyone}</p>
      {result.state==="release" && <p>{t("Issue ID","समस्या क्रमांक","समस्या क्रमांक")} <code>{result.id}</code></p>}
      <button type="button" disabled={busy} onClick={()=>void run({op:"withdraw",id:result.id})}>
        {t("Withdraw sharing","साझा करना बंद करें","शेअर करणे थांबवा")}
      </button>
    </> : <form onSubmit={e=>{
      e.preventDefault();
      void run({op:"submit",receipt,revision:result.revision,consent:true,
        audience:new FormData(e.currentTarget).get("audience")});
    }}>
      <IssueCard card={result} t={t} />
      <label>{t("Audience","कौन देख सकता है","कोण पाहू शकते")}
        <select name="audience"><option value="local">{local}</option>
          {result.maximum==="public" && <option value="public">{everyone}</option>}
        </select>
      </label>
      <label><input required type="checkbox"/> {t("I agree to share this preview after review.",
        "मैं समीक्षा के बाद यह जानकारी साझा करने को सहमत हूँ।","पुनरावलोकनानंतर ही माहिती शेअर करण्यास मी सहमत आहे.")}</label>
      <button disabled={busy}>{t("Request sharing","साझा करने का अनुरोध","शेअर करण्याची विनंती")}</button>
    </form>)}
    <details>
      <summary>{t("Staff review","कर्मचारी समीक्षा","कर्मचारी पुनरावलोकन")}</summary>
      <button type="button" disabled={busy} onClick={()=>void run({op:"queue"})}>
        {t("Load assigned previews","सौंपे गए पूर्वावलोकन","नेमलेली पूर्वदृश्ये")}
      </button>
      {Array.isArray(result) && (!result.length ? <p>{t("No assigned previews","कुछ नहीं सौंपा गया","पूर्वदृश्ये नाहीत")}</p> :
        result.map(card=><form key={card.id} onSubmit={e=>{
          e.preventDefault(); void run({op:"release",id:card.id,screened:true});
        }}>
          <IssueCard card={card} t={t} />
          <strong>{card.audience==="local"?local:everyone}</strong>
          <label><input required type="checkbox"/> {t("I checked privacy, location and audience.",
            "मैंने गोपनीयता, स्थान और दर्शक जाँचे हैं।","मी गोपनीयता, ठिकाण आणि प्रेक्षक तपासले आहेत.")}</label>
          <button disabled={busy}>{t("Approve release","प्रकाशित करें","प्रकाशित करा")}</button>
          <button disabled={busy} type="button" onClick={()=>void run({op:"hold",id:card.id})}>
            {t("Withhold","रोकें","रोखा")}
          </button>
        </form>))}
    </details>
    <div role="status">{busy?t("Loading…","लोड हो रहा है…","लोड होत आहे…"):notice}</div>
  </details>;
}
