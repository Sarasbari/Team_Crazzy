import { connection } from "next/server";
import HomePage from "../page";
import { training } from "@/lib/services/resolution";
import { Casebook } from "@/components/citizen/casebook";

export default async function CasesPage({
  searchParams,
}: {
  searchParams?: Promise<{ lang?: string; desk?: string }>;
}) {
  await connection();
  return training() && process.env.PAPER_PORTALS === "1" ? (
    <Casebook />
  ) : (
    <HomePage searchParams={searchParams} />
  );
}
