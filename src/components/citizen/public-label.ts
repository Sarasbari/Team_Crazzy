import {catalogLabel} from "@/lib/i18n/catalog";
import type {Copy} from "../resolution/model";

// Public display names from the category master and department directory.
const names: Record<string,string> = {
  "D001": "Public Works Department",
  "D002": "Water Supply Department",
  "D003": "Sanitation Department",
  "D004": "Public Health Department",
  "D005": "Electricity Distribution Department",
  "D006": "Revenue Department",
  "D007": "Rural Development Department",
  "D008": "Municipal Administration",
  "D009": "Women and Child Development Department",
  "D010": "Social Justice Department",
  "D011": "Education Department",
  "D012": "Transport Department",
  "D013": "Agriculture Department",
  "D014": "Animal Husbandry Department",
  "D015": "Food and Civil Supplies Department",
  "D016": "Police / Public Safety Liaison",
  "D017": "District Women Support Cell",
  "D018": "District Child Protection Unit",
  "D019": "Disaster Management Cell",
  "D020": "District Grievance Coordination Cell",
  "C001": "Potholes / damaged roads",
  "C002": "Footpath / sidewalk damage",
  "C003": "Pipeline leakage",
  "C004": "Irregular water supply",
  "C005": "Water quality concern",
  "C006": "Missed waste collection",
  "C007": "Open dumping / litter",
  "C008": "Blocked drainage",
  "C009": "Streetlight not working",
  "C010": "Exposed wire / electrical hazard",
  "C011": "Public health centre facility issue",
  "C012": "Unsafe public sanitation condition",
  "C013": "Delayed certificate / record service",
  "C014": "Land record correction request",
  "C015": "Gram panchayat service issue",
  "C016": "Public park / public space maintenance",
  "C017": "Women safety / harassment concern",
  "C018": "Child safety / protection concern",
  "C019": "Welfare scheme application delay",
  "C020": "Government school infrastructure issue",
  "C021": "Bus stop / public transport facility issue",
  "C022": "Agricultural extension service request",
  "C023": "Irrigation support / canal maintenance",
  "C024": "Veterinary service access issue",
  "C025": "Ration shop service grievance",
  "C026": "Threat / immediate public safety concern",
  "C027": "Localised flooding / storm damage",
  "C028": "Complaint routed to wrong department",
  "C029": "Repeated unresolved civic issue",
  "C030": "Confidential medical-service access concern"
};
export function publicLabel(t:Copy,code:string){
 return catalogLabel(t,code,names[code]??t("District services","जिला सेवाएँ","जिल्हा सेवा"));
}

// Only adapt the built-in demo notice. Never rewrite an actual publication.
export function sampleNotice(office:string|null|undefined,body:string){
 if(office!=="Nanded training office")return body;
 return body.replace(/^(\d+) reports in the training history belong to the Water Supply Department\. Use C003 for a pipeline leak\.$/u,
 "$1 sample reports concern water supply. To report a leak, describe where the pipe is leaking.");
}
