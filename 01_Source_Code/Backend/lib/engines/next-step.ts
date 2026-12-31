/**
 * A second department's follow-up, read from the complaint by fixed rules.
 * Used when the model is unavailable or not asked. The officer decides.
 */
export interface NextStep {
  department: string;
  title: string;
  days: number;
}

/** Water Supply and Sanitation: their repairs are the ones that break roads. */
const DIGS_UP_ROADS = new Set(["D002", "D003"]);
const ROADS = "D001";

const ENGLISH_ROAD = "(?:road|street|footpath|pavement)\\b";
const ENGLISH_HARM = "(?:damag|broke|crack|destroy|wash|cav|sunk|sink|collaps|dug)\\w*";
const ROAD_DAMAGE = new RegExp(
  [
    "pothole",
    // "damaged the road", "broke up our street"
    `${ENGLISH_HARM}\\s+(?:up\\s+|away\\s+|in\\s+)?(?:the\\s+|a\\s+|our\\s+)?${ENGLISH_ROAD}`,
    // "the road above it is broken", "the road has caved in"
    `${ENGLISH_ROAD}[^.!?।,]{0,40}?\\b(?:is|are|has|got|was)\\b[^.!?।,]{0,20}?\\b${ENGLISH_HARM}`,
    "खड्ड",
    "गड्ढ",
    "(?:रस्ता|रस्त्या|सड़क|सडक)[^.!?।]{0,60}(?:खराब|तुट|उखड|खच|धंस|टूट|फुट)",
  ].join("|"),
  "iu",
);

export function nextStepByRule(department: string, description: string): NextStep | null {
  return DIGS_UP_ROADS.has(department) && ROAD_DAMAGE.test(description)
    ? { department: ROADS, title: "Repair the damaged road", days: 5 }
    : null;
}
