import { connection } from "next/server";
import { notFound } from "next/navigation";
import { localTraining } from "@/lib/services/resolution";
import { Casebook } from "@/components/citizen/casebook";

export default async function CasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  if (!localTraining() || process.env.PAPER_PORTALS !== "1") notFound();
  return <Casebook id={(await params).id} />;
}
