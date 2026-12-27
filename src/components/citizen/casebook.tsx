"use client";

import {EvidenceNotices} from "../paper/evidence-check";
import { useEffect, useState } from "react";
import {
  Construction,
  Footprints,
  Droplets,
  GlassWater,
  FlaskConical,
  Trash2,
  Recycle,
  Waves,
  Lightbulb,
  Zap,
  Hospital,
  ShowerHead,
  FileText,
  MapPinned,
  Landmark,
  Trees,
  ShieldCheck,
  Baby,
  Handshake,
  School,
  Bus,
  Wheat,
  WavesLadder,
  PawPrint,
  ShoppingBasket,
  Siren,
  CloudRainWind,
  Signpost,
  Repeat,
  HeartPulse,
  FolderOpen,
  Plane,
  Search,
} from "lucide-react";
import {PaperNav} from "./edition";
import { PrivateReceipt } from "../resolution/citizen";
import { localize, word } from "../resolution/model";
import type { UiLang } from "@/lib/i18n/ui-labels";
import { catalogLabel } from "@/lib/i18n/catalog";

const icons = [
  Construction,
  Footprints,
  Droplets,
  GlassWater,
  FlaskConical,
  Trash2,
  Recycle,
  Waves,
  Lightbulb,
  Zap,
  Hospital,
  ShowerHead,
  FileText,
  MapPinned,
  Landmark,
  Trees,
  ShieldCheck,
  Baby,
  Handshake,
  School,
  Bus,
  Wheat,
  WavesLadder,
  PawPrint,
  ShoppingBasket,
  Siren,
  CloudRainWind,
  Signpost,
  Repeat,
  HeartPulse,
];
export function CaseIcon({ category }: { category?: string }) {
  const Icon = icons[Number(category?.slice(1)) - 1] ?? FolderOpen;
  return (
    <span aria-hidden className="pc-cut">
      <Icon size={28} />
    </span>
  );
}
type Item = {
  id: string;
  category: string;
  categoryName: string;
  departmentName: string;
  stage: string;
  filed: string;
  title: string;
  department: string | null;
  secret: string;
  due: string;
};
const review = (r: Item) => ["RESPONSE", "NEEDS_INFO"].includes(r.stage);
const group = (r: Item) => (review(r) ? 2 : r.stage === "CLOSED" ? 3 : 1);
export function Casebook({ id }: { id?: string }) {
  const [lang, language] = useState<UiLang>("en");
  const t = localize(lang);
  const [items, set] = useState<Item[]>();
  const [failed, fail] = useState(false);
  const [filter, choose] = useState(0);
  const [q, search] = useState("");
  const [recent, sort] = useState(false);
  useEffect(() => {
    const l = new URLSearchParams(location.search).get("lang");
    if (l === "mr" || l === "hi") queueMicrotask(() => language(l));
    const ctrl = new AbortController();
    const load = () =>
      fetch("/training/cases", { signal: ctrl.signal, cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) throw Error();
          set(await r.json());
          fail(false);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) fail(true);
        });
    void load();
    window.addEventListener("focus", load);
    return () => {
      ctrl.abort();
      window.removeEventListener("focus", load);
    };
  }, []);
  const row = items?.find((r) => r.id === id);
  const visible = items?.filter(
    (r) =>
      (!filter || group(r) === filter) &&
      [r.id, r.title, r.departmentName, r.categoryName, r.department]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase().trim()),
  );
  if (recent) visible?.sort((a, b) => b.filed.localeCompare(a.filed));
  const heading = t("My Cases", "मेरी शिकायतें", "माझ्या तक्रारी");
  return (
    <div className="pc-app"><PaperNav t={t} current="cases" casebook="page"/>
    <main className="pc-book rv-shell">
      <header>
        <a href={(id ? "/my-cases" : "/") + "?lang=" + lang}>
          ← {id ? heading : "NivaranOS"}
        </a>
        <select
          aria-label="Language"
          value={lang}
          onChange={(e) => language(e.target.value as UiLang)}
        >
          <option value="en">English</option>
          <option value="hi">हिंदी</option>
          <option value="mr">मराठी</option>
        </select>
      </header>
      <div className="pc-sky">
        <small>
          {t("Nanded · Demo", "नांदेड़ · नमूना", "नांदेड · नमुना")}
        </small>
        <h1>{id ?? heading}</h1>
      </div>
      <EvidenceNotices report={id} t={t}/>
      {failed ? (
        <button onClick={() => location.reload()}>
          {t("Retry", "फिर प्रयास करें", "पुन्हा प्रयत्न करा")}
        </button>
      ) : !items ? (
        <p role="status">…</p>
      ) : id ? (
        row ? (
          <>
            <h2>{row.title}</h2>
            <a download={row.id+".txt"} href={"data:text/plain;charset=utf-8,"+encodeURIComponent(["NivaranOS",row.id,row.filed,word(t,row.stage),row.departmentName].filter(Boolean).join("\n"))}>{t("Download acknowledgement","पावती डाउनलोड करें","पावती डाउनलोड करा")}</a>
            <PrivateReceipt
              report={id}
              secret={row.secret}
              t={t}
              trainingReceipt
            />
          </>
        ) : (
          <p>
            {t("Receipt unavailable", "रसीद उपलब्ध नहीं", "पावती उपलब्ध नाही")}
          </p>
        )
      ) : (
        <>
          <nav className="pc-counts">
            {[
              t("All", "सभी", "सर्व"),
              t("Active", "सक्रिय", "सक्रिय"),
              t("Your review", "आपकी समीक्षा", "तुमचे परीक्षण"),
              t("Closed", "बंद", "बंद"),
            ].map((label, i) => (
              <button
                key={i}
                aria-pressed={filter === i}
                onClick={() => choose(i)}
              >
                <strong>
                  {items.filter((r) => !i || group(r) === i).length}
                </strong>{" "}
                {label}
              </button>
            ))}
          </nav>
          <div className="pc-extra">
            <Search size={18} />
            <input
              type="search"
              placeholder={t(
                "Search reports or receipt ID",
                "शिकायत या रसीद खोजें",
                "तक्रार किंवा पावती शोधा",
              )}
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Sort"
              value={Number(recent)}
              onChange={(e) => sort(e.target.value === "1")}
            >
              <option value="0">
                {t("Needs your reply first", "पहले आपके जवाब वाली", "आधी तुमच्या उत्तराची गरज असलेल्या")}
              </option>
              <option value="1">
                {t("Newest first", "नई पहले", "नवीन प्रथम")}
              </option>
            </select>
          </div>
          {!visible?.length && (
            <p>{t("No matching cases", "कोई शिकायत नहीं", "तक्रारी नाहीत")}</p>
          )}
          <ul>
            {visible?.map((r) => (
              <li key={r.id} data-state={group(r)}>
                <CaseIcon category={r.category} />
                <div>
                  <small>
                    {r.id} · {r.filed} ·{" "}
                    {catalogLabel(t, r.category, r.categoryName)}
                  </small>
                  <h2>
                    <a href={"/my-cases/" + r.id + "?lang=" + lang}>
                      {r.title}
                    </a>
                  </h2>
                  {r.department && (
                    <p>{catalogLabel(t, r.department, r.departmentName)}</p>
                  )}
                  <div className="pc-flight" aria-hidden>
                    <span
                      style={{
                        width:
                          group(r) === 3
                            ? "100%"
                            : review(r)
                              ? "82%"
                              : r.stage === "ROUTING"
                                ? "10%"
                                : "50%",
                      }}
                    >
                      <Plane size={16} />
                    </span>
                  </div>
                  <strong>{word(t, r.stage)}</strong>
                  {group(r) === 1 && r.due && (
                    <small>
                      {" "}
                      · {t("Due", "समय सीमा", "मुदत")}{" "}
                      {new Date(r.due).toLocaleDateString(lang + "-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                    </small>
                  )}
                </div>
                <a
                  className="pc-cases-link"
                  href={"/my-cases/" + r.id + "?lang=" + lang}
                >
                  {review(r)
                    ? t("Review", "समीक्षा", "परीक्षण")
                    : t("View case", "देखें", "पहा")}{" "}
                  →
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </main></div>
  );
}
