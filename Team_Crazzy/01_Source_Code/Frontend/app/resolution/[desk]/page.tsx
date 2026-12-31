import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { ResolutionPortal } from "@/components/resolution/portal";
import { asLiveRole, liveRole, staffSwitcherEnabled } from "@/lib/live-portals";
import { resolutionEnabled, training } from "@/lib/services/resolution";
import { resolutionCatalog } from "@/lib/services/resolution-catalog";

/** One staff desk by address, for a deployed site that has no port per desk. */
export default async function DeskPage({ params }: { params: Promise<{ desk: string }> }) {
  await connection();
  const desk = asLiveRole((await params).desk);
  // The practice demo has its own way in.
  if (!desk || training()) notFound();
  // A local dev:live port already is a desk, and it decides which one.
  if (liveRole((await headers()).get("host"), false)) redirect("/resolution");
  const { categories, departments } = await resolutionCatalog();
  return (
    <ResolutionPortal
      portalRole={desk}
      switcher={staffSwitcherEnabled() ? "paths" : undefined}
      enabled={resolutionEnabled()}
      categories={categories}
      departments={departments}
      members={[]}
    />
  );
}
