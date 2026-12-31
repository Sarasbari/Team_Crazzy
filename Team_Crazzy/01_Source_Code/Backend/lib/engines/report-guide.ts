import type {reportFields} from "./report-chat";

export type UrgencyAlert="wire"|"gas"|"fire"|"flood"|"fall";

// Ordered by how fast the danger can hurt someone. A tip is advice, never a verified emergency.
const dangers:[UrgencyAlert,RegExp][]=[
 ["wire",/live wire|exposed wire|electric shock|खुली तार|उघडी तार|करंट|विजेचा धक्का/i],
 ["gas",/gas leak|गॅस गळती|गैस (?:रिसाव|लीक)/i],
 ["fire",/\bfire\b(?!\s*(?:station|brigade))|आग (?:लगी|लागली)/i],
 ["flood",/flood|water (?:is )?(?:entering|inside) (?:our |the )?(?:house|home)|घर(?:ों)? में पानी|घरात पाणी|बाढ़|महापूर|पूर आला/i],
 ["fall",/open manhole|wall (?:has )?collapsed|खुला (?:मैनहोल|चैंबर)|उघडे (?:मॅनहोल|चेंबर)|भिंत कोसळली|दीवार गिर/i],
];

export function urgencyAlert(text:string):UrgencyAlert|null{
 return dangers.find(([,pattern])=>pattern.test(text))?.[0]??null;
}

export type ChecklistItem={key:"problem"|"location"|"since"|"impact"|"evidence";done:boolean};

export function reportChecklist(fields:ReturnType<typeof reportFields>,category:string,attached:number):ChecklistItem[]{
 const items:ChecklistItem[]=[
  {key:"problem",done:!!category},
  {key:"location",done:!!fields.location},
  {key:"since",done:!!fields.since},
  {key:"impact",done:!!fields.impact},
 ];
 if(fields.evidence!=="none")items.push({key:"evidence",done:attached>0});
 return items;
}
