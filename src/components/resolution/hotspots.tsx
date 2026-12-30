"use client";
import { useEffect, useState } from "react";

import { catalogLabel } from "@/lib/i18n/catalog";
import { matchReview, type Hotspot, type HotspotFamily, type Incident } from "@/lib/engines/hotspots";
import { explain, trainingHeaders, type Copy } from "./model";

interface Review {
  key: string;
  decision: "APPROVED" | "DISMISSED";
  department: string | null;
  due: string | null;
  reason: string;
  reviewer: string;
}

interface View {
  recurring: Hotspot[];
  recurringTotal: number;
  single: Hotspot[];
  departments: { id: string; name: string }[];
  reviews: Review[];
}

async function hotspots(body: Record<string, unknown>): Promise<View> {
  const response = await fetch("/api/v1/resolution/hotspots", {
    method: "POST",
    headers: { "content-type": "application/json", ...trainingHeaders() },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}

/** A calendar date with its year: these patterns span several years. */
const day = (value: string, t: Copy) =>
  new Date(value.slice(0, 10) + "T00:00:00Z").toLocaleDateString(t("en-IN", "hi-IN", "mr-IN"), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const causeText = (t: Copy, family: HotspotFamily) =>
  ({
    "water-road": t(
      "May point to a damaged or ageing water pipe under this stretch. Inspect the pipe, its joints and the road above it.",
      "इस हिस्से के नीचे पाइप खराब या पुरानी हो सकती है। पाइप, जोड़ और ऊपर की सड़क की जाँच करें।",
      "या भागाखालील पाइप खराब किंवा जुनी असू शकते. पाइप, सांधे आणि वरील रस्ता तपासा.",
    ),
    drainage: t(
      "May point to a blocked or undersized drain. Inspect the drain line and where it discharges.",
      "नाली अवरुद्ध या छोटी हो सकती है। नाली और निकास की जाँच करें।",
      "नाली तुंबलेली किंवा अपुरी असू शकते. नाली आणि निचरा तपासा.",
    ),
    same: t(
      "May point to a cause the earlier repair did not remove. Inspect the site before repairing again.",
      "पिछली मरम्मत से कारण दूर न हुआ हो सकता है। दोबारा मरम्मत से पहले स्थल जाँचें।",
      "मागील दुरुस्तीने कारण दूर झाले नसावे. पुन्हा दुरुस्तीपूर्वी जागा तपासा.",
    ),
  })[family];

function Timeline({ t, incidents }: { t: Copy; incidents: Incident[] }) {
  return (
    <ol>
      {incidents.map((incident, index) => (
        <li key={incident.reports[0]!.report}>
          <strong>
            {t("Incident", "घटना", "घटना")} {index + 1}
          </strong>
          {incident.daysAfterRepair !== null && (
            <>
              {" "}
              · {t("came back", "फिर हुई", "पुन्हा झाली")} {incident.daysAfterRepair}{" "}
              {t("days after repair", "दिन बाद", "दिवसांनी")}
            </>
          )}
          <ul>
            {incident.reports.map((r) => (
              <li key={r.report}>
                {r.report} · {catalogLabel(t, r.category, r.categoryName)} · {r.locality}, {r.taluka} ·{" "}
                {t("reported", "दर्ज", "नोंदवले")} {day(r.filed, t)}
                {r.repaired
                  ? ` · ${t("repaired", "मरम्मत", "दुरुस्ती")} ${day(r.repaired, t)}`
                  : ` · ${t("no repair recorded", "मरम्मत दर्ज नहीं", "दुरुस्ती नोंद नाही")}`}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function Decision({
  t,
  view,
  spot,
  busy,
  decide,
}: {
  t: Copy;
  view: View;
  spot: Hotspot;
  busy: boolean;
  decide: (body: Record<string, unknown>) => void;
}) {
  const [reason, setReason] = useState("");
  const [department, setDepartment] = useState("");
  const [due, setDue] = useState("");
  const found = matchReview(spot, view.reviews);
  const review = found?.review;
  const decided = review && (
      <p role="status">
        <strong>
          {review.decision === "APPROVED"
            ? t("Preventive inspection approved", "निवारक निरीक्षण स्वीकृत", "प्रतिबंधात्मक तपासणी मंजूर")
            : t("Dismissed", "खारिज", "फेटाळले")}
        </strong>
        {review.decision === "APPROVED" &&
          ` · ${view.departments.find((d) => d.id === review.department)?.name ?? review.department} · ${day(review.due!, t)}`}
        {` · ${review.reviewer}: ${review.reason}`}
      </p>
  );
  if (found && !found.newReports.length) return decided;
  const short = reason.trim().length < 5;
  return (
    <div>
      {decided}
      {found && (
        <p role="alert">
          {t("Reported again since this decision", "इस निर्णय के बाद फिर शिकायत", "या निर्णयानंतर पुन्हा तक्रार")}:{" "}
          {found.newReports.join(", ")}
        </p>
      )}
      <label>
        {t("Reason", "कारण", "कारण")}
        <textarea maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className="rv-flex">
        <label>
          {t("Inspecting department", "निरीक्षण विभाग", "तपासणी विभाग")}
          <select value={department} onChange={(e) => setDepartment(e.target.value)}>
            <option value="">{t("Choose", "चुनें", "निवडा")}</option>
            {view.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Inspect by", "निरीक्षण तिथि", "तपासणी तारीख")}
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      </div>
      <div className="rv-flex">
        <button
          type="button"
          className="rv-primary"
          disabled={busy || short || !department || !due}
          onClick={() => decide({ op: "approve", key: spot.key, reason, department, due })}
        >
          {t("Approve inspection", "निरीक्षण स्वीकृत करें", "तपासणी मंजूर करा")}
        </button>
        <button
          type="button"
          disabled={busy || short}
          onClick={() => decide({ op: "dismiss", key: spot.key, reason })}
        >
          {t("Dismiss", "खारिज करें", "फेटाळा")}
        </button>
      </div>
    </div>
  );
}

const PAGE = 5;

/** Problems that came back after a repair, for an officer to review. */
export function RecurringHotspots({ t }: { t: Copy }) {
  const [view, setView] = useState<View>();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [place, setPlace] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || view) return;
    let active = true;
    hotspots({ op: "list" })
      .then((data) => {
        if (active) setView(data);
      })
      .catch((e) => {
        if (active) setError(explain(e, t));
      });
    return () => {
      active = false;
    };
  }, [open, view, t]);

  async function decide(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      setView(await hotspots(body));
    } catch (e) {
      setError(explain(e, t));
    } finally {
      setBusy(false);
    }
  }

  const here = (spot: Hotspot) =>
    (spot.locality + " " + spot.taluka).toLowerCase().includes(place.trim().toLowerCase());
  const recurring = view?.recurring.filter(here) ?? [];
  const single = view?.single.filter(here) ?? [];

  return (
    <details className="rv-card" data-hotspots="officer" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {t("Recurring hotspots", "बार-बार होने वाली समस्याएँ", "वारंवार होणाऱ्या समस्या")}
        {view && ` (${view.recurringTotal})`}
      </summary>
      {error && <p role="alert">{error}</p>}
      {!view && !error && <progress />}
      {view && (
        <>
          <p>
            {t(
              "Flagged only when a new report follows an earlier repair within a year. Reports filed before the repair are one incident.",
              "तभी चिह्नित जब एक वर्ष के भीतर मरम्मत के बाद नई शिकायत आए। मरम्मत से पहले की शिकायतें एक घटना हैं।",
              "दुरुस्तीनंतर एका वर्षात नवीन तक्रार आल्यासच नोंद. दुरुस्तीपूर्वीच्या तक्रारी एकच घटना आहेत.",
            )}
          </p>
          <label>
            {t("Find a locality", "इलाका खोजें", "परिसर शोधा")}
            <input type="search" value={place} onChange={(e) => setPlace(e.target.value)} />
          </label>
          {recurring.length === 0 && (
            <p>{t("No recurring problem found.", "कोई दोहराव नहीं मिला।", "पुनरावृत्ती आढळली नाही.")}</p>
          )}
          {(all ? recurring : recurring.slice(0, PAGE)).map((spot) => (
            <article key={spot.key} className="rv-card" data-hotspot={spot.locality}>
              <h3>
                {spot.locality}, {spot.taluka} · {spot.incidents.length}{" "}
                {t("separate incidents", "अलग घटनाएँ", "वेगळ्या घटना")}
              </h3>
              <Timeline t={t} incidents={spot.incidents} />
              <p>
                <strong>{t("Possible cause", "संभावित कारण", "संभाव्य कारण")}:</strong> {causeText(t, spot.family)}
              </p>
              <p>
                <strong>{t("Not certain", "निश्चित नहीं", "निश्चित नाही")}:</strong>{" "}
                {t(
                  "The same locality does not prove the same spot or pipe, and dates alone do not show why it returned. Confirm on site.",
                  "एक ही इलाका एक ही जगह या पाइप साबित नहीं करता, और तिथियाँ कारण नहीं बतातीं। स्थल पर पुष्टि करें।",
                  "एकच परिसर म्हणजे तीच जागा किंवा पाइप असे नाही, आणि तारखांवरून कारण कळत नाही. जागेवर खात्री करा.",
                )}
              </p>
              <Decision t={t} view={view} spot={spot} busy={busy} decide={(body) => void decide(body)} />
            </article>
          ))}
          {recurring.length > PAGE && (
            <button type="button" onClick={() => setAll((old) => !old)}>
              {all ? t("Show fewer", "कम दिखाएँ", "कमी दाखवा") : `${t("Show more", "और दिखाएँ", "आणखी दाखवा")} (${recurring.length - PAGE})`}
            </button>
          )}
          {single.length > 0 && (
            <details data-hotspots="single">
              <summary>
                {t("Not recurring: several reports, one incident", "दोहराव नहीं: कई शिकायतें, एक घटना", "पुनरावृत्ती नाही: अनेक तक्रारी, एक घटना")} ({single.length})
              </summary>
              {single.map((spot) => (
                <article key={spot.key} data-hotspot={spot.locality}>
                  <h3>
                    {spot.locality}, {spot.taluka} · {spot.incidents[0]!.reports.length}{" "}
                    {t("reports", "शिकायतें", "तक्रारी")}
                  </h3>
                  <p>
                    {t(
                      "All were filed before the repair finished, so they describe one problem. Nothing shows it came back.",
                      "सभी मरम्मत पूरी होने से पहले दर्ज हुईं, इसलिए एक ही समस्या हैं। दोबारा होने का संकेत नहीं।",
                      "सर्व तक्रारी दुरुस्तीपूर्वी नोंदल्या, म्हणून समस्या एकच आहे. पुन्हा झाल्याचे दिसत नाही.",
                    )}
                  </p>
                  <Timeline t={t} incidents={spot.incidents} />
                </article>
              ))}
            </details>
          )}
        </>
      )}
    </details>
  );
}
