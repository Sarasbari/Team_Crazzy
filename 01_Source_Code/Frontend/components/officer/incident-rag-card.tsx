"use client";

import { GitMerge } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/officer/status-badge";
import type { OfficerIncidentLink, SimilarRagCase } from "@/lib/types/ui";

interface IncidentRagCardProps {
  grievanceId: string;
  incidentLinks: OfficerIncidentLink[];
  incidentBusy: string | null;
  onIncidentDecision: (
    incidentId: string,
    grievanceId: string,
    linkStatus: "CONFIRMED" | "REJECTED"
  ) => void;
  loadingSimilar: boolean;
  similarCases: SimilarRagCase[];
}

export function IncidentRagCard({
  grievanceId,
  incidentLinks,
  incidentBusy,
  onIncidentDecision,
  loadingSimilar,
  similarCases,
}: IncidentRagCardProps) {
  return (
    <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 civic-card-shadow sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
          <GitMerge className="h-4 w-4 text-[var(--accent-voice)]" />
          Similar Cases & Incident Group
        </h3>
      </div>

      {incidentLinks.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {incidentLinks.map((link) => (
            <div
              key={link.incident_id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[oklch(0.84_0.09_72)] bg-[oklch(0.97_0.03_75)] px-3 py-2"
            >
              <div className="text-xs">
                {link.peers && link.peers.length > 1 && (
                  <div className="mb-2 space-y-1">
                    <p className="font-semibold">Separate receipts in this incident</p>
                    {link.peers.slice(0, 5).map((peer) => (
                      <p className="civic-mono break-words" key={peer.grievance_id}>
                        {peer.grievance_id} · {peer.language ?? "Language pending"} ·{" "}
                        {peer.normalized_locality ?? "Place pending"} ·{" "}
                        {peer.category_id ?? "Pending"} · {peer.submission_date} ·{" "}
                        {peer.data_origin}
                      </p>
                    ))}
                    <details className="text-[11px] text-[var(--ink-secondary)]">
                      <summary className="cursor-pointer font-medium">Scoring weights</summary>
                      <p className="pt-1">
                        Similarity 60% · Place 25% · Time 15% (missing place: 80% / 20%).
                      </p>
                    </details>
                  </div>
                )}
                <span className="civic-mono font-semibold text-[var(--ink-primary)]">
                  {link.incident_id}
                </span>{" "}
                <span className="text-[var(--ink-secondary)]">
                  · Score{" "}
                  <span className="civic-mono font-semibold">
                    {link.score_total.toFixed(2)}
                  </span>{" "}
                  (S {link.score_s?.toFixed(2) ?? "—"} · G {link.score_g?.toFixed(2) ?? "—"} ·
                  T {link.score_t?.toFixed(2) ?? "—"}) ·{" "}
                  <span className="civic-mono font-semibold">{link.link_status}</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={incidentBusy !== null || link.link_status === "CONFIRMED"}
                  onClick={() =>
                    onIncidentDecision(link.incident_id, grievanceId, "CONFIRMED")
                  }
                  className="min-h-11 rounded-[8px] bg-white px-3 text-xs font-medium whitespace-nowrap civic-focus"
                >
                  Confirm Link
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={incidentBusy !== null}
                  onClick={() => onIncidentDecision(link.incident_id, grievanceId, "REJECTED")}
                  className="min-h-11 rounded-[8px] bg-white px-3 text-xs font-medium text-[var(--status-danger)] whitespace-nowrap civic-focus"
                >
                  Reject
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-col gap-2">
        {loadingSimilar ? (
          <div className="flex flex-col gap-2" aria-label="Loading similar cases">
            <Skeleton className="h-[58px] w-full rounded-[8px]" />
            <Skeleton className="h-[58px] w-full rounded-[8px]" />
          </div>
        ) : similarCases.length === 0 ? (
          <p className="rounded-[8px] border border-dashed border-[var(--border-subtle)] px-3 py-4 text-center text-xs text-[var(--ink-secondary)]">
            No similar cases yet.
          </p>
        ) : (
          similarCases.map((rag) => (
            <div
              key={rag.grievance_id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="civic-mono font-semibold text-[var(--ink-primary)]">
                    {rag.grievance_id}
                  </span>
                  <Badge
                    variant="outline"
                    className="civic-mono rounded-full text-[10px] font-medium"
                  >
                    {rag.data_origin}
                  </Badge>
                  <StatusBadge status={rag.status} />
                </div>
                {rag.summary_en && (
                  <p className="mt-1 line-clamp-1 text-[var(--ink-secondary)]">
                    {rag.summary_en}
                  </p>
                )}
              </div>
              <div className="civic-mono text-right text-[11px] text-[var(--ink-secondary)]">
                <div>S={rag.similarity.toFixed(2)}</div>
                <div>
                  {[rag.normalized_taluka, rag.normalized_locality]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
