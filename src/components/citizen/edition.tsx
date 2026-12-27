"use client";
import {sampleNotice} from "./public-label";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Landmark, Plus } from "lucide-react";
import type { Copy } from "../resolution/model";
import type { Place, VillageBoard, VillageEntry } from "@/lib/village";
import { catalogLabel } from "@/lib/i18n/catalog";

type Tab = "home" | "news" | "announcements" | "nearby" | "cases";
type Summary = {
  id: string;
  total: number;
  closed: number;
  resolved: number;
  submitted: number;
  active: number;
  first: string;
  last: string;
};
type Story = {
  id: string;
  title: string;
  body: string;
  office: string;
  image: string;
};
type Options = {
  t: Copy;
  demo?: boolean;
  token?: string;
  place?: Place;
  village?: boolean;
};

export function useEdition() {
  const router = useRouter();
  const query = useSearchParams();
  const view = query.get("section");
  const tab =
    view === "news" || view === "announcements" || view === "nearby"
      ? view
      : "home";
  function open(section: Tab, id?: string) {
    const url = new URL(location.href);
    url.hash = "";
    url.searchParams.delete("desk");
    if (section === "home") url.searchParams.delete("section");
    else url.searchParams.set("section", section);
    if (id) url.searchParams.set("item", id);
    else url.searchParams.delete("item");
    if (url.href !== location.href) router.push(url.pathname + url.search, { scroll: false });
    window.scrollTo(0, 0);
  }
  return { tab, open, item: query.get("item") };
}
export function PaperNav({
  t,
  current,
  visit,
  report,
  children,
  nearby = true,
  guest = false,
  extra,
  casebook,
}: {
  t: Copy;
  current: string;
  visit?: (tab: Tab) => void;
  report?: () => void;
  casebook?: "entry" | "page";
  children?: ReactNode;
  nearby?: boolean;
  guest?: boolean;
  extra?: ReactNode;
}) {
  const form = useId();
  // The isolated casebook is a separate document. Use ordinary GET navigation
  // across that boundary and preserve the in-memory live session everywhere else.
  function destination(tab: Tab | "report") {
    if (casebook === "page" || (casebook === "entry" && tab === "cases")) {
      return {
        form,
        formAction: tab === "cases" ? "/my-cases" : "/",
        name: tab === "cases" || tab === "home" ? undefined : "section",
        value: tab,
      };
    }
    return {onClick: tab === "report" ? report : () => visit?.(tab)};
  }
  const tabs: Record<Tab, string> = {
    home: t("Home", "होम", "मुख्यपृष्ठ"),
    news: t("News", "समाचार", "बातम्या"),
    announcements: t("Announcements", "घोषणाएँ", "घोषणा"),
    nearby: t("Community", "समुदाय", "समुदाय"),
    cases: t("My Cases", "मेरी शिकायतें", "माझ्या तक्रारी"),
  };
  return (
    <div className="ed-bar">
      {casebook && <form hidden id={form} method="get">
        <input type="hidden" name="lang" value={t("en","hi","mr")} />
      </form>}
      <div className="ed-line">
        <button className="ed-brand" {...destination("home")}>
          <span>
            Nivaran<b>OS</b>
          </span>
        </button>
        <nav
          aria-label={
            guest
              ? t("District navigation", "जिला नेविगेशन", "जिल्हा नेव्हिगेशन")
              : t("Citizen navigation", "नागरिक नेविगेशन", "नागरिक नेव्हिगेशन")
          }
        >
          <div className="ed-tabs">
            {(Object.keys(tabs) as Tab[]).map((key) =>
              key === "nearby" && !nearby ? null : (
                <button
                  key={key}
                  aria-current={current === key ? "page" : undefined}
                  {...destination(key)}
                >
                  {tabs[key]}
                </button>
              ),
            )}
            {extra}
          </div>
          <button className="ed-report" {...destination("report")}>
            <Plus size={18} />
            {t("Report", "दर्ज करें", "तक्रार करा")}
          </button>
        </nav>
        {children}
      </div>
    </div>
  );
}

function stories(rows: Summary[], t: Copy): Story[] {
  return ["D002", "D001", "D003", "D005"].flatMap((id) => {
    const r = rows.find((x) => x.id === id);
    if (!r) return [];
    const n = r.closed + r.resolved;
    const title =
      id === "D002"
        ? t(
            n + " of " + r.total + " water reports marked resolved or closed",
            r.total + " में से " + n + " जल शिकायतें हल या बंद",
            r.total + " पैकी " + n + " पाणी तक्रारींचे निराकरण किंवा बंद",
          )
        : id === "D001"
          ? t(
              r.active + " public works reports in progress",
              "लोक निर्माण की " + r.active + " शिकायतों पर काम जारी",
              "सार्वजनिक बांधकामाच्या " + r.active + " तक्रारींवर काम सुरू",
            )
          : id === "D003"
            ? t(
                n + " sanitation reports resolved or closed",
                "सफाई की " + n + " शिकायतें हल या बंद",
                "स्वच्छतेच्या " + n + " तक्रारी निकाली किंवा बंद",
              )
            : t(
                r.active + " electricity reports in progress",
                "बिजली की " + r.active + " शिकायतों पर काम जारी",
                "विजेच्या " + r.active + " तक्रारींवर काम सुरू",
              );
    return [
      {
        id,
        title,
        office: catalogLabel(
          t,
          id,
          (
            {
              D001: "Public works",
              D002: "Water supply",
              D003: "Sanitation",
              D005: "Electricity",
            } as Record<string, string>
          )[id]!,
        ),
        image: id === "D002" ? "chapter-3" : id,
        body: t(
          "The district sample includes " +
            r.closed +
            " closed reports and " +
            r.resolved +
            " marked resolved. Another " +
            r.active +
            " are in progress and " +
            r.submitted +
            " are marked submitted.",
          "जिले के नमूने में " +
            r.closed +
            " बंद और " +
            r.resolved +
            " हल की गई शिकायतें हैं। " +
            r.active +
            " पर काम जारी है और " +
            r.submitted +
            " दर्ज हैं।",
          "जिल्ह्याच्या नमुन्यात " +
            r.closed +
            " बंद आणि " +
            r.resolved +
            " सोडवलेल्या तक्रारी आहेत. " +
            r.active +
            " प्रगतीत आणि " +
            r.submitted +
            " दाखल आहेत.",
        ),
      },
    ];
  });
}

function StoryCard({
  story,
  mini,
  demo,
  t,
  read,
}: {
  story: Story;
  mini?: boolean;
  demo: boolean;
  t: Copy;
  read: () => void;
}) {
  const Title = mini ? "h3" : "h2";
  return (
    <article className={"ed-sheet ed-story " + (mini ? "ed-mini" : "")}>
      <div
        className="ed-art"
        data-id={story.id}
        style={{ backgroundImage: "url(/paper/" + story.image + ".webp)" }}
      />
      <div className="ed-copy">
        <div className="ed-meta">
          {story.office}
          {demo && t(" · Sample", " · नमूना", " · नमुना")}
        </div>
        <Title dir="auto">{story.title}</Title>
        {!mini && <p dir="auto">{story.body}</p>}
        <button className="ed-link" onClick={read}>
          {t("Read story", "समाचार पढ़ें", "बातमी वाचा")}{" "}
          <ArrowRight size={16} />
        </button>
      </div>
    </article>
  );
}
function Portrait({ sample }: { sample: boolean }) {
  return (
    <span className="ed-portrait" data-collector={sample}>
      {!sample && <Landmark />}
    </span>
  );
}

export function Edition({
  t,
  demo = false,
  token,
  place,
  village = true,
  home = false,
  manage,
}: Options & { home?: boolean; manage: () => void }) {
  const { open, tab, item } = useEdition();
  const taluka = place?.taluka || "Nanded",
    locality = place?.locality || "CIDCO";
  const [rows, setRows] = useState<Summary[]>();
  const [board, save] = useState<VillageBoard>();
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const opts = { signal: ctrl.signal, cache: "no-store" as const };
    async function load() {
      try {
        if (demo && tab !== "announcements") {
          const res = await fetch("/training/news", opts);
          if (!res.ok) throw Error();
          const result = await res.json();
          if (!ctrl.signal.aborted) setRows(result);
        }
        if (village && (!demo || tab === "announcements" || home)) {
          const res = await fetch("/api/v1/village", {
            ...opts,
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(token ? { authorization: "Bearer " + token } : {}),
            },
            body: JSON.stringify({ op: "board", taluka, locality }),
          });
          if (!res.ok) throw Error();
          const result = (await res.json()) as VillageBoard;
          if (!ctrl.signal.aborted) save(result);
        }
        if (!ctrl.signal.aborted) fail(false);
      } catch {
        if (!ctrl.signal.aborted) fail(true);
      }
    }
    void load();
    window.addEventListener("focus", load);
    const timer = window.setInterval(load, 60000);
    return () => {
      clearInterval(timer);
      ctrl.abort();
      window.removeEventListener("focus", load);
    };
  }, [attempt, demo, home, tab, token, taluka, locality, village]);
  const published = (error ? [] : (board?.items ?? [])).filter(
    (i) =>
      ["published", "corrected"].includes(i.state) && i.kind !== "community",
  );
  const notices = published.filter((i) => i.kind === "notice");
  const news = demo
    ? stories(rows ?? [], t)
    : published
        .filter((i) => i.kind !== "notice")
        .map((i) => ({
          id: i.id,
          title: i.content.title,
          body: i.content.body,
          office: i.office ?? locality,
          image: "city",
        }));
  const selected = news.find((i) => i.id === item);
  const notice = notices.find((i) => i.id === item) ?? notices[0];
  const sample = (i: VillageEntry) =>
    demo && i.office === "Nanded training office";
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(t("en-IN", "hi-IN", "mr-IN"), {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  const dates = rows?.length
    ? date(rows.map((i) => i.first).sort()[0]!) +
      " – " +
      date(
        rows
          .map((i) => i.last)
          .sort()
          .at(-1)!,
      )
    : "";
  const read = (s: Story) => open("news", s.id);
  const loading =
    (village && !board && (!demo || tab === "announcements")) ||
    (demo && tab === "news" && !rows);
  const empty = error ? (
    <button className="ed-link" onClick={() => retry((x) => x + 1)}>
      {t("Unable to load. Retry", "फिर कोशिश करें", "पुन्हा प्रयत्न करा")}
    </button>
  ) : (
    <p role="status">
      {loading
        ? t("Loading…", "लोड हो रहा है…", "लोड होत आहे…")
        : t(
            "No approved updates here yet.",
            "अभी कोई स्वीकृत अपडेट नहीं है।",
            "अद्याप कोणत्याही मंजूर बातम्या नाहीत.",
          )}
    </p>
  );
  useEffect(() => {
    const el = dialog.current;
    if (selected && tab === "news" && el && !el.open) el.showModal();
  }, [selected, tab]);
  const close = () => open("news");
  if (home)
    return (
      <div className="ed ed-twins">
        {news[0] && (
          <StoryCard
            mini
            demo={demo}
            story={news[0]}
            t={t}
            read={() => read(news[0]!)}
          />
        )}
        {notice && (
          <article className="ed-sheet ed-side">
            <div className="ed-by">
              <Portrait sample={sample(notice)} />
              <div>
                <b>
                  {sample(notice)
                    ? t(
                        "From the Collector",
                        "जिलाधिकारी से",
                        "जिल्हाधिकाऱ्यांकडून",
                      )
                    : notice.office}
                </b>
                <small>
                  {demo
                    ? t("Sample announcement", "नमूना घोषणा", "नमुना घोषणा")
                    : date(notice.starts)}
                </small>
              </div>
            </div>
            <button
              className="ed-link"
              onClick={() => open("announcements", notice.id)}
            >
              {notice.content.title} →
            </button>
          </article>
        )}
      </div>
    );
  const announcements = tab === "announcements";
  return (
    <section className="ed ed-page" key={tab}>
      <div className="ed-meta">
        {demo && (
          <span>{t("Demo edition", "नमूना संस्करण", "नमुना आवृत्ती")}</span>
        )}
        {t("Nanded district", "नांदेड़ जिला", "नांदेड जिल्हा")} ·{" "}
        {t("Citizen portal", "नागरिक पोर्टल", "नागरिक पोर्टल")}
      </div>
      <div className="ed-title">
        <h1>
          {announcements
            ? t("Announcements", "घोषणाएँ", "घोषणा")
            : t("District news", "जिला समाचार", "जिल्हा बातम्या")}
        </h1>
        <small>
          {!announcements && demo ? dates : taluka + " · " + locality}
        </small>
      </div>
      {announcements ? (
        notice ? (
          <div className="ed-notices">
            <article className="ed-sheet ed-letter">
              <div className="ed-by">
                <Portrait sample={sample(notice)} />
                <div>
                  <b>
                    {sample(notice)
                      ? t("Meera Deshmukh", "मीरा देशमुख", "मीरा देशमुख")
                      : notice.office}
                  </b>
                  {sample(notice) && (
                    <small>
                      {t(
                        "District Collector, Nanded · Fictional profile",
                        "जिलाधिकारी, नांदेड़ · काल्पनिक",
                        "जिल्हाधिकारी, नांदेड · काल्पनिक",
                      )}
                    </small>
                  )}
                  <small>
                    {date(notice.starts)} – {date(notice.ends)}
                  </small>
                </div>
              </div>
              <div className="ed-meta">
                {demo
                  ? t("Sample notice", "नमूना सूचना", "नमुना सूचना")
                  : notice.office}
              </div>
              <h2 dir="auto">{notice.content.title}</h2>
              <p dir="auto">{sampleNotice(notice.office,notice.content.body)}</p>
              {notice.correction && <p>{notice.correction}</p>}
              {sample(notice) &&
              notice.content.title.startsWith("How to follow") ? (
                <a
                  className="ed-link"
                  href={"/my-cases?lang=" + t("en", "hi", "mr")}
                >
                  {t(
                    "Open My Cases",
                    "मेरी शिकायतें खोलें",
                    "माझ्या तक्रारी उघडा",
                  )}{" "}
                  →
                </a>
              ) : (
                <button className="ed-link" onClick={manage}>
                  {t("Open My Village", "मेरा गाँव खोलें", "माझे गाव उघडा")} →
                </button>
              )}
            </article>
            <aside className="ed-sheet ed-side">
              <h3>{t("Notice board", "सूचना पट्ट", "सूचना फलक")}</h3>
              {notices.map((n) => (
                <button
                  key={n.id}
                  className="ed-row"
                  aria-pressed={n === notice}
                  onClick={() => open("announcements", n.id)}
                >
                  <small>{date(n.starts)}</small>
                  {n.content.title}
                </button>
              ))}
            </aside>
          </div>
        ) : (
          empty
        )
      ) : news.length ? (
        <>
          <StoryCard
            story={news[0]!}
            demo={demo}
            t={t}
            read={() => read(news[0]!)}
          />
          <div className="ed-twins">
            {news.slice(1).map((s) => (
              <StoryCard
                key={s.id}
                story={s}
                demo={demo}
                mini
                t={t}
                read={() => read(s)}
              />
            ))}
          </div>
          {selected && (
            <dialog aria-labelledby="ed-headline" ref={dialog} onCancel={close}>
              <div className="ed-meta">{selected.office}</div>
              <h2 id="ed-headline">{selected.title}</h2>
              <p>{selected.body}</p>
              {demo ? (
                <small>
                  {t(
                    "Sample counts exclude protected reports. Closure does not confirm a repair.",
                    "नमूने में सुरक्षित शिकायतें नहीं हैं। बंद होने से मरम्मत की पुष्टि नहीं होती।",
                    "नमुन्यात संरक्षित तक्रारी नाहीत. बंद झाल्याने दुरुस्तीची खात्री होत नाही.",
                  )}
                </small>
              ) : (
                <button onClick={manage}>
                  {t("My Village", "मेरा गाँव", "माझे गाव")}
                </button>
              )}
              <button className="ed-link" onClick={close}>
                {t("Close", "बंद करें", "बंद करा")}
              </button>
            </dialog>
          )}
        </>
      ) : (
        empty
      )}
    </section>
  );
}
