import { NivaranApp } from "@/components/nivaran-app";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { resolutionEnabled, training } from "@/lib/services/resolution";
import { resolutionCatalog } from "@/lib/services/resolution-catalog";

export default async function HomePage() {
  await connection();
  if (training() && process.env.PAPER_BASE) {
    const h=await headers();
    if(h.get("sec-fetch-dest")==="document" && !h.has("x-paper-gateway"))
      redirect("http://127.0.0.1:"+process.env.PAPER_BASE+"/");
  }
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
