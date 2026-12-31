import { z } from "zod";

export const voiceIntakeResponseSchema = z.object({
  transcript: z.string(),
  language_code: z.string().nullable(),
  keyterms_count: z.number().int().nonnegative(),
  duration_guard_ok: z.boolean(),
});

export type VoiceIntakeResponse = z.infer<typeof voiceIntakeResponseSchema>;
