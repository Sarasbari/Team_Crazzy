import type {Copy} from "./model";

export function alertNames(t:Copy){
  const events:Record<string,string>={
    SLA_SUPERVISOR:t("Supervisor escalation","पर्यवेक्षक को सूचना","पर्यवेक्षकाला सूचना"),
    SLA_DEPARTMENT_HEAD:t("Department head escalation","विभाग प्रमुख को सूचना","विभाग प्रमुखांना सूचना"),
    SLA_PREDICTED:t("At risk","विलंब की आशंका","विलंबाचा धोका"),
    RECURRENCE_REVIEW:t("Repeated issue","बार-बार शिकायत","वारंवार तक्रार"),
    SLA_BREACHED:t("Deadline missed","समय सीमा पार","मुदत संपली")};
  return events;
}

export function staffName(t:Copy,name:string){
  const demo=/^(Crew|Relief|Lead) D\d{3}$/.exec(name);
  if(!demo)return name;
  return demo[1]==="Crew"?t("Field team","फील्ड टीम","क्षेत्रीय पथक"):
    demo[1]==="Relief"?t("Backup team","सहायक टीम","राखीव पथक"):t("Department head","विभाग प्रमुख","विभाग प्रमुख");
}

export function dueDate(t:Copy,value:string){
  return value?new Date(value).toLocaleString(t("en-IN","hi-IN","mr-IN"),{
    timeZone:"Asia/Kolkata",day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit"
  }):"—";
}
