export const NANDED_TALUKAS = [
  "Nanded",
  "Ardhapur",
  "Mudkhed",
  "Bhokar",
  "Biloli",
  "Degloor",
  "Kandhar",
  "Loha",
  "Naigaon",
  "Hadgaon",
  "Kinwat",
  "Mahur",
  "Dharmabad",
  "Umri",
  "Himayatnagar",
  "Mukhed",
] as const;

export type NandedTaluka = (typeof NANDED_TALUKAS)[number];

export const NANDED_HQ_LOCALITIES = [
  "Vazirabad",
  "Wazirabad",
  "CIDCO",
  "Shivaji Nagar",
  "Taroda",
  "Itwara",
] as const;

export const TOP_28_REMAINING_LOCALITIES = [
  "Wai",
  "Islapur",
  "Bhokar Town",
  "Pimparkhed",
  "Kuntur",
  "Mughat",
  "Takli",
  "Thara",
  "Gunj",
  "Hadgaon Town",
  "Himayatnagar Town",
  "Lahan",
  "Narsi",
  "Ardhapur Town",
  "Biloli Town",
  "Dhanora",
  "Malgund",
  "Sonkhed",
  "Jamb",
  "Kinhi",
  "Ravi",
  "Bahadarpura",
  "Loha Town",
  "Malegaon",
  "Pathrad",
  "Naigaon Town",
  "Pangri",
  "Tamsa",
] as const;

/**
 * Exact 50 Sarvam saaras:v4 keyterms:
 * 16 talukas + 6 Nanded HQ localities + top 28 remaining localities by CSV frequency.
 */
export const SARVAM_NANDED_KEYTERMS: readonly string[] = [
  ...NANDED_TALUKAS,
  ...NANDED_HQ_LOCALITIES,
  ...TOP_28_REMAINING_LOCALITIES,
];

export const TALUKA_LOCALITIES: Record<NandedTaluka, readonly string[]> = {
  Ardhapur: ["Ardhapur Town", "Lahan", "Malegaon"],
  Bhokar: ["Bhokar Town", "Kinhi", "Thara"],
  Biloli: ["Biloli Town", "Gunj", "Kuntur"],
  Degloor: ["Degloor Town", "Hanegaon", "Shirur"],
  Dharmabad: ["Babulgaon", "Dharmabad Town", "Karkheli"],
  Hadgaon: ["Hadgaon Town", "Pimparkhed", "Tamsa"],
  Himayatnagar: ["Himayatnagar Town", "Pathrad", "Pota"],
  Kandhar: ["Bahadarpura", "Kandhar Town", "Pangri"],
  Kinwat: ["Dhanora", "Islapur", "Kinwat Town"],
  Loha: ["Loha Town", "Malgund", "Sonkhed"],
  Mahur: ["Anjankhed", "Mahur Town", "Wai"],
  Mudkhed: ["Barad", "Mudkhed Town", "Mughat"],
  Mukhed: ["Jamb", "Mukhed Town", "Ravi"],
  Naigaon: ["Naigaon Town", "Narsi", "Rui"],
  Nanded: ["CIDCO", "Itwara", "Shivaji Nagar", "Taroda", "Vazirabad", "Wazirabad"],
  Umri: ["Sindhi", "Takli", "Umri Town"],
};

const ALL_KNOWN_LOCALITIES = Object.values(TALUKA_LOCALITIES).flat();

const LOCALITY_TO_TALUKA = new Map<string, NandedTaluka>();
for (const [taluka, localities] of Object.entries(TALUKA_LOCALITIES) as [
  NandedTaluka,
  readonly string[],
][]) {
  for (const loc of localities) {
    LOCALITY_TO_TALUKA.set(loc.toLowerCase(), taluka);
  }
}

const CANONICAL_LOCALITY_ALIASES: Record<string, string> = {
  wazirabad: "Vazirabad",
  vazirabad: "Vazirabad",
};

const CANONICAL_LOCALITY_LOOKUP = new Map<string, string>(
  ALL_KNOWN_LOCALITIES.map((loc) => [loc.toLowerCase(), loc])
);

const CANONICAL_TALUKA_LOOKUP = new Map<string, NandedTaluka>(
  NANDED_TALUKAS.map((t) => [t.toLowerCase(), t])
);

export function normalizeTaluka(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  return CANONICAL_TALUKA_LOOKUP.get(trimmed.toLowerCase()) ?? trimmed;
}

export function normalizeLocality(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (CANONICAL_LOCALITY_ALIASES[lower]) {
    return CANONICAL_LOCALITY_ALIASES[lower];
  }
  return CANONICAL_LOCALITY_LOOKUP.get(lower) ?? trimmed;
}

export function inferTalukaFromLocality(rawLocality?: string | null): NandedTaluka | null {
  const normalized = normalizeLocality(rawLocality);
  if (!normalized) return null;
  return LOCALITY_TO_TALUKA.get(normalized.toLowerCase()) ?? null;
}

// Suggest only unambiguous names. Keep the original speech transcript untouched.
const spokenAliases: Record<string, string> = {
  वजीराबाद: "Vazirabad",
  वज़ीराबाद: "Vazirabad",
  वजिराबाद: "Vazirabad",
  वझिराबाद: "Vazirabad",
  कुंटूर: "Kuntur",
  कुंटुर: "Kuntur",
  सिडको: "CIDCO",
  "शिवाजी नगर": "Shivaji Nagar",
  तरोडा: "Taroda",
  इतवारा: "Itwara",
};
export function suggestPlace(transcript: string) {
  const words = transcript.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
  const hits = new Set<string>();
  for (const name of [...ALL_KNOWN_LOCALITIES, ...Object.keys(spokenAliases)]) {
    const key = name.toLowerCase().normalize("NFKC");
    if (
      new RegExp(
        "(^|[^\\p{L}\\p{M}])" + key + "(?=$|[^\\p{L}\\p{M}]|मध्ये|जवळ|च्या|ला|त(?:$|\\s))",
        "u"
      ).test(words)
    ) {
      hits.add(spokenAliases[name] ?? normalizeLocality(name)!);
    }
  }
  const [locality] = hits;
  const taluka = inferTalukaFromLocality(locality);
  return hits.size === 1 && locality && taluka ? { locality, taluka } : null;
}
