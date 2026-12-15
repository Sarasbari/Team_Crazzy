"use client";

import { useEffect, useRef, useState } from "react";
import type { UiLang } from "@/lib/i18n/ui-labels";

interface UseVoiceRecorderOptions {
  lang: UiLang;
  errMicDenied: string;
  onTranscript: (transcript: string) => void;
}

export function useVoiceRecorder({
  lang,
  errMicDenied,
  onTranscript,
}: UseVoiceRecorderOptions) {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordSecondsRef = useRef(0);
  const onTranscriptRef = useRef(onTranscript);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  function stopAndTranscribe() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
    setRecording(false);
  }

  async function toggleVoiceRecording() {
    setVoiceError(null);
    if (recording) {
      stopAndTranscribe();
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setVoiceError(errMicDenied);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";

      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recordSecondsRef.current = 0;
      setRecordSeconds(0);

      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) chunksRef.current.push(evt.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const audioBlob = new Blob(chunksRef.current, { type: mimeType });
        if (audioBlob.size === 0) return;

        setTranscribing(true);
        try {
          const form = new FormData();
          form.append("file", audioBlob, "grievance.webm");
          form.append(
            "duration_seconds",
            String(Math.max(1, recordSecondsRef.current))
          );
          const sttLang =
            lang === "mr" ? "mr-IN" : lang === "hi" ? "hi-IN" : "unknown";
          if (sttLang !== "unknown") {
            form.append("language_code", sttLang);
          }

          const res = await fetch("/api/v1/intake/voice", {
            method: "POST",
            body: form,
          });
          const data = (await res.json()) as {
            transcript?: string;
            error?: string;
          };
          if (!res.ok) {
            throw new Error(data.error || "Voice transcription unavailable");
          }
          if (data.transcript) {
            onTranscriptRef.current(data.transcript);
          }
        } catch (err) {
          setVoiceError(
            err instanceof Error ? err.message : "Voice transcription failed."
          );
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);

      timerRef.current = window.setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
        if (recordSecondsRef.current >= 30) {
          stopAndTranscribe();
        }
      }, 1000);
    } catch {
      setVoiceError(errMicDenied);
    }
  }

  return {
    recording,
    transcribing,
    recordSeconds,
    voiceError,
    clearVoiceError: () => setVoiceError(null),
    toggleVoiceRecording,
  };
}
