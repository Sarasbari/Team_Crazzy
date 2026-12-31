// Gives staff accounts their usernames and first passwords.
//   npm run staff:passwords               every account that has no password yet
//   npm run staff:passwords -- mira dev   a new password for the people named
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadLocalEnv } from "./lib/env";
import { issueLogins, matchAccounts, type StaffAccount } from "./lib/staff-logins";
import { getSupabaseAdmin } from "../../Backend/lib/db/supabase";

const ACCOUNTS = ".env.resolution.local"; // made by resolution-staff.ps1; says who signs in
const LOGINS = ".env.staff-logins.local"; // ignored by git

loadLocalEnv();

async function main(): Promise<void> {
  if (!existsSync(ACCOUNTS)) throw new Error(`${ACCOUNTS} is missing. Run this from the folder that has your staff accounts.`);
  const listed = JSON.parse(readFileSync(ACCOUNTS, "utf8").replace(/^\uFEFF/, "")) as StaffAccount[];
  const db = getSupabaseAdmin();
  const members = await db.from("resolution_members").select("id,person,role,active");
  if (members.error) throw members.error;
  const signedUp = await db.from("resolution_members").select("id").not("password_hash", "is", null);
  if (signedUp.error) throw signedUp.error;
  const withPassword = new Set((signedUp.data ?? []).map((row) => String(row.id)));
  const accounts = matchAccounts(listed, members.data.map((row) => ({ ...row, login: withPassword.has(String(row.id)) })));
  const changed = await issueLogins(accounts, process.argv.slice(2).map((name) => name.toLowerCase()), {
    withPassword: async () => withPassword,
    setPassword: async (member, username, password) => {
      const { error } = await db.rpc("staff_set_password", { p_member: member, p_username: username, p_password: password });
      if (error) throw new Error(`Could not set the password for ${username}: ${error.message}`);
    },
    read: () => (existsSync(LOGINS) ? readFileSync(LOGINS, "utf8") : ""),
    write: (text) => writeFileSync(LOGINS, text, { mode: 0o600 }),
  });
  process.stdout.write(changed.length
    ? `Set ${changed.length} password(s). Usernames and passwords are in ${LOGINS}.\n`
    : "Every account already has a password. Name a person to give them a new one.\n");
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Could not set the passwords.") + "\n");
  process.exitCode = 1;
});
