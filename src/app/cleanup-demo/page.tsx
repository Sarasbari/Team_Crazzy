import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CleanupReviewPanel } from "@/components/officer/cleanup-review-panel";
import { cleanupScope } from "@/lib/services/cleanup-jobs";
import scenarios from "../../../tests/fixtures/cleanup/four-reports.json";

export default async function CleanupDemo() {
  await connection();
  const scope = cleanupScope();
  if (!scope) notFound();
  return (
    <main style={{ maxWidth: 900, margin: "auto", padding: "clamp(12px,4vw,40px)" }}>
      <p>NivaranOS · Sanitation / C007</p>
      <h1 style={{ fontSize: "clamp(26px,5vw,42px)", fontWeight: 700 }}>Vazirabad cleanup desk</h1>
      <p>
        Rehearsal · Synthetic transcripts,{" "}
        {process.env.SANITATION_CLASSIFIER === "live"
          ? "live Gemini classification"
          : "scripted classification"}
        , simulated checks and a local receiver. No municipal dispatch.
      </p>
      <CleanupReviewPanel scope={scope} scenarios={scenarios} />
    </main>
  );
}
