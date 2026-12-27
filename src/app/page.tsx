import {isLiveNoAuthEnabled, liveRole, staffSwitcherEnabled} from "@/lib/live-portals";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { preload } from "react-dom";
import { NivaranApp } from "@/components/nivaran-app";
import { CitizenAuth } from "@/components/citizen/clerk-auth";
import { clerkEnabled } from "@/lib/auth/clerk-citizen";
import {
  isValidOfficerToken,
  OFFICER_COOKIE_NAME,
  STAFF_JWT_COOKIE,
} from "@/lib/auth/officer";
import type { UiLang } from "@/lib/i18n/ui-labels";
import {
  localTraining,
  resolutionEnabled,
  training,
} from "@/lib/services/resolution";
import { resolutionCatalog } from "@/lib/services/resolution-catalog";

export default async function HomePage({
  searchParams,
}: {
  searchParams?: Promise<{ lang?: string; desk?: string }>;
}) {
  await connection();
  const params = searchParams ? await searchParams : {};
  const local = localTraining();
  const demo = training();
  const h = await headers();
  const host = h.get("host");
  const role = liveRole(host, demo);
  if (role && !params.desk)
    redirect("/resolution" + (params.lang ? "?lang=" + encodeURIComponent(params.lang) : ""));
  const isolated = local && process.env.PAPER_PORTALS === "1";
  const liveNoAuth = !isolated && isLiveNoAuthEnabled(host);
  if (local && process.env.PAPER_BASE) {
    if (h.get("sec-fetch-dest") === "document" && !h.has("x-paper-gateway"))
      redirect("http://127.0.0.1:" + process.env.PAPER_BASE + "/");
  }
  const initialLang: UiLang =
    params.lang === "hi" || params.lang === "mr" ? params.lang : "en";
  const initialMode = !isolated && params.desk === "incidents" ? "officer" : "citizen";
  if (initialMode === "citizen" && !isolated) {
    preload("/paper/chapter-0.webp", { as: "image", fetchPriority: "high" });
  }
  const cookieStore = await cookies();
  const initialOfficerAuthenticated =
    !isolated &&
    (Boolean(cookieStore.get(STAFF_JWT_COOKIE)?.value) ||
      isValidOfficerToken(cookieStore.get(OFFICER_COOKIE_NAME)?.value));

  return (
    <CitizenAuth clerk={initialMode === "citizen" && !isolated && clerkEnabled()}>
    <NivaranApp
      isolated={isolated}
      liveNoAuth={liveNoAuth}
      staffSwitcher={!training() && resolutionEnabled() && staffSwitcherEnabled()}
      resolution={resolutionEnabled()}
      initialLang={initialLang}
      initialMode={initialMode}
      initialOfficerAuthenticated={initialOfficerAuthenticated}
      categories={
        resolutionEnabled() && !training()
          ? (await resolutionCatalog()).categories
          : undefined
      }
      demoCatalog={training() ? await resolutionCatalog() : undefined}
    />
    </CitizenAuth>
  );
}
