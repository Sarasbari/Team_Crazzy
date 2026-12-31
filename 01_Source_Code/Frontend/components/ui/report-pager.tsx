"use client";
import { useState } from "react";
import type { UiLang } from "@/lib/i18n/ui-labels";

export function ReportPager({
  total,
  page,
  size,
  onPage,
  onSize,
  lang = "en",
}: {
  total: number;
  page: number;
  size: number;
  onPage: (n: number) => void;
  onSize: (n: number) => void;
  lang?: UiLang;
}) {
  const last = Math.max(1, Math.ceil(total / size));
  const index = Math.min(page, last);
  const [jump, setJump] = useState("");
  if (!total) return null;
  const [back, next, rows, of] = (
    {
      en: ["Previous", "Next", "Rows", "of"],
      hi: ["पिछला", "अगला", "पंक्तियाँ", "में से"],
      mr: ["मागील", "पुढील", "ओळी", "पैकी"],
    } as const
  )[lang];
  const numbers = [...new Set([1, index - 1, index, index + 1, last])].filter(
    (n) => n >= 1 && n <= last,
  );
  return (
    <nav className="rv-page" aria-label="Report pages">
      <label>
        {rows}{" "}
        <select value={size} onChange={(e) => onSize(Number(e.target.value))}>
          {[10, 25, 50, 100].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <div>
        <button
          type="button"
          disabled={index === 1}
          aria-label={back}
          onClick={() => onPage(index - 1)}
        >
          ‹ <span>{back}</span>
        </button>
        {numbers.map((n, i) => (
          <span key={n} className="rv-number">
            {i > 0 && n > numbers[i - 1]! + 1 && <span aria-hidden>…</span>}
            <button
              type="button"
              aria-label={"Page " + n}
              aria-current={n === index ? "page" : undefined}
              onClick={() => onPage(n)}
            >
              {n}
            </button>
          </span>
        ))}
        <label className="rv-jump">
          <input
            aria-label="Jump to page"
            type="number"
            min={1}
            max={last}
            placeholder={String(index)}
            value={jump}
            onChange={(e) => setJump(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (Number.isInteger(+jump) && +jump >= 1 && +jump <= last) onPage(+jump);
                setJump("");
              }
            }}
          />{" "}
          / {last}
        </label>
        <button
          type="button"
          disabled={index === last}
          aria-label={next}
          onClick={() => onPage(index + 1)}
        >
          <span>{next}</span> ›
        </button>
      </div>
      <small aria-live="polite" className="civic-mono">
        {(index - 1) * size + 1}–{Math.min(index * size, total)} {of} {total}
      </small>
    </nav>
  );
}
