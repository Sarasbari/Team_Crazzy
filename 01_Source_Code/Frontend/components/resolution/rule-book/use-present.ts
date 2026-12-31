"use client";
/** Fills the screen for a projector. Falls back to covering the window if the browser refuses. */
import { useCallback, useEffect, useRef, useState } from "react";

export function usePresent<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [present, setPresent] = useState(false);

  const toggle = useCallback(() => {
    const next = !present;
    setPresent(next);
    if (next) void ref.current?.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, [present]);

  useEffect(() => {
    if (!present) return;
    const leave = () => {
      if (!document.fullscreenElement) setPresent(false);
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setPresent(false);
    };
    document.addEventListener("fullscreenchange", leave);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("fullscreenchange", leave);
      document.removeEventListener("keydown", key);
    };
  }, [present]);

  return { ref, present, toggle };
}
