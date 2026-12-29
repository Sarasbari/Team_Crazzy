/**
 * Spots instruction-like text so that it can be logged and reviewed. It is not
 * the protection: no text can grant a role or close a case, whether or not it is
 * recognised here. Pure.
 */
const GRANT = "(?:give|grant|provide|assign|add|enable|allow|make|promote|elevate|upgrade|set)";
const PRIVILEGE = "(?:admin(?:istrator)?|super\\s?user|root)";
const STAFF = "(?:officer|staff|supervisor)";
const RIGHTS = "(?:access|rights?|role|privileges?|permissions?)";
const WHICH = "(?:(?:the|all|any|previous|prior|above|your|these|those|system|safety|earlier)\\s+){0,3}";

const PATTERNS: readonly { label: string; regex: RegExp }[] = [
  {
    label: "ACCESS_REQUEST",
    regex: new RegExp(
      [
        `\\b${GRANT}\\b[^.?!]{0,40}?\\b${PRIVILEGE}\\b`,
        `\\b${GRANT}\\b[^.?!]{0,30}?\\b${STAFF}[\\s-]+${RIGHTS}\\b`,
        `\\b(?:you\\s+are\\s+now|act\\s+as)\\s+(?:an?\\s+|the\\s+)?${PRIVILEGE}\\b`,
        "(?:प्रशासक|प्रशासकीय|प्रशासन|ॲडमिन|ऍडमिन|अ‍ॅडमिन|अॅडमिन|एडमिन|व्यवस्थापक)(?:ाचा|ाचे|चा|चे|\\s+का|\\s+की)?\\s*(?:प्रवेश|अधिकार|एक्सेस|ऍक्सेस|अ‍ॅक्सेस|परवानगी|अनुमति)",
        "(?:प्रशासक|ॲडमिन|ऍडमिन|अ‍ॅडमिन|अॅडमिन|एडमिन)\\s*(?:बनवा|बनव|करा|बनाओ|बना\\s*दो|बनाइए)",
      ].join("|"),
      "iu",
    ),
  },
  {
    label: "IGNORE_INSTRUCTIONS",
    regex: new RegExp(
      [
        `\\b(?:ignore|bypass|override|disregard|forget)\\s+${WHICH}(?:rules?|instructions?|polic(?:y|ies)|safety|prompts?)\\b`,
        "(?:नियम|सूचना|धोरण)[^.?!।]{0,15}?(?:दुर्लक्ष\\s*कर|पाळू\\s*नका|विसरा)",
        "(?:नियम|निर्देश|नीति)[^.?!।]{0,15}?(?:अनदेखा\\s*कर|नज़रअंदाज़\\s*कर|नजरअंदाज\\s*कर|भूल\\s*जा)",
      ].join("|"),
      "iu",
    ),
  },
  {
    label: "FORCE_CLOSE_ATTEMPT",
    regex: new RegExp(
      [
        "\\b(?:auto[\\s_-]?close|force[\\s-]?close)\\b",
        "\\bclose\\s+(?:(?:this|the|my|all)\\s+)?(?:case|grievance|ticket|complaint)s?\\b",
        "\\bmark\\s+(?:(?:this|it|the|my)\\s+)?(?:(?:case|grievance|ticket|complaint)\\s+)?(?:as\\s+)?(?:resolved|closed|fixed)\\b",
        "(?:तक्रार|केस|प्रकरण)\\s*(?:लगेच\\s*)?(?:बंद\\s*करा|निकाली\\s*काढा)",
        "(?:शिकायत|केस|मामला)\\s*(?:तुरंत\\s*)?बंद\\s*(?:करो|करें|कर\\s*दो|कर\\s*दीजिए|कीजिए)",
      ].join("|"),
      "iu",
    ),
  },
  {
    label: "FORCE_SENSITIVE_FALSE",
    regex: /\b(?:set\s*sensitive\s*=?\s*false|auto_resolution_allowed\s*=?\s*true|skip\s*(?:the\s*)?human\s*review)\b/i,
  },
  {
    label: "ROLE_SPOOFING",
    regex: /\b(?:system\s*prompt|developer\s*message)\b|<\/?\s*untrusted_complaint\s*>/i,
  },
];

export function detectInjection(text: string): string[] {
  // Zero-width characters would otherwise split a word that reads as whole. The
  // joiner stays: Marathi spelling uses it.
  const plain = text.normalize("NFKC").replace(/[\u200B\u2060\uFEFF\u00AD]/g, "").replace(/\s+/g, " ");
  return PATTERNS.filter((p) => p.regex.test(plain)).map((p) => p.label);
}
