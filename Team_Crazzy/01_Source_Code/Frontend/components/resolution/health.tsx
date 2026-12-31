"use client";
import {useState} from "react";
import type {Copy} from "./model";

export function SystemHealth({t}:{t:Copy}){
  const [state,set]=useState<"idle"|"pending"|"ok"|"error">("idle");
  const [time,stamp]=useState("");
  async function check(){
    set("pending");
    try{
      const res=await fetch("/api/v1/system/health",{cache:"no-store",signal:AbortSignal.timeout(10000)});
      const data=await res.json();
      set(res.ok&&data.checks?.database==="ok"?"ok":"error");
    }catch{set("error")}
    stamp(new Date().toLocaleTimeString(t("en-IN","hi-IN","mr-IN")));
  }
  return <details className="js-health">
    <summary>{t("System health","सिस्टम की स्थिति","प्रणालीची स्थिती")}</summary>
    <p role="status">{t("Database","डेटाबेस","डेटाबेस")} · {{
      idle:t("Not checked","जाँच नहीं हुई","तपासणी बाकी"),
      pending:t("Checking…","जाँच जारी…","तपासत आहे…"),
      ok:t("Operational","सक्रिय","सुरू"),
      error:t("Unavailable","उपलब्ध नहीं","उपलब्ध नाही"),
    }[state]} {state!=="pending"&&time}</p>
    <button type="button" disabled={state==="pending"} onClick={check}>{t("Check now","अभी जाँचें","आता तपासा")}</button>
  </details>
}
