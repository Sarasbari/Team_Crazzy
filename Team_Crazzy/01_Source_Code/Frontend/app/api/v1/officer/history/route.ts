import { requireOfficerAuth } from "@/lib/auth/officer";
import { readHistory } from "@/lib/services/officer-history";

export async function GET(request: Request) {
  const denied = await requireOfficerAuth(request);
  if (denied) return denied;
  try {
    return Response.json(await readHistory(), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return Response.json({ error: "Sample history unavailable." }, { status: 503 });
  }
}
