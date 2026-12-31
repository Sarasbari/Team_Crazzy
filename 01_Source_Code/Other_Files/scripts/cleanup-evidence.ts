import { readFileSync } from "node:fs";
import { z } from "zod";

// Local anonymous evaluation only. No free text, locations or identifiers accepted.
const value = z.number().finite().nonnegative();
const visit = z.enum(["CLEAN", "DIRTY", "MISSING", "UNKNOWN"]);
const input = z.strictObject({
  source: z.enum(["SYNTHETIC", "AUTHORIZED"]),
  comparisons: z.array(
    z.strictObject({
      registerSeconds: value,
      assistedSeconds: value,
      registerWrong: z.boolean(),
      assistedWrong: z.boolean(),
    }),
  ),
  dueVisits: z.array(
    z.strictObject({
      arm: z.enum(["REGISTER", "ASSISTED"]),
      at48h: visit,
      at7d: visit,
    }),
  ),
  economics: z
    .strictObject({
      fee: value,
      fixedCosts: value,
      acquisitionSpend: value,
      payingOrganizations: z.int().nonnegative(),
      jobs: z.int().nonnegative(),
      reportCosts: z.array(value),
    })
    .nullable(),
});

function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * p;
  const low = sorted[Math.floor(index)]!;
  return low + (sorted[Math.ceil(index)]! - low) * (index % 1);
}
function ratio(a: number, b: number) {
  return b ? a / b : null;
}

export function summarizeEvidence(data: unknown) {
  const { source, comparisons, dueVisits, economics } = input.parse(data);
  const manual = percentile(
    comparisons.map((r) => r.registerSeconds),
    0.5,
  );
  const assisted = percentile(
    comparisons.map((r) => r.assistedSeconds),
    0.5,
  );
  const visits = (arm: "REGISTER" | "ASSISTED") => {
    const rows = dueVisits.filter((r) => r.arm === arm);
    const count = (key: "at7d" | "at48h") => {
      const clean = rows.filter((r) => r[key] === "CLEAN").length;
      const dirty = rows.filter((r) => r[key] === "DIRTY").length;
      const missing = rows.filter((r) => r[key] === "MISSING").length;
      return {
        clean,
        dirty,
        missing,
        unknown: rows.length - clean - dirty - missing,
        followUp: ratio(clean + dirty, rows.length),
        cleanShare: ratio(clean, rows.length),
      };
    };
    return { due: rows.length, at48h: count("at48h"), at7d: count("at7d") };
  };
  const register = visits("REGISTER"),
    treatment = visits("ASSISTED");
  const before = register.at7d.cleanShare,
    after = treatment.at7d.cleanShare;
  const costs = economics?.reportCosts ?? [];
  const variable = costs.reduce((sum, n) => sum + n, 0);
  return {
    source,
    pairs: comparisons.length,
    medianRegisterSeconds: manual,
    medianAssistedSeconds: assisted,
    timeReduction: manual && assisted !== null ? 1 - assisted / manual : null,
    registerErrors: comparisons.filter((r) => r.registerWrong).length,
    assistedErrors: comparisons.filter((r) => r.assistedWrong).length,
    register,
    assisted: treatment,
    differencePoints: before !== null && after !== null ? (after - before) * 100 : null,
    economics: economics
      ? {
          reports: costs.length,
          medianCost: percentile(costs, 0.5),
          p95Cost: percentile(costs, 0.95),
          costPerJob: ratio(economics.fixedCosts + variable, economics.jobs),
          contribution: economics.fee - economics.fixedCosts - variable,
          acquisitionPerOrganization: ratio(
            economics.acquisitionSpend,
            economics.payingOrganizations,
          ),
        }
      : null,
  };
}

if (process.argv[1]?.endsWith("cleanup-evidence.ts")) {
  try {
    const path = process.argv[2];
    if (!path) throw Error();
    console.log(JSON.stringify(summarizeEvidence(JSON.parse(readFileSync(path, "utf8"))), null, 2));
  } catch {
    console.error("Expected a local de-identified evidence file matching the documented schema.");
    process.exitCode = 1;
  }
}
