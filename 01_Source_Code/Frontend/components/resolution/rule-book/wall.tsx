"use client";
/** One square per open report. Finished reports sit apart, and never change colour. */
import { memo, type CSSProperties, type KeyboardEvent } from "react";

import type { Tile } from "@/lib/policy-pack/proof";
import type { Copy } from "../model";
import { effectName } from "./words";

interface WallProps {
  t: Copy;
  tiles: readonly Tile[];
  finished: number;
  /** Outlines show what would happen; filled squares show what did. */
  rehearsing: boolean;
  focus: Tile["effect"] | null;
  selected: string;
  onSelect: (report: string) => void;
}

/** The whole wall is one tab stop; arrow keys walk it. */
function walk(event: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (!step) return;
  const squares = [...event.currentTarget.querySelectorAll("button")];
  const at = squares.indexOf(event.target as HTMLButtonElement);
  if (at < 0) return;
  const row = squares.findIndex((s) => s.offsetTop !== squares[0]!.offsetTop);
  const jump = event.key === "ArrowUp" || event.key === "ArrowDown" ? (row > 0 ? row : 1) : 1;
  const next = squares[at + step * jump];
  if (!next) return;
  event.preventDefault();
  next.focus();
  next.click();
}

export const CaseWall = memo(function CaseWall({ t, tiles, finished, rehearsing, focus, selected, onSelect }: WallProps) {
  const current = tiles.some((tile) => tile.report === selected) ? selected : tiles[0]?.report;
  return (
    <>
      <div className="rb-wall" data-rehearsing={rehearsing || undefined} onKeyDown={walk}>
        {tiles.map((tile, i) => (
          <button
            type="button"
            key={tile.report}
            data-effect={tile.effect}
            data-dim={(focus && focus !== tile.effect) || undefined}
            aria-pressed={tile.report === selected}
            aria-label={`${tile.report}, ${effectName(t, tile.effect)}`}
            title={tile.report}
            tabIndex={tile.report === current ? 0 : -1}
            style={{ "--i": i } as CSSProperties}
            onClick={() => onSelect(tile.report)}
          />
        ))}
      </div>
      {finished > 0 && (
        <figure className="rb-finished">
          <div aria-hidden="true">
            {Array.from({ length: finished }, (_, i) => (
              <i key={i} />
            ))}
          </div>
          <figcaption>
            {t(
              `${finished} finished reports. An update never touches them.`,
              `${finished} पूरी हो चुकी शिकायतें। अद्यतन इन्हें कभी नहीं बदलता।`,
              `${finished} पूर्ण झालेल्या तक्रारी. अद्यतन त्यांना कधीही बदलत नाही.`,
            )}
          </figcaption>
        </figure>
      )}
    </>
  );
});
