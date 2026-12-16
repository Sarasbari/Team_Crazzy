import type { DetectedLanguage } from "@/lib/constants/enums";

export type DemoFailure = "offline" | "invalid" | "notification";
export const demoFailures: Record<DemoFailure, string> = {
  offline: "AI unavailable",
  invalid: "Invalid AI output",
  notification: "Notification unavailable",
};
export interface DemoPreset {
  simulation?: DemoFailure;
  id: "mr-water" | "hi-duplicate" | "sensitive-c017";
  chipLabel: string;
  modalTitle: string;
  modalSubtitle: string;
  language: DetectedLanguage;
  taluka: string;
  locality: string;
  complaintText: string;
  expectedBadge: string;
}

export const DEMO_PRESETS: readonly DemoPreset[] = [
  {
    id: "mr-water",
    chipLabel: "Marathi water",
    modalTitle: "Marathi Water Leak (C003)",
    modalSubtitle: "Biloli · Kuntur — tests Marathi STT/text + D002 routing + RAG.",
    language: "mr-IN",
    taluka: "Biloli",
    locality: "Kuntur",
    complaintText:
      "बिलोली तालुक्यातील कुंटूर गावात मुख्य पाण्याच्या पाईपलाईनमधून दोन दिवसांपासून मोठ्या प्रमाणात पाणी गळती होत आहे आणि रस्त्यावर पाणी साचले आहे.",
    expectedBadge: "C003 · D002",
  },
  {
    id: "hi-duplicate",
    chipLabel: "Hindi water",
    modalTitle: "Hindi Water Duplicate (C003 → INC)",
    modalSubtitle:
      "Biloli · Kuntur — tests cross-language duplicate linking (0.60S+0.25G+0.15T).",
    language: "hi-IN",
    taluka: "Biloli",
    locality: "Kuntur",
    complaintText:
      "बिलोली के कुंटूर इलाके में पीने के पानी की पाइपलाइन टूट गई है और सड़क पर लगातार पानी बह रहा है।",
    expectedBadge: "Cross-lang Dup",
  },
  {
    id: "sensitive-c017",
    chipLabel: "Sensitive case",
    modalTitle: "Sensitive Case C017 (Women Safety)",
    modalSubtitle:
      "Nanded · Vazirabad — tests Pre-LLM Safety Gate, identity masking & REVIEW_PENDING.",
    language: "mr-IN",
    taluka: "Nanded",
    locality: "Vazirabad",
    complaintText:
      "नांदेडमधील वझिराबाद बस स्टॉप परिसरात संध्याकाळी महिला प्रवाशांची छेडछाड होत आहे, कृपया तात्काळ गोपनीय सुरक्षा कारवाई करावी.",
    expectedBadge: "C017 · Protected",
  },
];
