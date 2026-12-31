/** Activates an organizer policy version on the disposable training database. */
import { existsSync } from "node:fs";
import path from "node:path";

import { activatePolicy, type PolicyGateway } from "../../Backend/lib/policy-pack/activate";
import { readPolicyFiles } from "../../Backend/lib/policy-pack/files";
import type { seededCity } from "./seed-city";

type City = Awaited<ReturnType<typeof seededCity>>;

/** Version 1 is the original seed, so there is nothing to activate for it. */
export async function activateTrainingPolicy(city: City, version: number, dataDir = "Database/data"): Promise<void> {
  if (!Number.isInteger(version) || version < 1) throw Error("PAPER_POLICY must be a whole number from 1");
  if (version === 1) return;
  if (!existsSync(path.join(dataDir, `V${version}`))) {
    throw Error(`The V${version} files are not in ${dataDir}. Add them, or set PAPER_POLICY=1.`);
  }
  const gateway: PolicyGateway = {
    async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
      const names = Object.keys(args);
      const call = names.map((name, i) => `${name} => $${i + 1}`).join(",");
      const values = names.map((n) => (typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n]));
      const { rows } = await city.db.query<{ result: T }>(`select ${fn}(${call}) result`, values);
      return rows[0]!.result;
    },
  };
  const result = await activatePolicy(gateway, { version, actor: "training-launcher", files: readPolicyFiles(dataDir, version) });
  if (result.outcome !== "ACTIVATED") {
    throw Error(`V${version} was not activated: ${result.errors.map((e) => e.cause).join("; ") || result.outcome}`);
  }
  // Departments added by this version need a head and a field worker.
  await city.ensureStaff();
  console.log(`policy V${version} active`);
}
