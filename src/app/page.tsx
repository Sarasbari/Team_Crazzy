import { NivaranApp } from "@/components/nivaran-app";
import { connection } from "next/server";
import { resolutionEnabled, training } from "@/lib/services/resolution";
import { resolutionCatalog } from "@/lib/services/resolution-catalog";

export default async function HomePage() {
  await connection();
  return (
    <NivaranApp
      isolated={training() && process.env.PAPER_PORTALS === "1"}
      resolution={resolutionEnabled()}
      categories={
        resolutionEnabled() && !training()
          ? (await resolutionCatalog()).categories
          : undefined
      }
      demoCatalog={training() ? await resolutionCatalog() : undefined}
    />
  );
}
