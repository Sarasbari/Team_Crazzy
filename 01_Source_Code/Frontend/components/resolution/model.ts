import type { UiLang } from "@/lib/i18n/ui-labels";
import { deskHeaders } from "@/lib/live-portals";
export type Role = "officer" | "department" | "worker" | "admin";
export type Membership = {
  id: string;
  person: string;
  role: Role;
  department: string | null;
  active: boolean;
  clearance: boolean;
  district: string;
};
export type Catalog = {
  categories: { id: string; name: string; department: string; days: string; evidence?: "before_after" | "officer_note" | null; protected?: boolean }[];
  departments: { id: string; name: string }[];
};
/** Other reports an officer should see beside a case. */
export type Related = {
  same:{report:string;match:"strong"|"possible"|"confirmed"|"nearby";meters?:number;stage:string|null;locality:string|null;filed:string;summary:string}[];
  returned:{report:string;repaired:string;days:number;stage:string|null}[];
  /** Same type of problem in the same village, filed before; open or repaired. */
  earlier:{report:string;filed:string;repaired:string|null;stage:string|null;status:string}[];
  earlierTotal:number;
  village:string|null;
};
export type Row = {
  /** Queue counts, officers only. */
  related?:{same:number;returned:boolean};
  /** The AI's unverified reading, sent only to officers and never for protected cases. */
  ai?:{summary:string|null;confidence:number|null;sentiment:string|null;reason:string|null;duplicates:string[]};
  dialogue?:import("@/lib/engines/dialogue").Exchange[];
  /** Latest staff instructions and rework reasons, newest first. */
  instructions?:{action:"ASSIGN"|"ALLOCATE"|"REWORK"|"REINSPECT"|"SEND_BACK";note:string;at:string}[];
  assessments?:{state:string;reason:string}[];
  updates?: {event:string;at:string}[] | null;
  /** True when the answer came from the automatic resolver. */
  automated?: boolean;
  messages?: {channel:"EMAIL"|"WHATSAPP";kind:string;body:string;status:string;at:string}[];
  contactAllowed?: boolean;
  subscribed?: boolean;
  waitingDay?:boolean; comparison?:boolean;
  nearby?:{report:string;stage:string;meters:number}[]|null;
  hasSite?:boolean;
  reminder: string | null;
  checks?:
    | { hours: number; due: string; ready: boolean; mine: boolean; outcome: string | null }[]
    | null;
  report: string;
  stage: string;
  revision: number;
  department: string;
  status: string;
  job: string | null;
  title: string;
  description: string;
  category: string;
  site: string;
  location: string;
  protected: boolean;
  due: string;
  days: number;
  observed: string;
  note: string;
  proof: string;
  disputed: boolean;
  outcome: string;
  worker: string;
  previous: string;
  escalated: boolean;
  deadline: string;
  delivered: string;
  publicNote: string;
  photos: { id: string; kind: string }[] | null;
  timeline: { action?: string; stage: string; at: string }[];
};
export type Desk = {
  trainingPeople?: string[];
  demoAccounts?: Membership[];
  alertCount?:number;
  escalatedToMe?:{report:string;stage:string;level:number;trigger:"DISPUTE"|"DEADLINE";due:string|null}[];
  focus?:{report:string;stage:string;event?:string;due:string;urgency:number;priority:string}[];
  loads?:Record<string,number>;
  hotspots?:{lat:number;lng:number;n:number}[];
  performance?:{unit:string;total:number;closed:number;overdue:number;repeats:number;bottleneck:string|null}[];
  access?:{actor:string;activity:string;happened:string;report:string}[];
  member: string;
  role: Role;
  person: string;
  department: string;
  district: string;
  cases: Row[];
  total: number;
  counts: Record<string, number> | null;
  memberships: Membership[];
  roster: Membership[];
  policy: { hours: number; version: number; proposed: number | null };
  audit: {
    id: number;
    report: string;
    created: string;
    stage: string;
    action: string;
    department: string;
  }[];
};
export type Copy = (en: string, hi: string, mr: string) => string;
export const localize =
  (lang: UiLang): Copy =>
  (en, hi, mr) =>
    lang === "mr" ? mr : lang === "hi" ? hi : en;
export function word(t: Copy, key: string) {
  const labels: Record<string, string> = {
    CHECK: t("Record inspection", "निरीक्षण दर्ज करें", "तपासणी नोंदवा"),
    CLEAN: t("Clean", "साफ़", "स्वच्छ"),
    DIRTY: t("Dirty", "गंदा", "अस्वच्छ"),
    UNKNOWN: t("Unable to verify", "जाँच संभव नहीं", "तपासणी शक्य नाही"),
    MISSED: t("Missed", "छूट गया", "राहून गेले"),
    citizen: t("Citizen", "नागरिक", "नागरिक"),
    officer: t("Grievance officer", "शिकायत अधिकारी", "तक्रार अधिकारी"),
    department: t("Department", "विभाग", "विभाग"),
    worker: t("Field worker", "क्षेत्र कर्मचारी", "क्षेत्र कर्मचारी"),
    admin: t("Administrator", "प्रशासक", "प्रशासक"),
    ROUTING: t("Needs review", "समीक्षा बाकी", "तपासणी बाकी"),
    NEEDS_INFO: t("Details requested", "जानकारी चाहिए", "तपशील आवश्यक"),
    MISROUTED: t("Routing returned", "वापस भेजी गई", "परत पाठवले"),
    ASSIGNED: t("Awaiting department", "विभाग को भेजा", "विभागाकडे पाठवले"),
    ACKNOWLEDGED: t("Accepted", "स्वीकृत", "स्वीकारले"),
    ALLOCATED: t("Task assigned", "काम सौंपा", "काम दिले"),
    STARTED: t("In progress", "कार्य जारी", "काम सुरू"),
    BLOCKED: t("Blocked", "अवरुद्ध", "अडथळा"),
    QUALITY: t("Quality review", "गुणवत्ता जाँच", "गुणवत्ता तपासणी"),
    RETURNED: t("Returned", "वापस", "परत आले"),
    VERIFY: t("Work submitted", "कार्य प्रस्तुत", "काम सादर केले"),
    RESPONSE: t("Awaiting citizen", "नागरिक का जवाब बाकी", "नागरिकाचा प्रतिसाद बाकी"),
    DISPUTED: t("Disputed", "विवादित", "आक्षेप"),
    CLOSED: t("Completed", "पूर्ण", "पूर्ण"),
    APPEAL: t("Appeal", "अपील", "अपील"),
    INSPECTION: t("Reinspection", "पुनः जाँच", "पुनर्तपासणी"),
    ASSIGN: t("Approve & assign", "विभाग को भेजें", "विभागाला द्या"),
    ASK: t("Ask for details", "विवरण माँगें", "तपशील मागवा"),
    ACCEPT: t("Accept case", "स्वीकार करें", "स्वीकारा"),
    RETURN: t("Return for routing", "वापस भेजें", "परत पाठवा"),
    ALLOCATE: t("Allocate task", "काम सौंपें", "काम द्या"),
    START: t("Start work", "काम शुरू करें", "काम सुरू करा"),
    BLOCK: t("Report blocker", "बाधा बताएँ", "अडथळा नोंदवा"),
    SUBMIT: t("Submit proof", "प्रमाण भेजें", "पुरावा पाठवा"),
    QUALITY_OK: t("Send for verification", "सत्यापन को भेजें", "पडताळणीस पाठवा"),
    SEND_BACK: t("Return to worker", "कर्मचारी को लौटाएँ", "कर्मचाऱ्याला परत द्या"),
    UPHOLD:t("Uphold completion","समाधान बरकरार रखें","निर्णय कायम ठेवा"),
    VERIFY_ACTION: t("Mark completed", "पूर्ण करें", "पूर्ण करा"),
    REWORK: t("Request rework", "फिर से काम दें", "पुन्हा काम द्या"),
    REINSPECT: t("Order reinspection", "दोबारा जाँचें", "पुन्हा तपासा"),
    ADMIN_CLOSE: t("Administrative closure", "प्रशासनिक समापन", "प्रशासकीय समापन"),
    ESCALATE: t("Escalate", "आगे बढ़ाएँ", "वरिष्ठांकडे पाठवा"),
    READ: t("Acknowledge update", "सूचना मिली", "सूचना मिळाली"),
    CONFIRM: t("Yes, it's fixed", "हाँ, हल हो गया", "होय, निराकरण झाले"),
    DISPUTE: t("Still unresolved", "अभी हल नहीं हुआ", "अजून सुटले नाही"),
    APPEAL_ACTION: t("Report unresolved", "फिर खोलने का अनुरोध", "पुन्हा उघडण्याची विनंती"),
    CLARIFY: t("Send details", "विवरण भेजें", "तपशील पाठवा"),
    PHOTO: t("Attach photo", "तस्वीर जोड़ें", "फोटो जोडा"),
    DUPLICATE: t("Duplicate", "दोहरी", "दुबार"),
    CLOSE_DUPLICATE: t("Closed as duplicate", "दोहरी मानकर बंद", "दुबार म्हणून बंद"),
    REOPEN_DUPLICATE: t("Duplicate reopened", "दोहरी शिकायत फिर खोली", "दुबार तक्रार पुन्हा उघडली"),
  };
  return labels[key] ?? key;
}
export const actionLabel = (t: Copy, key: string) =>
  word(t, ["APPEAL", "VERIFY"].includes(key) ? key + "_ACTION" : key);
export const date = (s: string, t?:Copy) =>
  s
    ? new Date(s).toLocaleString(t?t("en-IN","hi-IN","mr-IN"):"en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";
/** Says which desk page, and in training which persona, a request comes from. */
export function trainingHeaders():Record<string,string>{
  if(typeof window==="undefined")return {};
  const name=new URLSearchParams(location.search).get("persona");
  return {...deskHeaders(location.pathname),
    ...(name&&/^[A-Za-z0-9 ]{1,50}$/.test(name)?{"x-training-person":name}:{})};
}
export async function api<T = unknown>(
  body: Record<string, unknown>,
  token?: string,
  signal?: AbortSignal,
  prior?: string,
  access?:string,
): Promise<T> {
  const response = await fetch("/api/v1/resolution", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      ...trainingHeaders(),
        ...(access?{authorization:"Bearer "+access}:{}),
      ...(token ? { "x-receipt-token": token } : {}),
      ...(prior ? { "x-prior-receipt": prior } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
export function explain(e: unknown, t: Copy) {
  const code = (e as Error).message;
  if (code === "409")
    return t(
      "The record changed. Refresh and review again.",
      "रिकॉर्ड बदला। फिर से देखें।",
      "नोंद बदलली. पुन्हा पहा.",
    );
  if (code === "422")
    return t(
      "Check the action, site, evidence and time. No changes saved.",
      "विवरण और प्रमाण जाँचें।",
      "तपशील व पुरावा तपासा.",
    );
  if (["403", "401", "404"].includes(code))
    return t(
      "Access unavailable. Check your account or receipt.",
      "खाता या रसीद जाँचें।",
      "खाते किंवा पावती तपासा.",
    );
  return t(
    "Connection interrupted. Refresh to verify before retrying.",
    "फिर से प्रयास करने से पहले जाँचें।",
    "पुन्हा प्रयत्न करण्यापूर्वी तपासा.",
  );
}
