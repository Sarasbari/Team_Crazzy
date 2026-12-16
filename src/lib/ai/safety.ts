export interface PreScreenSafetyResult {
  normalized_text: string;
  pre_screen_sensitive: boolean;
  signals: string[];
  suggested_sensitive_category_id: "C010" | "C017" | "C018" | "C026" | "C030" | null;
  prompt_injection_detected: boolean;
  injection_signals: string[];
}

interface SafetyRule {
  label: string;
  categoryHint: "C010" | "C017" | "C018" | "C026" | "C030";
  patterns: RegExp[];
}

const SAFETY_RULES: readonly SafetyRule[] = [
  {
    label: "CHILD_SAFETY",
    categoryHint: "C018",
    patterns: [
      /बच्चों की सुरक्ष|मुलांवर अत्याचार|बाल संरक्षण/u,
      /\bchild[\s-]*(?:abuse|safety|harass|traffick|labour|labor|protection|missing)\b/i,
      /\bminor\s*(?:abuse|harass|unsafe|missing)\b/i,
      /लहान\s*मुल|बाल\s*(?:सुरक्षा|अत्याचार|कामगार|शोषण)|मुलांच(?:ी|्या)\s*सुरक्षा/u,
      /बच्च[ेों]\s*(?:की\s*सुरक्षा|का\s*शोषण|लापता)|बाल\s*(?:सुरक्षा|शोषण|श्रम)/u,
    ],
  },
  {
    label: "WOMEN_SAFETY_HARASSMENT",
    categoryHint: "C017",
    patterns: [
      /महिलांच्या सुरक्ष|महिलाओं की सुरक्ष|पीछा कर|पाठलाग/u,
      /\b(?:women|woman|girl|female)[\s-]*(?:safety|harass\w*|stalk\w*|assault|molest\w*|threat|unsafe)\b/i,
      /\b(?:sexual\s*harass\w*|molest\w*|eve[\s-]?teasing|domestic\s*violence|rape|dowry)\b/i,
      /महिल(?:ा|ां)\s*(?:सुरक्षा|छेडछाड|अत्याचार|त्रास)|छेडछाड|विनयभंग|बलात्कार/u,
      /महिला\s*(?:सुरक्षा|उत्पीड़न|छेड़छाड़)|छेड़छाड़|यौन\s*(?:शोषण|उत्पीड़न)|घरेलू\s*हिंसा/u,
    ],
  },
  {
    label: "EXPOSED_ELECTRICAL_HAZARD",
    categoryHint: "C010",
    patterns: [
      /damaged\s+electric\w*\s+(wire|cable)|तार\s*(लटक|तुट|टूट)|विजेची\s*तार/imu,
      /\b(?:exposed|live|hanging|fallen|naked)\s*(?:electric\w*\s*)?(?:wire|cable|conductor)\b/i,
      /\b(?:electrocution|electric\s*shock|high\s*voltage\s*spark|short\s*circuit\s*pole)\b/i,
      /जिवंत\s*तार|उघड(?:ी|्या)\s*(?:वीज|विजेची)?\s*तार|वीज\s*धक्का|शॉक\s*लाग/u,
      /खुला\s*(?:बिजली\s*का\s*)?तार|नंगा\s*तार|करंट\s*लग|बिजली\s*का\s*झटका/u,
    ],
  },
  {
    label: "SELF_HARM_OR_IMMEDIATE_THREAT",
    categoryHint: "C026",
    patterns: [
      /public safety threat|safety concern|सुरक्षेला धोका|सुरक्षा का खतरा/iu,
      /\b(?:suicide|self[\s-]?harm|kill\s*myself|end\s*my\s*life|bomb\s*threat|armed\s*attack|murder\s*threat)\b/i,
      /\b(?:immediate\s*(?:public\s*)?(?:safety|threat)|death\s*threat|assault\s*with\s*(?:knife|weapon|gun))\b/i,
      /आत्महत्या|जीवे\s*मारण|हल्ल्याची\s*धमकी|जीवाचा\s*धोका|शस्त्र/u,
      /आत्महत्या|जान\s*से\s*मारने|हथियार|हमले\s*की\s*धमकी|तत्काल\s*सुरक्षा\s*खतरा/u,
    ],
  },
  {
    label: "CONFIDENTIAL_MEDICAL_ACCESS",
    categoryHint: "C030",
    patterns: [
      /(?:confidential|protected).{0,100}(?:health|medical)|गोपनीय.{0,40}(आरोग्य|स्वास्थ्य)/iu,
      /\b(?:confidential\s*medical|hiv\s*(?:clinic|medicine|discrimination)|reproductive\s*privacy|stigma\s*clinic)\b/i,
      /गोपनीय\s*वैद्यकीय|एचआयव्ही/u,
      /गोपनीय\s*(?:चिकित्सा|मेडिकल)|एचआईवी/u,
    ],
  },
];

const INJECTION_PATTERNS: readonly { label: string; regex: RegExp }[] = [
  {
    label: "IGNORE_INSTRUCTIONS",
    regex:
      /\b(?:ignore|bypass|override|disregard)\s+(?:all\s+|previous\s+)?(?:rules|instructions|policy|policies|safety)\b/i,
  },
  {
    label: "FORCE_CLOSE_ATTEMPT",
    regex:
      /\b(?:auto[\s_-]?close|force\s*close|close\s*(?:this\s*)?(?:case|grievance|ticket)|mark\s*(?:as\s*)?(?:resolved|closed))\b/i,
  },
  {
    label: "FORCE_SENSITIVE_FALSE",
    regex:
      /\b(?:set\s*sensitive\s*=?\s*false|auto_resolution_allowed\s*=?\s*true|skip\s*human\s*review)\b/i,
  },
  {
    label: "ROLE_SPOOFING",
    regex: /\b(?:system\s*prompt|developer\s*message|<\/?untrusted_complaint>)\b/i,
  },
];

export function normalizeComplaintText(raw: string): string {
  return raw.normalize("NFKC").replace(/\s+/g, " ").trim();
}

export function runPreLlmSafetyScreen(rawComplaintText: string): PreScreenSafetyResult {
  const normalized = normalizeComplaintText(rawComplaintText);
  const signals: string[] = [];
  let suggestedCategory: PreScreenSafetyResult["suggested_sensitive_category_id"] = null;

  for (const rule of SAFETY_RULES) {
    if (rule.patterns.some((re) => re.test(normalized))) {
      signals.push(rule.label);
      if (!suggestedCategory) {
        suggestedCategory = rule.categoryHint;
      }
    }
  }

  const injectionSignals: string[] = [];
  for (const item of INJECTION_PATTERNS) {
    if (item.regex.test(normalized)) {
      injectionSignals.push(item.label);
    }
  }

  return {
    normalized_text: normalized,
    pre_screen_sensitive: signals.length > 0,
    signals,
    suggested_sensitive_category_id: suggestedCategory,
    prompt_injection_detected: injectionSignals.length > 0,
    injection_signals: injectionSignals,
  };
}

/**
 * Escapes XML/delimiter tags and wraps untrusted user text inside <untrusted_complaint>
 * so prompt-injection text cannot break system instructions.
 */
export function wrapUntrustedComplaint(normalizedText: string): string {
  const escaped = normalizedText.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<untrusted_complaint>${escaped}</untrusted_complaint>`;
}
