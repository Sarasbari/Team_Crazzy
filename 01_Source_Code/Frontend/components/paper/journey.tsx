"use client";
import {
  Building2,
  Check,
  ClipboardCheck,
  HardHat,
  MailCheck,
  RefreshCw,
  Send,
} from "lucide-react";
import { date, word, type Copy, type Row } from "../resolution/model";

const phases = [
  ["ROUTING", "NEEDS_INFO", "MISROUTED"],
  ["ASSIGNED", "ACKNOWLEDGED"],
  ["ALLOCATED", "STARTED", "BLOCKED", "RETURNED"],
  ["QUALITY", "VERIFY", "INSPECTION", "APPEAL", "DISPUTED"],
  ["RESPONSE", "CLOSED"],
];

function nextStep(t: Copy, stage: string) {
  switch (stage) {
    case "NEEDS_INFO":
      return t(
        "The officer needs a few more details. Reply below.",
        "अधिकारी ने जानकारी माँगी है। नीचे उत्तर दें।",
        "अधिकाऱ्यांनी माहिती मागितली आहे. खाली उत्तर द्या.",
      );
    case "MISROUTED":
      return t(
        "An officer is checking which department can help.",
        "सही विभाग की जाँच जारी है।",
        "योग्य विभाग ठरवला जात आहे.",
      );
    case "ROUTING":
      return t(
        "Your report is with the district office for review.",
        "आपकी शिकायत ज़िला कार्यालय में समीक्षा के लिए है।",
        "तक्रार जिल्हा कार्यालयात तपासणीसाठी आहे.",
      );
    case "ASSIGNED":
      return t(
        "The department has received your report and needs to accept it.",
        "विभाग की स्वीकृति बाकी है।",
        "विभागाची स्वीकृती बाकी आहे.",
      );
    case "ACKNOWLEDGED":
      return t(
        "The department has accepted your report. A field team will be assigned next.",
        "विभाग ने स्वीकार किया। अब टीम को काम मिलेगा।",
        "विभागाने स्वीकारले. आता पथक नेमले जाईल.",
      );
    case "ALLOCATED":
      return t(
        "A field worker has been assigned to your report.",
        "कर्मचारी को काम सौंपा गया है।",
        "कर्मचाऱ्याला काम दिले आहे.",
      );
    case "STARTED":
      return t(
        "The field team has started work. The department will check the result.",
        "काम शुरू हो गया है। विभाग इसकी जाँच करेगा।",
        "काम सुरू झाले आहे. विभाग तपासणी करेल.",
      );
    case "RETURNED":
    case "BLOCKED":
      return t(
        "The team needs to resolve an issue before work can continue.",
        "काम आगे बढ़ने से पहले एक बाधा दूर करनी है।",
        "काम पुढे नेण्यासाठी अडथळा दूर करावा लागेल.",
      );
    case "QUALITY":
      return t(
        "The field team has submitted its work. A supervisor is checking it before the officer signs off.",
        "टीम ने काम जमा किया है। अधिकारी की मंजूरी से पहले पर्यवेक्षक जाँच करेंगे।",
        "पथकाने काम सादर केले आहे. अधिकाऱ्याच्या मंजुरीपूर्वी पर्यवेक्षक तपासतील.",
      );
    case "VERIFY":
      return t(
        "The field team submitted its work. Your officer will check the result.",
        "टीम ने काम प्रस्तुत किया। अब अधिकारी जाँच करेंगे।",
        "पथकाने काम सादर केले. आता अधिकारी तपासतील.",
      );
    case "RESPONSE":
      return t(
        "Review the update below and tell us whether the issue is fixed.",
        "नीचे जानकारी देखकर बताएँ कि समस्या हल हुई या नहीं।",
        "खालील माहिती पाहून समस्या सुटली का ते सांगा.",
      );
    case "CLOSED":
      return t(
        "Keep this receipt. You can request another review if the issue returns.",
        "रसीद रखें। समस्या लौटे तो फिर समीक्षा माँगें।",
        "पावती ठेवा. समस्या पुन्हा आल्यास पुनरावलोकन मागा.",
      );
    default:
      return t(
        "Your report is back with the officer for another review.",
        "अधिकारी फिर से समीक्षा करेंगे।",
        "अधिकारी पुन्हा तपासतील.",
      );
  }
}

export function Journey({
  row,
  t,
  report,
  refresh,
  busy,
  submitted,
}: {
  row?: Row;
  t: Copy;
  report: string;
  refresh: () => void;
  busy: boolean;
  submitted: boolean;
}) {
  const stage = row?.stage;
  const index = phases.findIndex((group) => group.includes(stage ?? ""));
  // Nothing was done on a duplicate, so it shows no finished steps.
  const duplicate = stage === "CLOSED" && row?.outcome === "DUPLICATE";
  const labels = [
    t("Reported", "दर्ज", "नोंद"),
    t("Department", "विभाग", "विभाग"),
    t("Fieldwork", "कार्य", "काम"),
    t("Review", "जाँच", "तपासणी"),
    t("Resolution", "समाधान", "निराकरण"),
  ];
  const artwork = !row
    ? "receipt"
    : row.protected
      ? "protected"
      : index === 4
        ? "chapter-4"
        : index === 3
          ? row.department === "D002"
            ? "chapter-3"
            : "check"
          : index === 2
            ? "chapter-3"
            : index === 1
              ? "chapter-2"
              : "chapter-1";
  return (
    <>
      <section className="pj-hero">
        <div>
          <div className="pc-eyebrow">
            {t("Complaint", "शिकायत", "तक्रार")} <b>{report}</b>
          </div>
          <h1 aria-live="polite">
            {stage
              ? word(t, duplicate ? "DUPLICATE" : stage)
              : submitted
                ? t("Report received", "शिकायत दर्ज हुई", "तक्रार नोंदवली")
                : t("Your receipt", "आपकी रसीद", "तुमची पावती")}
            <i>.</i>
          </h1>
          <p>
            {duplicate
              ? t(
                  "This was closed because an earlier report covers it. The officer’s note is below.",
                  "पहले की शिकायत में यह शामिल होने से इसे बंद किया गया। अधिकारी की टिप्पणी नीचे है।",
                  "आधीच्या तक्रारीत हे येत असल्याने बंद केले. अधिकाऱ्यांची टीप खाली आहे.",
                )
              : stage
              ? nextStep(t, stage)
              : t(
                  "Keep your receipt and private code to follow the work and review the result.",
                  "प्रगति देखने के लिए रसीद और निजी कोड रखें।",
                  "प्रगती पाहण्यासाठी पावती आणि खाजगी कोड ठेवा.",
                )}
          </p>
          <div className="pj-tools">
            <button type="button" className="pj-progress" disabled={busy} onClick={refresh}>
              {row ? <RefreshCw size={17} /> : <Send size={17} />}
              {t("View progress", "प्रगति देखें", "प्रगती पहा")}
            </button>
            {row?.due && !["RESPONSE", "CLOSED"].includes(row.stage) && (
              <div>
                <small>{t("Service target", "सेवा की समय सीमा", "सेवेची मुदत")}</small>
                <strong>{date(row.due,t)} IST</strong>
              </div>
            )}
          </div>
        </div>
        <div
          className="pj-scene"
          key={stage}
          aria-hidden
          style={{ backgroundImage: "url(/paper/" + artwork + ".webp)" }}
        >
          <svg viewBox="0 0 200 80">
            <path
              d="M1 70Q50 80 68 45T41 36Q37 72 155 16"
              fill="none"
              stroke="#d95328"
              strokeWidth="1.6"
              strokeDasharray="6 5"
            />
          </svg>
          <span />
          {index === 3 && artwork === "chapter-3" && <div className="pj-inspect" />}
        </div>
      </section>
      {row && index >= 0 && !duplicate && (
        <ol className="pj-path" aria-label={t("Report progress", "प्रगति", "प्रगती")}>
          {[Send, Building2, HardHat, ClipboardCheck, MailCheck].map((Icon, i) => (
            <li
              key={i}
              aria-current={i === index ? "step" : undefined}
              data-past={i < index || stage === "CLOSED"}
            >
              <span>
                {i < index || stage === "CLOSED" ? <Check size={20} /> : <Icon size={19} />}
              </span>
              {labels[i]}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
