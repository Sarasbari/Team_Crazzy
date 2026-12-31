import { randomInt } from "node:crypto";

export interface StaffAccount {
  member: string;
  person: string;
  role: string;
}

export interface LoginStore {
  /** Member ids that already have a password. */
  withPassword: () => Promise<Set<string>>;
  setPassword: (member: string, username: string, password: string) => Promise<void>;
  read: () => string;
  write: (text: string) => void;
}

/**
 * Finds each listed person in the database. Ids in an old key file can be from
 * another database, so the name and role decide. A head of several departments
 * has one row per department; the one holding the sign-in is the account.
 */
export function matchAccounts(
  wanted: readonly Pick<StaffAccount, "person" | "role">[],
  found: readonly { id: string; person: string; role: string; active?: boolean; login?: boolean }[],
): StaffAccount[] {
  const missing: string[] = [];
  const matched = wanted.flatMap(({ person, role }) => {
    const rows = found.filter((row) => row.person === person && row.role === role);
    const signIns = rows.filter((row) => row.login);
    const chosen = signIns.length ? signIns : rows.filter((row) => row.active !== false);
    if (chosen.length === 1) return [{ member: chosen[0]!.id, person, role }];
    missing.push(person);
    return [];
  });
  if (missing.length) throw new Error("No single active account here for: " + missing.join(", "));
  return matched;
}

// No 0/o, 1/l/i: these are read off the file and typed by hand.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const HEADER = "# NivaranOS staff sign-ins. Private: keep this file on this computer.\n# username\tpassword\trole\tperson\n";

export const usernameFor = (person: string): string =>
  person.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");

const newPassword = (): string =>
  Array.from({ length: 14 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

/**
 * Gives a password to every account that has none, and a new one to each username
 * named in `reset`. Returns the usernames it changed.
 */
export async function issueLogins(
  accounts: readonly StaffAccount[],
  reset: readonly string[],
  store: LoginStore,
): Promise<string[]> {
  const unknown = reset.filter((name) => !accounts.some((a) => usernameFor(a.person) === name));
  if (unknown.length) throw new Error("No such account: " + unknown.join(", "));

  const existing = await store.withPassword();
  const lines = new Map(
    store.read().split(/\r?\n/).filter((line) => line && !line.startsWith("#"))
      .map((line) => [line.split("\t")[0]!, line]),
  );
  const changed: string[] = [];
  for (const account of accounts) {
    const username = usernameFor(account.person);
    if (reset.length ? !reset.includes(username) : existing.has(account.member)) continue;
    const password = newPassword();
    await store.setPassword(account.member, username, password);
    lines.set(username, [username, password, account.role, account.person].join("\t"));
    // Saved after each one, so a failure part way loses no password that was set.
    store.write(HEADER + [...lines.values()].join("\n") + "\n");
    changed.push(username);
  }
  return changed;
}
