import { connection } from "next/server";
import { resolutionCatalog } from "@/lib/services/resolution-catalog";
import { resolutionEnabled, training } from "@/lib/services/resolution";
import { ResolutionPortal } from "@/components/resolution/portal";

export default async function ResolutionPage() {
  await connection();
  const local = training();
  const { categories, departments } = await resolutionCatalog();
  return (
    <ResolutionPortal
      isolated={local && process.env.PAPER_PORTALS === "1"}
      enabled={resolutionEnabled()}
      categories={categories}
      departments={departments}
      members={local ? JSON.parse(process.env.RESOLUTION_MEMBERS ?? "[]") : []}
    />
  );
}
