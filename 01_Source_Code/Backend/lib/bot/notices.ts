/**
 * A case update sent into the chat itself, with the question and photos that go
 * with it. Meta allows this only within 24 hours of the person's last message;
 * otherwise the caller falls back to an approved template.
 */
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { logEvent } from "@/lib/observability/logger";
import type { OutboundMessage } from "@/lib/services/citizen-delivery";
import type { Lang } from "./conversation";
import { citizenByPhone, loadSession, repairPhotos, trackReport } from "./services";
import { photoReplies, waitingReply, type StatusReply } from "./status";
import { translator } from "./tracking";
import { sendReply, type Env, type Fetcher } from "./whatsapp";

/** A little inside Meta's 24 hours, so a slow send cannot miss it. */
const WINDOW_MS = 23.5 * 3_600_000;

const HEADLINES: Record<string, Record<Lang, string>> = {
  DEPARTMENT_ASSIGNED: {
    en: "🏢 A department now has your complaint.", hi: "🏢 आपकी शिकायत विभाग को सौंप दी गई है।", mr: "🏢 तुमची तक्रार विभागाकडे सोपवली आहे.",
  },
  WORK_STARTED: { en: "🔧 Work has started.", hi: "🔧 काम शुरू हो गया है।", mr: "🔧 काम सुरू झाले आहे." },
  GRIEVANCE_RESOLVED: { en: "✅ The work is reported done.", hi: "✅ काम पूरा बताया गया है।", mr: "✅ काम पूर्ण झाल्याचे कळवले आहे." },
  ANSWERED: { en: "✅ There is an answer.", hi: "✅ उत्तर आ गया है।", mr: "✅ उत्तर आले आहे." },
  NEEDS_INFO: { en: "❓ The officer needs more details.", hi: "❓ अधिकारी को और जानकारी चाहिए।", mr: "❓ अधिकाऱ्याला अधिक तपशील हवा आहे." },
  GRIEVANCE_ESCALATED: { en: "⏫ It has moved to a higher level.", hi: "⏫ इसे ऊपर के स्तर पर भेजा गया है।", mr: "⏫ ती वरच्या स्तरावर पाठवली आहे." },
  CLOSED_DUPLICATE: {
    en: "📋 It was closed as a duplicate of an earlier report.", hi: "📋 इसे पहले की शिकायत की दोहरी मानकर बंद किया गया है।", mr: "📋 ती आधीच्या तक्रारीची दुबार म्हणून बंद केली आहे.",
  },
  GRIEVANCE_REOPENED: { en: "🔁 It has been reopened.", hi: "🔁 इसे फिर खोला गया है।", mr: "🔁 ती पुन्हा उघडली आहे." },
};

/** True when the update went into the chat. Never throws. */
export async function sendChatNotice(message: OutboundMessage, env: Env, fetcher: Fetcher = fetch): Promise<boolean> {
  const headline = HEADLINES[message.kind ?? ""];
  const phone = message.address;
  if (!headline || !phone || !message.report) return false;
  try {
    const db = getSupabaseAdmin();
    const session = await loadSession(db, env, phone);
    const ref = session.reports?.find((r) => r.report === message.report);
    if (!ref || !session.seenAt || Date.now() - Date.parse(session.seenAt) > WINDOW_MS) return false;

    const lang = session.lang ?? "en";
    const t = translator(lang);
    const actor = await citizenByPhone(db, phone);
    const row = await trackReport({ db, env }, actor, ref);
    const question = row ? waitingReply(t, ref.report, row) : null;
    const photos = row?.comparison && question ? await repairPhotos({ db, env }, actor, ref) : [];
    const news: StatusReply = {
      text: `${ref.report}: ${headline[lang]}`,
      ...(question ? {} : { buttons: [{ id: "view:" + ref.report, title: t("See progress", "प्रगति देखें", "प्रगती पाहा") }] }),
    };
    for (const reply of [news, ...photoReplies(t, ref.report, photos), ...(question ? [question] : [])]) {
      await sendReply(phone, reply, env, fetcher);
    }
    return true;
  } catch (error) {
    logEvent("warn", "whatsapp.notice.not_in_chat", { error: error instanceof Error ? error.message : "unknown" });
    return false;
  }
}
