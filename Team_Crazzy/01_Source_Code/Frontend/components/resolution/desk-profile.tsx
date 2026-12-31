"use client";
import {alertNames} from "./staff-copy";
import {useState} from "react";
import {UserRound,Bell,Download} from "lucide-react";
import {word,type Desk,type Copy,type Catalog} from "./model";
import {ChangePassword} from "./password";

// Only aggregate counts already authorised for this administrator are exported.
function download(desk:Desk){
  if(desk.role!=="admin"||!desk.performance?.length)return;
  const rows=desk.performance.map(r=>[r.unit.replace(/[^a-zA-Z0-9_]/g,""),r.total,r.closed,r.overdue,r.repeats].join(","));
  const url=URL.createObjectURL(new Blob([["Department,Total,Closed,Overdue,Repeat",...rows].join("\r\n")],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;link.download="district-report.csv";link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function DeskProfile({desk,t,catalog,passwords,choose}:{desk:Desk;t:Copy;catalog:Catalog;passwords:boolean;choose:(id:string)=>void}){
  const [panel,set]=useState("");
  const department=catalog.departments.find(d=>d.id===desk.department);
  const focus=desk.focus??[];
  const escalated=desk.escalatedToMe??[];
  const events=alertNames(t);
  const labels=["",t("Needs review","समीक्षा","पुनरावलोकन"),t("Escalated","वरिष्ठ समीक्षा","वरिष्ठांकडे"),t("Overdue","विलंबित","मुदत संपली"),t("Due within 24 h","२४ घंटे में","२४ तासांत"),t("Next deadline","अगली समय सीमा","पुढील मुदत")];
  return <section className="js-desk">
    <div className="js-desk-actions">
      <button type="button" aria-expanded={panel==="profile"} onClick={()=>set(panel==="profile"?"":"profile")}><UserRound size={17}/>{t("My profile","मेरी प्रोफ़ाइल","माझी माहिती")}</button>
      <button type="button" aria-expanded={panel==="alerts"} onClick={()=>set(panel==="alerts"?"":"alerts")}><Bell size={17}/>{desk.role==="admin"?t("Auto alerts","स्वचालित सूचनाएँ","स्वयंचलित सूचना"):t("Priority alerts","प्राथमिक सूचनाएँ","प्राधान्य सूचना")} · {desk.alertCount??(desk.role==="admin"?"—":focus.length)}{escalated.length>0&&` · ${escalated.length} ${t("escalated to you","आपको भेजे गए","तुमच्याकडे पाठवले")}`}</button>
      {desk.role==="admin"&&!!desk.performance?.length&&<button type="button" onClick={()=>download(desk)}><Download size={17}/>{t("District report","जिला रिपोर्ट","जिल्हा अहवाल")}</button>}
    </div>
    {panel==="profile"&&<div className="js-profile"><h2>{t("My profile","मेरी प्रोफ़ाइल","माझी माहिती")}</h2>
      <strong>{desk.person} · {word(t,desk.role)}</strong>
      <p>{t("Access scope","अधिकार क्षेत्र","कार्यक्षेत्र")} · {desk.district} {department?.name}</p>
      {desk.memberships.filter(m=>m.active&&m.id!==desk.member).map(m=><p key={m.id}>{word(t,m.role)} · {m.department||m.district}</p>)}
      {passwords&&<ChangePassword t={t}/>}
    </div>}
    {panel==="alerts"&&<div className="js-profile">{escalated.map(x=><button type="button" key={"escalated-"+x.report} onClick={()=>{choose(x.report);set("")}}>{t("Escalated to you","आपको भेजा गया","तुमच्याकडे पाठवले")} · {x.report} · {x.trigger==="DISPUTE"?t("Citizen disputed","नागरिक की आपत्ति","नागरिकाचा आक्षेप"):t("Deadline missed","समय सीमा चूकी","मुदत चुकली")} →</button>)}{desk.role==="admin"&&<p>{t("Deadline and repeat alerts appear here. For manual escalations, open Needs attention.","वरिष्ठ को भेजे मामले ध्यान दें में देखें।","वरिष्ठांकडे पाठवलेली प्रकरणे लक्ष द्या मध्ये पाहा.")}</p>}{desk.role==="admin"&&desk.alertCount===undefined?t("Alert feed unavailable","सूचना उपलब्ध नहीं","सूचना उपलब्ध नाही"):focus.length?<>{(desk.alertCount??0)>focus.length&&<p>{t("First 10 by urgency","पहले 10","पहिल्या 10")}</p>}{focus.map(x=>
      <button type="button" key={x.report} onClick={()=>{choose(x.report);set("")}}>{events[x.event??""]??labels[x.urgency]} · {x.report} · {word(t,x.stage)} →</button>)}</>:
      t("No priority alerts","कोई प्राथमिक सूचना नहीं","प्राधान्य सूचना नाहीत")}</div>}
  </section>
}
