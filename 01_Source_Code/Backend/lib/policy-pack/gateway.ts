/** The live database's side of `PolicyGateway`. */
import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { PolicyGateway } from "./activate";

export const gateway: PolicyGateway = {
  async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await getSupabaseAdmin().rpc(fn, args);
    if (error) throw Object.assign(new Error(`${fn}: ${error.message}`), { code: error.code });
    return data as T;
  },
};
