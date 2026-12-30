/**
 * "Where is my report?" and the replies the portal allows: confirm a fix, say it
 * is still broken, or answer an officer. Wording comes from the portal.
 */
import { publicLabel } from "../../components/citizen/public-label";
import { word } from "../../components/resolution/model";
import { catalogLabel } from "../i18n/catalog";
import type { Translate } from "../engines/report-prompts";

export interface FiledRef {
  report: string;
  /** Idempotency key the report was filed with; its receipt code derives from it. */
  key: string;
  category: string;
}
export interface Tracked {
  stage: string;
  department?: string | null;
  publicNote?: string | null;
  outcome?: string | null;
  disputed?: boolean | null;
  protected?: boolean;
}
export type CitizenAction = "CONFIRM" | "DISPUTE" | "APPEAL" | "CLARIFY";
export interface StatusReply {
  text: string;
  buttons?: { id: string; title: string }[];
}

/** Reports shown at once, newest first. */
export const SHOWN = 5;

export const isStatusCommand = (value: string): boolean =>
  /^(status|my reports|स्थिती|स्थिति|माझ्या तक्रारी|मेरी शिकायतें)[.?।! ]*$/iu.test(value.trim());

/** What the citizen may do now, as on the portal's tracking page. */
export function choices(row: Tracked): { confirm?: true; unresolved?: "DISPUTE" | "APPEAL"; answer?: true } {
  if (row.stage === "NEEDS_INFO") return { answer: true };
  if (row.stage === "RESPONSE") return row.disputed ? {} : { confirm: true, unresolved: "DISPUTE" };
  if (row.stage === "CLOSED" && row.outcome === "OFFICER_COMPLETED") return { confirm: true, unresolved: "APPEAL" };
  return {};
}

export function statusReplies(
  t: Translate,
  rows: { ref: FiledRef; row: Tracked | null }[],
  categoryName: (id: string) => string,
): StatusReply[] {
  const list = rows.map(({ ref, row }) => {
    const department = row?.department ? " · " + publicLabel(t, row.department) : "";
    const stage = row ? word(t, row.stage) + department : t("Received", "मिल गई", "मिळाली");
    // As under the portal's "My cases", a private report does not show what it is about.
    const about = row && !row.protected ? ` · ${catalogLabel(t, ref.category, categoryName(ref.category))}` : "";
    return `${ref.report}${about}\n${stage}`;
  });
  const waiting = rows.flatMap(({ ref, row }): StatusReply[] => {
    if (!row) return [];
    const can = choices(row);
    const note = row.publicNote ? `\n“${row.publicNote}”` : "";
    if (can.answer) {
      return [{
        text: `${ref.report}: ${t("The officer needs more details.", "अधिकारी को और जानकारी चाहिए।", "अधिकाऱ्याला अधिक तपशील हवा आहे.")}${note}`,
        buttons: [{ id: "answer:" + ref.report, title: t("Answer", "जवाब दें", "उत्तर द्या") }],
      }];
    }
    if (!can.confirm) return [];
    return [{
      text: `${ref.report}: ${t("The work is reported done. Is it fixed?", "काम पूरा बताया गया है। क्या ठीक हो गया?", "काम पूर्ण झाल्याचे कळवले आहे. दुरुस्त झाले का?")}${note}`,
      buttons: [
        { id: "fix:" + ref.report, title: t("Yes, fixed", "हाँ, ठीक है", "हो, झाले") },
        { id: "unfixed:" + ref.report, title: t("Still not fixed", "अभी ठीक नहीं", "अजून नाही") },
      ],
    }];
  });
  return [{ text: [t("Your reports:", "आपकी शिकायतें:", "तुमच्या तक्रारी:"), ...list].join("\n\n") }, ...waiting];
}
