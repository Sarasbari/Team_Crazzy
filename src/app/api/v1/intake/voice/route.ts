import { NextResponse } from "next/server";
import { AI_MODELS } from "@/lib/constants/enums";
import { SARVAM_NANDED_KEYTERMS } from "@/lib/constants/nanded";
import { jsonError } from "@/lib/http/responses";
import {
  enforceRateLimit,
  rejectOversizedBody,
} from "@/lib/http/guards";
import { voiceIntakeResponseSchema } from "@/lib/schemas";
import { scheduleLangfuseFlush, withTracedSpan } from "@/lib/telemetry/langfuse";

export const maxDuration = 60;

const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const MAX_DURATION_SECONDS = 30;

export async function POST(request: Request) {
  const rateLimited = enforceRateLimit(request, "intake:voice", {
    limit: 10,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const oversized = rejectOversizedBody(request, MAX_AUDIO_BYTES + 1024 * 1024);
  if (oversized) return oversized;

  scheduleLangfuseFlush();

  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return jsonError(
      "SARVAM_API_KEY is not configured on the server.",
      503,
      "SARVAM_NOT_CONFIGURED"
    );
  }

  let incomingForm: FormData;
  try {
    incomingForm = await request.formData();
  } catch {
    return jsonError("Expected multipart/form-data body.", 400, "INVALID_FORM_DATA");
  }

  const audioEntry = incomingForm.get("file") ?? incomingForm.get("audio");
  if (!(audioEntry instanceof Blob) || audioEntry.size === 0) {
    return jsonError(
      "Missing non-empty audio file in 'file' or 'audio' field.",
      400,
      "MISSING_AUDIO"
    );
  }

  if (audioEntry.size > MAX_AUDIO_BYTES) {
    return jsonError(
      `Audio file exceeds ${MAX_AUDIO_BYTES / (1024 * 1024)}MB limit.`,
      413,
      "AUDIO_TOO_LARGE"
    );
  }

  const rawDuration = incomingForm.get("duration_seconds");
  if (typeof rawDuration === "string" && rawDuration.trim().length > 0) {
    const parsedDuration = Number(rawDuration);
    if (Number.isFinite(parsedDuration) && parsedDuration > MAX_DURATION_SECONDS) {
      return jsonError(
        `Audio clip exceeds ${MAX_DURATION_SECONDS}s Sarvam limit.`,
        400,
        "DURATION_EXCEEDED"
      );
    }
  }

  const rawLang = incomingForm.get("language_code");
  const languageCode =
    typeof rawLang === "string" &&
    ["mr-IN", "hi-IN", "en-IN"].includes(rawLang.trim())
      ? rawLang.trim()
      : null;

  const filename =
    audioEntry instanceof File && audioEntry.name ? audioEntry.name : "grievance.webm";

  const sarvamForm = new FormData();
  sarvamForm.append("file", audioEntry, filename);
  sarvamForm.append("model", AI_MODELS.STT);
  sarvamForm.append("mode", "transcribe");
  if (languageCode) {
    sarvamForm.append("language_code", languageCode);
  }
  sarvamForm.append("keyterms", JSON.stringify(SARVAM_NANDED_KEYTERMS));

  try {
    const { result } = await withTracedSpan(
      {
        name: "sarvam.saaras_v4.stt",
        observationType: "span",
        attributes: {
          "langfuse.trace.name": "nivaran_voice_intake",
          "sarvam.model": AI_MODELS.STT,
          "sarvam.keyterms_count": SARVAM_NANDED_KEYTERMS.length,
          "sarvam.audio_bytes": audioEntry.size,
        },
      },
      async (span) => {
        const res = await fetch("https://api.sarvam.ai/speech-to-text", {
          method: "POST",
          headers: {
            "api-subscription-key": apiKey,
          },
          body: sarvamForm,
          signal: AbortSignal.timeout(25_000),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          throw new Error(`Sarvam STT HTTP ${res.status}: ${errText.slice(0, 300)}`);
        }

        const payload = (await res.json()) as {
          transcript?: string;
          language_code?: string | null;
        };

        const formatted = voiceIntakeResponseSchema.parse({
          transcript: (payload.transcript ?? "").trim(),
          language_code: payload.language_code ?? languageCode ?? null,
          keyterms_count: SARVAM_NANDED_KEYTERMS.length,
          duration_guard_ok: true,
        });

        span.setAttribute(
          "langfuse.observation.output",
          JSON.stringify({
            language_code: formatted.language_code,
            transcript_chars: formatted.transcript.length,
            keyterms_count: formatted.keyterms_count,
          })
        );

        return formatted;
      }
    );

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Voice transcription failed";
    return jsonError(msg, 502, "SARVAM_STT_FAILED");
  }
}
