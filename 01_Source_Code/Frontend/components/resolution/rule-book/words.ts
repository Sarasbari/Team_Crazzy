/** Plain words for what happens to a report, in all three languages. */
import type { Effect } from "@/lib/policy-pack/proof";
import type { Copy } from "../model";

export const EFFECTS: readonly Effect[] = ["department", "deadline", "question", "held", "same"];

export const effectName = (t: Copy, effect: Effect): string =>
  ({
    department: t("Moves department", "विभाग बदलता है", "विभाग बदलतो"),
    deadline: t("New deadline only", "केवल नई समय-सीमा", "फक्त नवी मुदत"),
    question: t("New questions only", "केवल नए प्रश्न", "फक्त नवे प्रश्न"),
    held: t("Held for an officer", "अधिकारी के लिए रोका", "अधिकाऱ्यासाठी थांबवले"),
    same: t("No change", "कोई बदलाव नहीं", "बदल नाही"),
  })[effect];

export const heldReason = (t: Copy, code: string): string =>
  ({
    WORK_AWAITING_REVIEW: t(
      "Finished work is waiting for review, so the department stays.",
      "पूरा हुआ काम जाँच की प्रतीक्षा में है, इसलिए विभाग वही रहा।",
      "पूर्ण झालेले काम तपासणीच्या प्रतीक्षेत आहे, म्हणून विभाग तोच राहिला.",
    ),
    SHARED_WORK_ORDER: t(
      "It shares a work order with another report, so the department stays.",
      "इसका कार्य आदेश दूसरी शिकायत के साथ साझा है, इसलिए विभाग वही रहा।",
      "याचा कार्यादेश दुसऱ्या तक्रारीसोबत सामायिक आहे, म्हणून विभाग तोच राहिला.",
    ),
    SITE_WORK_ORDER: t(
      "Its work order is tied to a site, so the department stays.",
      "कार्य आदेश स्थल से जुड़ा है, इसलिए विभाग वही रहा।",
      "कार्यादेश ठिकाणाशी जोडलेला आहे, म्हणून विभाग तोच राहिला.",
    ),
    CATEGORY_NOT_IN_VERSION: t(
      "This version has no rule for its category, so nothing changes.",
      "इस संस्करण में इसकी श्रेणी का नियम नहीं है, इसलिए कुछ नहीं बदला।",
      "या आवृत्तीत याच्या प्रकाराचा नियम नाही, म्हणून काहीही बदलले नाही.",
    ),
  })[code] ?? code;

export function formatDay(t: Copy, day: string): string {
  if (!day) return "—";
  const locale = t("en-IN", "hi-IN", "mr-IN");
  return new Date(day + "T00:00:00Z").toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
