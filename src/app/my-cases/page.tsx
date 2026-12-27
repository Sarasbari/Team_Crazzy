import { connection } from "next/server";
import HomePage from "../page";
import { localTraining } from "@/lib/services/resolution";
import { Casebook } from "@/components/citizen/casebook";

export default async function CasesPage({
  searchParams,
}: {
  searchParams?: Promise<{ lang?: string; desk?: string }>;
}) {
  await connection();
  return localTraining() && process.env.PAPER_PORTALS === "1" ? (
    <Casebook />
  ) : (
    <HomePage searchParams={searchParams} />
  );
}
