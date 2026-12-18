"use client";

import { useEffect, useRef, useState } from "react";
import type { UiLang } from "@/lib/i18n/ui-labels";

interface UseVoiceRecorderOptions {
  lang: UiLang;
  errMicDenied: string;
  onTranscript: (transcript: string, draft?:string, clarify?:boolean, protect?:boolean) => void;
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

  const session = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);
  useEffect(() => () => session.current?.abort(), []);

  function cancelRecording() {
    session.current?.abort();
    session.current = null;
    setRecording(false);
    setTranscribing(false);
  }

  async function toggleVoiceRecording() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (session.current) return;
    setVoiceError(null);
    const control = new AbortController();
    session.current = control;
    const { signal } = control;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    const release = () => {
      window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      if (session.current === control) recorderRef.current = null;
    };
    signal.addEventListener("abort", release, { once: true });
    try {
      if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia)
        throw new Error();
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (signal.aborted) {
        release();
        return;
      }
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((t) =>
        MediaRecorder.isTypeSupported(t)
      );
      const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => {
        if (!signal.aborted) {
          cancelRecording();
          setVoiceError(errMicDenied);
        }
      };
      recorder.onstop = async () => {
        release();
        if (signal.aborted) return;
        setRecording(false);
        setTranscribing(true);
        try {
          const mime = recorder.mimeType || chunks[0]?.type || "audio/webm";
          const file = new Blob(chunks, { type: mime });
          const form = new FormData();
          form.append("refine","1");
          form.append(
            "file",
            file,
            "grievance." +
              (mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm")
          );
          if (lang !== "en") form.append("language_code", lang + "-IN");
          const response = await fetch("/api/v1/intake/voice", {
            method: "POST",
            body: form,
            signal,
          });
          const data = await response.json();
          if (!response.ok || !data.transcript) throw new Error();
          if (!signal.aborted) onTranscriptRef.current(data.transcript,data.draft,data.needs_confirmation,data.protected);
        } catch {
          if (!signal.aborted)
            setVoiceError(
              lang === "mr"
                ? "आवाज समजला नाही. पुन्हा बोला किंवा लिहा."
                : lang === "hi"
                  ? "आवाज़ समझ नहीं आई। फिर बोलें या लिखें।"
                  : "Could not transcribe. Record again or type."
            );
        } finally {
          if (session.current === control) {
            session.current = null;
            setTranscribing(false);
          }
        }
      };
      recorder.start(250);
      setRecording(true);
      setRecordSeconds(0);
      const start = performance.now();
      timer = window.setInterval(() => {
        const elapsed = performance.now() - start;
        setRecordSeconds(Math.floor(elapsed / 1000));
        // Leave room for the final encoded packet.
        if (elapsed >= 29500 && recorder.state === "recording") recorder.stop();
      }, 100);
    } catch {
      release();
      if (!signal.aborted) {
        session.current = null;
        setVoiceError(errMicDenied);
      }
    }
  }

  return {
    recording,
    transcribing,
    recordSeconds,
    voiceError,
    clearVoiceError: () => setVoiceError(null),
    toggleVoiceRecording,
    cancelRecording,
  };
}
