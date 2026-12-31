/**
 * What the browser sends in place of an access token when the citizen is signed
 * in with Clerk: it asks the server to read the Clerk session cookie. A page on
 * another site cannot add this header, so the cookie alone never acts.
 */
export const CLERK_SESSION = "clerk-session";
