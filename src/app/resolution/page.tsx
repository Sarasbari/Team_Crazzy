import { headers } from "next/headers";
import { isLiveNoAuthEnabled, liveRole } from "@/lib/live-portals";
import { getLiveNoAuthMembers } from "@/lib/live-no-auth-db";
import { connection } from "next/server";
import { resolutionCatalog } from "@/lib/services/resolution-catalog";
import { resolutionEnabled, training } from "@/lib/services/resolution";
import { ResolutionPortal } from "@/components/resolution/portal";

export default async function ResolutionPage() {
  await connection();
  const local = training();
  const host = (await headers()).get("host");
  const portalRole = liveRole(host, local);
  const noAuth = isLiveNoAuthEnabled(host);
  const { categories, departments } = await resolutionCatalog();
  const members = local
    ? JSON.parse(process.env.RESOLUTION_MEMBERS ?? "[]")
    : portalRole && noAuth
      ? await getLiveNoAuthMembers(portalRole)
      : [];
  return (
    <ResolutionPortal
      portalRole={portalRole}
      noAuth={noAuth}
      isolated={local && process.env.PAPER_PORTALS === "1"}
      enabled={resolutionEnabled()}
      categories={categories}
      departments={departments}
      members={members}
    />
  );
}
