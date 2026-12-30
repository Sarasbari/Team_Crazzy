import {Portrait} from "./evidence";
import { useCitizenSession } from "./account-session";
import { useEffect, useState } from "react";
import { NANDED_TALUKAS, TALUKA_LOCALITIES, type NandedTaluka } from "@/lib/constants/nanded";
import type { Copy } from "@/components/resolution/model";

type Review = { id: string; name: string; taluka: string; locality: string; state: string };
export type Profile = {
  surname?:string;address?:string;phone?:string;avatar?:string;complete?:boolean;
  name: string; taluka: NandedTaluka | null; locality: string | null; state: string;
  reference?: string; reason?: string; expires?: string; queue: Review[];
};

export async function account(token: string, action: object) {
  const response = await fetch("/api/v1/citizen/account", {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(action),
  });
  if (!response.ok) throw Error();
  return await response.json() as Profile;
}

export function Residence({ token, t,picture,ready }: { token: string; t: Copy;picture?:string;ready?:(profile:Profile)=>void }) {
  const { session } = useCitizenSession();
  const [profile, setProfile] = useState<Profile>();
  const [taluka, setTaluka] = useState<NandedTaluka | "">("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let ignore = false;
    account(token, { op: "read" }).then(p => {
      if (!ignore) {
        setProfile(p);
        setTaluka(p.taluka ?? "");
      }
    }).catch(() => { if (!ignore) setFailed(true); });
    return () => { ignore = true; };
  }, [token]);

  async function send(action: object) {
    setBusy(true);
    setNotice("");
    try {
      const p = await account(token, action);
      setProfile(p);
      setTaluka(p.taluka ?? "");
      setFailed(false);
      if(p.complete&&"op" in action&&action.op==="profile"){ready?.(p); window.dispatchEvent(new CustomEvent("paper-profile",{detail:p}))}
      setNotice(t("Updated", "अपडेट हुआ", "अद्ययावत झाले"));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const states: Record<string, string> = {
    none: t("Not verified", "सत्यापित नहीं", "पडताळणी नाही"),
    pending: t("Pending review", "समीक्षा बाकी है", "पुनरावलोकन बाकी"),
    verified: t("Verified resident", "सत्यापित निवासी", "पडताळलेले रहिवासी"),
    rejected: t("Rejected", "अस्वीकृत", "नाकारले"),
    revoked: t("Revoked", "रद्द", "रद्द"),
    expired: t("Expired", "अवधि समाप्त", "मुदत संपली"),
  };
  return <section>
    <h3>{t("Profile and home", "प्रोफ़ाइल और निवास", "प्रोफाइल आणि निवास")}</h3>
    {failed && <p role="alert">{t("Unable to update. Refresh to retry.", "फिर प्रयास करें।", "पुन्हा प्रयत्न करा.")}</p>}
    <button type="button" disabled={busy} onClick={() => void send({ op: "read" })}>
      {t("Refresh profile", "प्रोफ़ाइल अपडेट करें", "प्रोफाइल तपासा")}
    </button>
    <span role="status">{notice}</span>
    {profile && <>
      <form className="pc-profile" key={JSON.stringify([profile.name,profile.taluka,profile.locality,profile.avatar])} onSubmit={e => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void send({ op: "profile", name: f.get("name"),surname:f.get("surname"),phone:f.get("phone"),address:f.get("address"),avatar:f.get("avatar")||null, taluka: taluka || null, locality: f.get("locality") || null });
      }}>
        <Portrait t={t} picture={picture} avatar={profile.avatar}/>
        <label>{t("First name", "नाम", "नाव")}
          <input required name="name" maxLength={60} defaultValue={profile.name || session?.name || ""} />
        </label>
        <label>{t("Surname","उपनाम","आडनाव")}<input required name="surname" maxLength={60} defaultValue={profile.surname || session?.surname || ""}/></label>
        <label>{t("Mobile number","मोबाइल नंबर","मोबाइल क्रमांक")} (+91)<input required type="tel" pattern="[6-9][0-9]{9}" name="phone" maxLength={10} defaultValue={profile.phone??""}/></label>
        <label>{t("Home address","घर का पता","घरचा पत्ता")}<textarea required minLength={4} name="address" maxLength={300} defaultValue={profile.address??""}/></label>
        <small>{t("Maharashtra · Nanded district", "महाराष्ट्र · नांदेड़ जिला", "महाराष्ट्र · नांदेड जिल्हा")}</small>
        <label>{t("Taluka", "तालुका", "तालुका")}
          <select required value={taluka} onChange={e => setTaluka(e.target.value as NandedTaluka | "")}>
            <option value="">{t("Choose","चुनें","निवडा")}</option>
            {NANDED_TALUKAS.map(x => <option key={x}>{x}</option>)}
          </select>
        </label>
        {taluka && <label>{t("Village or locality", "गाँव या इलाका", "गाव किंवा परिसर")}
          <input list="pc-homes" maxLength={80} placeholder={t("Choose or type a missing village","चुनें या गाँव लिखें","निवडा किंवा गाव लिहा")} key={taluka} required name="locality" defaultValue={taluka === profile.taluka ? profile.locality ?? "" : ""}/>
          <datalist id="pc-homes">
            {TALUKA_LOCALITIES[taluka].map(x => <option key={x}>{x}</option>)}
          </datalist>
        </label>}
        {profile.locality && <small>{t("Changing your name or home cancels current verification.", "नाम या निवास बदलने से सत्यापन रद्द होगा।", "नाव किंवा निवास बदलल्यास पडताळणी रद्द होईल.")}</small>}
        <button disabled={busy}>{t("Save profile", "प्रोफ़ाइल सहेजें", "प्रोफाइल जतन करा")}</button>
      </form>
      <strong>{states[profile.state]} · {profile.locality}</strong>
      {profile.expires && <p>{t("Valid until", "मान्य तिथि", "वैधता")} {profile.expires.slice(0,10)}</p>}
      {profile.reason && <p>{profile.reason}</p>}
      {profile.state === "pending" && <p>
        {t("Show this reference and proof of residence at the local office.", "स्थानीय कार्यालय में यह संदर्भ और निवास प्रमाण दिखाएँ।", "स्थानिक कार्यालयात हा संदर्भ आणि निवास पुरावा दाखवा.")}
        <br />{profile.reference}
      </p>}
      {profile.locality && profile.name && !["pending","verified"].includes(profile.state) &&
        <form onSubmit={e => {
          e.preventDefault();
          void send({ op: "apply", taluka: profile.taluka, locality: profile.locality, consent: true });
        }}>
          <label><input required type="checkbox" /> {t("Share my saved name and home with a local reviewer for an in-person check.",
            "प्रत्यक्ष जाँच के लिए स्थानीय अधिकारी को मेरा नाम और निवास बताएँ।", "प्रत्यक्ष तपासणीसाठी स्थानिक अधिकाऱ्याला नाव व निवास कळवा.")}</label>
          <button disabled={busy}>{t("Request verification", "सत्यापन का अनुरोध", "पडताळणी मागा")}</button>
        </form>}
      {profile.queue.length > 0 && <details>
        <summary>{t("Residence reviews", "निवास जाँच", "निवास तपासणी")} ({profile.queue.length})</summary>
        {profile.queue.map(row => <form key={row.id + row.state} onSubmit={e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void send({op:"review", id:row.id, decision:f.get("decision"), reason:f.get("reason")});
        }}>
          <strong>{row.name} · {row.locality}, {row.taluka}</strong>
          <small>{row.id}</small>
          <select name="decision" required aria-label={t("Decision","निर्णय","निर्णय")}>
            <option value="">{t("Choose decision","निर्णय चुनें","निर्णय निवडा")}</option>
            {row.state === "pending" ? <>
              <option value="verified">{t("Approve after in-person check","प्रत्यक्ष जाँच के बाद स्वीकृत","प्रत्यक्ष तपासणीनंतर मंजूर")}</option>
              <option value="rejected">{states.rejected}</option>
            </> : <option value="revoked">{states.revoked}</option>}
          </select>
          <label>{t("Reason shown to resident. No document numbers.", "कारण लिखें, दस्तावेज़ संख्या नहीं।", "कारण लिहा, कागदपत्र क्रमांक नको.")}
            <input name="reason" required minLength={4} maxLength={180} />
          </label>
          <button disabled={busy}>{t("Record decision","निर्णय दर्ज करें","निर्णय नोंदवा")}</button>
        </form>)}
      </details>}
    </>}
  </section>;
}

export function useProfile(token?:string){
 const [saved,set]=useState<{token:string;value:Profile|null}>();
 useEffect(()=>{
   // "" is the local no-login session, not "signed out".
   if(token===undefined)return;
   let active=true;
   function update(e:Event){set({token:token!,value:(e as CustomEvent<Profile>).detail})}
   window.addEventListener("paper-profile",update);
   account(token,{op:"read"}).then(value=>{if(active)set({token,value})}).catch(()=>{if(active)set({token,value:null})});
   return ()=>{active=false;window.removeEventListener("paper-profile",update)}
 },[token]);
 return saved?.token===token?saved?.value:undefined;
}
export function Badge({profile}:{profile?:Profile|null}){
 // eslint-disable-next-line @next/next/no-img-element
 return profile?.avatar?<img width="42" height="42" alt="" src={profile.avatar}/>:<> {profile?.name?.[0]}{profile?.surname?.[0]} </>;
}
