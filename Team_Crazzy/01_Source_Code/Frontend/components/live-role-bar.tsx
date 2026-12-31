"use client";

import { useSyncExternalStore } from "react";
import { deskPath, livePortalLinks } from "@/lib/live-portals";
import type { Copy } from "@/components/resolution/model";

const labels: Record<(typeof livePortalLinks)[number]["key"], (t: Copy) => string> = {
  citizen: (t) => t("Citizen", "नागरिक", "नागरिक"),
  officer: (t) => t("Officer", "अधिकारी", "अधिकारी"),
  department: (t) => t("Department", "विभाग", "विभाग"),
  worker: (t) => t("Worker", "कर्मचारी", "कर्मचारी"),
  admin: (t) => t("Admin", "प्रशासक", "प्रशासक"),
};

const noopSubscribe = () => () => {};
const getClientHost = () => (window.location.hostname === "localhost" ? "localhost" : "127.0.0.1");
const getServerHost = () => "127.0.0.1";

export function LiveRoleBar({
  current,
  t,
  lang,
  paths = false,
}: {
  current: (typeof livePortalLinks)[number]["key"];
  t: Copy;
  lang: string;
  /** A deployed site switches by page address; local dev:live switches by port. */
  paths?: boolean;
}) {
  const hostname = useSyncExternalStore(noopSubscribe, getClientHost, getServerHost);

  return (
    <nav
      aria-label={t("Role portals", "भूमिका पोर्टल", "भूमिका पोर्टल")}
      className="pc-roles flex flex-wrap items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs"
    >
      {livePortalLinks.map(({ key, port }) => {
        const active = key === current;
        const path = key === "citizen" ? "/" : paths ? deskPath(key) : "/resolution";
        const origin = paths ? "" : `http://${hostname}:${port}`;
        const href = `${origin}${path}?lang=${encodeURIComponent(lang)}`;
        return (
          <a
            key={key}
            href={href}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "rounded-full bg-[var(--ink-primary)] px-2.5 py-1 font-semibold whitespace-nowrap text-[var(--bg-canvas)] no-underline"
                : "rounded-full px-2.5 py-1 font-medium whitespace-nowrap text-[var(--ink-secondary)] no-underline hover:text-[var(--ink-primary)]"
            }
          >
            {labels[key](t)}
          </a>
        );
      })}
    </nav>
  );
}
