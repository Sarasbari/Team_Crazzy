/**
 * Copies a link or address to the clipboard. Both hold a secret, so neither is
 * printed. Needs ngrok pointing at the voice server (port 3300).
 *
 *   npm run call:link    the web call page, to share with teammates
 *   npm run voice:url    the address for Exotel's Voicebot applet
 */
import { spawnSync } from "node:child_process";
import { pageKey, pageLink } from "../../Backend/lib/bot/call-page";
import { callUrl, voiceSecret, type Tunnel } from "../../Backend/lib/bot/voice-server";

const PORT = 3300;
const NGROK_API = "http://127.0.0.1:4040/api/tunnels";

async function main(): Promise<void> {
  const response = await fetch(NGROK_API, { signal: AbortSignal.timeout(3_000) }).catch(() => null);
  if (!response?.ok) throw new Error(`ngrok is not running. Start it with: ngrok http ${PORT}`);
  const { tunnels } = (await response.json()) as { tunnels: Tunnel[] };
  const page = process.argv[2] === "page";
  const url = page
    ? pageLink(tunnels, PORT, pageKey(process.env))
    : callUrl(tunnels, PORT, voiceSecret(process.env));
  if (!url) throw new Error(`ngrok is not pointing at port ${PORT}. Stop it, then run: ngrok http ${PORT}`);
  if (spawnSync("clip", { input: url }).status !== 0) throw new Error("Could not copy to the clipboard");
  process.stdout.write(page
    ? "Call link copied. Paste it into a message to your teammates.\n"
    : "Copied. Paste it into the URL box of Exotel's Voicebot applet.\n");
}

main().catch((error: Error) => {
  process.stderr.write(error.message + "\n");
  process.exitCode = 1;
});
