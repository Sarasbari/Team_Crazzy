"use client";

import { useEffect } from "react";

export default function CitizenCallback() {
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("code");
    history.replaceState(null, "", location.pathname);
    if (window.opener) {
      window.opener.postMessage({ type: "citizen-google", code }, location.origin);
    }
  }, []);
  return <main>Return to NivaranOS to continue sign-in.</main>;
}
