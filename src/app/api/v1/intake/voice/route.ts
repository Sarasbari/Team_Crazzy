import { audioDuration, speechUpload } from "@/lib/ai/audio";
import { reviewDictation } from "@/lib/ai/dictation";
import { metered } from "@/lib/observability/provider-usage";
import { NextResponse } from "next/server";
import { AI_MODELS } from "@/lib/constants/enums";
import { SARVAM_NANDED_KEYTERMS } from "@/lib/constants/nanded";
import { jsonError } from "@/lib/http/responses";
import { rejectOversizedBody } from "@/lib/http/guards";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { voiceIntakeResponseSchema } from "@/lib/schemas";
import { scheduleLangfuseFlush, withTracedSpan } from "@/lib/telemetry/langfuse";

export const maxDuration = 60;

const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const MAX_DURATION_SECONDS = 30;

export async function POST(request: Request) {
  const limit = await enforceDistributedRateLimitDecision(
    request,
    "intake:voice",
    ROUTE_RATE_BUDGETS["intake:voice"]
  );
  if (limit.response) return limit.response;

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

  const seconds = await audioDuration(audioEntry).catch(() => null);
  if (seconds === null)
    return jsonError(
      "Could not verify this audio. Record again or type your complaint.",
      400,
      "INVALID_AUDIO"
    );
  if (seconds > MAX_DURATION_SECONDS)
    return jsonError("Audio must be 30 seconds or shorter.", 400, "DURATION_EXCEEDED");

  const rawLang = incomingForm.get("language_code");
  const languageCode =
    typeof rawLang === "string" && ["mr-IN", "hi-IN", "en-IN"].includes(rawLang.trim())
      ? rawLang.trim()
      : null;

  const filename =
    audioEntry instanceof File && audioEntry.name ? audioEntry.name : "grievance.webm";

  const sarvamForm = new FormData();
  sarvamForm.append("file", speechUpload(audioEntry), filename);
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
        const res = await metered("speech", 1, () => fetch("https://api.sarvam.ai/speech-to-text", {
          method: "POST",
          headers: {
            "api-subscription-key": apiKey,
          },
          body: sarvamForm,
          signal: AbortSignal.timeout(25_000),
        }), seconds);

        if (!res.ok) {
          throw new Error("Speech provider unavailable");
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

    const refine=incomingForm.get("refine")==="1" && process.env.DICTATION_REVIEW!=="false";
    return applyRateLimitHeaders(
      NextResponse.json(refine?{...result,...reviewDictation(result.transcript)}:result, { status: 200,headers:{"Cache-Control":"no-store"} }),
      limit
    );
  } catch {
    return jsonError(
      "Voice transcription unavailable. Please try again or type.",
      502,
      "SARVAM_STT_FAILED"
    );
  }
}
