"use client";

import { useEffect, useReducer, useRef } from "react";
import type { UiLang } from "@/lib/i18n/ui-labels";

export type VoicePhase =
  | "idle"
  | "requesting_mic"
  | "recording"
  | "stopping"
  | "transcribing"
  | "error";

interface VoiceState {
  phase: VoicePhase;
  recordSeconds: number;
  voiceError: string | null;
}

type VoiceAction =
  | { type: "REQUEST_MIC" }
  | { type: "STARTED" }
  | { type: "TICK"; seconds: number }
  | { type: "STOPPING" }
  | { type: "TRANSCRIBING" }
  | { type: "SUCCEEDED" }
  | { type: "FAILED"; error: string }
  | { type: "CLEAR_ERROR" }
  | { type: "CANCEL" };

const INITIAL_VOICE_STATE: VoiceState = {
  phase: "idle",
  recordSeconds: 0,
  voiceError: null,
};

function voiceReducer(state: VoiceState, action: VoiceAction): VoiceState {
  switch (action.type) {
    case "REQUEST_MIC":
      return { phase: "requesting_mic", recordSeconds: 0, voiceError: null };
    case "STARTED":
      return { phase: "recording", recordSeconds: 0, voiceError: null };
    case "TICK":
      return state.phase === "recording"
        ? { ...state, recordSeconds: action.seconds }
        : state;
    case "STOPPING":
      return state.phase === "recording"
        ? { ...state, phase: "stopping" }
        : state;
    case "TRANSCRIBING":
      return { ...state, phase: "transcribing", voiceError: null };
    case "SUCCEEDED":
      return { phase: "idle", recordSeconds: 0, voiceError: null };
    case "FAILED":
      return { phase: "error", recordSeconds: 0, voiceError: action.error };
    case "CLEAR_ERROR":
      return state.phase === "error"
        ? { phase: "idle", recordSeconds: 0, voiceError: null }
        : { ...state, voiceError: null };
    case "CANCEL":
      return INITIAL_VOICE_STATE;
  }
}

interface UseVoiceRecorderOptions {
  transcribe?: (file: Blob, signal: AbortSignal) => Promise<{transcript:string}>;
  lang: UiLang;
  errMicDenied: string;
  onTranscript: (transcript: string, draft?: string, clarify?: boolean, protect?: boolean) => void;
}

export function useVoiceRecorder({
  lang,
  errMicDenied,
  transcribe,
  onTranscript,
}: UseVoiceRecorderOptions) {
  const [state, dispatch] = useReducer(voiceReducer, INITIAL_VOICE_STATE);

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
    dispatch({ type: "CANCEL" });
  }

  async function toggleVoiceRecording() {
    if (state.phase === "recording") {
      // Move straight to "stopping" so the UI never flickers through "idle" before onstop fires.
      dispatch({ type: "STOPPING" });
      recorderRef.current?.stop();
      return;
    }
    if (session.current) return;
    dispatch({ type: "REQUEST_MIC" });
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
      if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        throw new Error();
      }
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
          session.current?.abort();
          session.current = null;
          dispatch({ type: "FAILED", error: errMicDenied });
        }
      };
      recorder.onstop = async () => {
        release();
        if (signal.aborted) return;
        dispatch({ type: "TRANSCRIBING" });
        try {
          const mime = recorder.mimeType || chunks[0]?.type || "audio/webm";
          const file = new Blob(chunks, { type: mime });
          if (transcribe) {
            const result = await transcribe(file, signal);
            if (!result.transcript?.trim()) throw Error();
            if (!signal.aborted) {
              onTranscriptRef.current(result.transcript);
              dispatch({ type: "SUCCEEDED" });
            }
            return;
          }
          const form = new FormData();
          form.append("refine", "1");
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
          if (!signal.aborted) {
            onTranscriptRef.current(
              data.transcript,
              data.draft,
              data.needs_confirmation,
              data.protected
            );
            dispatch({ type: "SUCCEEDED" });
          }
        } catch {
          if (!signal.aborted) {
            dispatch({
              type: "FAILED",
              error:
                lang === "mr"
                  ? "आवाज समजला नाही. पुन्हा बोला किंवा लिहा."
                  : lang === "hi"
                    ? "आवाज़ समझ नहीं आई। फिर बोलें या लिखें।"
                    : "Could not transcribe. Record again or type.",
            });
          }
        } finally {
          if (session.current === control) {
            session.current = null;
          }
        }
      };
      recorder.start(250);
      dispatch({ type: "STARTED" });
      const start = performance.now();
      timer = window.setInterval(() => {
        const elapsed = performance.now() - start;
        dispatch({ type: "TICK", seconds: Math.floor(elapsed / 1000) });
        if (elapsed >= 29500 && recorder.state === "recording") {
          dispatch({ type: "STOPPING" });
          recorder.stop();
        }
      }, 100);
    } catch {
      release();
      if (!signal.aborted) {
        session.current = null;
        dispatch({ type: "FAILED", error: errMicDenied });
      }
    }
  }

  return {
    phase: state.phase,
    recording: state.phase === "recording",
    transcribing: state.phase === "stopping" || state.phase === "transcribing",
    recordSeconds: state.recordSeconds,
    voiceError: state.voiceError,
    clearVoiceError: () => dispatch({ type: "CLEAR_ERROR" }),
    toggleVoiceRecording,
    cancelRecording,
  };
}
