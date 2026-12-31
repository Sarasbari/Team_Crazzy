import { headers } from "next/headers";
import { liveRole } from "@/lib/live-portals";
import { connection } from "next/server";
import { resolutionCatalog } from "@/lib/services/resolution-catalog";
import { resolutionEnabled, training } from "@/lib/services/resolution";
import { ResolutionPortal } from "@/components/resolution/portal";

export default async function ResolutionPage() {
  await connection();
  const local = training();
  const host = (await headers()).get("host");
  const portalRole = liveRole(host, local);
  const { categories, departments } = await resolutionCatalog();
  // Only the practice demo lists people to pick from; everyone else signs in.
  const members = local ? JSON.parse(process.env.RESOLUTION_MEMBERS ?? "[]") : [];
  return (
    <ResolutionPortal
      portalRole={portalRole}
      switcher={portalRole ? "ports" : undefined}
      isolated={local && process.env.PAPER_PORTALS === "1"}
      enabled={resolutionEnabled()}
      categories={categories}
      departments={departments}
      members={members}
    />
  );
}
