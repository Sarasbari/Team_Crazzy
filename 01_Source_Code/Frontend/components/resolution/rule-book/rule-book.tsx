"use client";
/** The rule book: rehearse an update, apply it, prove it on every report, rewind it. */
import { useCallback, useEffect, useState } from "react";
import { BookOpen, Check, Expand, FileWarning, Minimize, RotateCcw, ShieldCheck } from "lucide-react";

import type { ActivationResult } from "@/lib/policy-pack/activate";
import type { PolicyCheck, PolicyOverview } from "@/lib/policy-pack/admin";
import type { PolicyError, PolicyFiles } from "@/lib/policy-pack/parse";
import type { Effect, Verification } from "@/lib/policy-pack/proof";
import type { Rewound, RuleWall } from "@/lib/policy-pack/wall";
import type { Copy } from "../model";
import { call, fileKind } from "./api";
import { Details } from "./details";
import { HoldButton } from "./hold-button";
import { ProofCard } from "./proof-card";
import { usePresent } from "./use-present";
import { CaseWall } from "./wall";
import { EFFECTS, effectName } from "./words";

export function RuleBook({ t, reload, onOpen }: { t: Copy; reload: () => void; onOpen: (report: string) => void }) {
  const [overview, setOverview] = useState<PolicyOverview | null>(null);
  const [wall, setWall] = useState<RuleWall | null>(null);
  const [broken, setBroken] = useState(false);
  const [target, setTarget] = useState(2);
  const [files, setFiles] = useState<Partial<PolicyFiles>>({});
  // Remounts the file input so it never shows files that are no longer held.
  const [picker, setPicker] = useState(0);
  const [check, setCheck] = useState<PolicyCheck | null>(null);
  const [verified, setVerified] = useState<(Verification & { version: number }) | null>(null);
  const [errors, setErrors] = useState<PolicyError[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmBack, setConfirmBack] = useState(false);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [focus, setFocus] = useState<Effect | null>(null);
  const { ref, present, toggle } = usePresent<HTMLElement>();

  const load = useCallback(
    () =>
      call<PolicyOverview>({ op: "overview" })
        .then(async (data) => {
          setOverview(data);
          if (!data.installed) return;
          setTarget((v) => (v > data.version ? v : Math.min(data.version + 1, Math.max(...data.available))));
          setWall(await call<RuleWall>({ op: "wall" }));
          setBroken(false);
        })
        .catch(() => setBroken(true)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (!overview) return null;
  if (!overview.installed || !wall)
    return (
      <article className="dv-card rb">
        <p>
          {!overview.installed
            ? t("Rule updates are not installed on this database.", "इस डेटाबेस पर नीति अद्यतन स्थापित नहीं है।", "या डेटाबेसवर धोरण अद्यतन बसवलेले नाही.")
            : broken
              ? t("The rule book could not load. Check that the latest database migration is applied.", "नियम पुस्तिका नहीं खुली। नया डेटाबेस माइग्रेशन लागू है या नहीं जाँचें।", "नियम पुस्तिका उघडली नाही. नवीन डेटाबेस माइग्रेशन लागू आहे का तपासा.")
              : t("Opening the rule book…", "नियम पुस्तिका खुल रही है…", "नियम पुस्तिका उघडत आहे…")}
        </p>
      </article>
    );

  const active = wall.version;
  const rehearsed = check?.tiles;
  const tiles = rehearsed ?? wall.tiles;
  const names = { ...wall.names, ...check?.names };
  const counts = new Map<Effect, number>(EFFECTS.map((e) => [e, 0]));
  for (const tile of tiles) counts.set(tile.effect, counts.get(tile.effect)! + 1);
  const changed = tiles.filter((x) => x.effect !== "same" && x.effect !== "held").length;
  const newDates = tiles.filter((x) => x.before.dueOn !== x.after.dueOn).length;
  const reviews = tiles.filter((x) => x.review).length;
  const compared = !!rehearsed || wall.proof;
  const tile = tiles.find((x) => x.report === selected);
  const finished = wall.finished.includes(selected);

  const headline = rehearsed
    ? t(
        `If you apply version ${target}, ${changed} of ${tiles.length} open reports change.`,
        `संस्करण ${target} लागू करने पर ${tiles.length} में से ${changed} खुली शिकायतें बदलेंगी।`,
        `आवृत्ती ${target} लागू केल्यास ${tiles.length} पैकी ${changed} खुल्या तक्रारी बदलतील.`,
      )
    : wall.proof
      ? t(
          `Version ${active} is in force. It changed ${changed} open reports.`,
          `संस्करण ${active} लागू है। इसने ${changed} खुली शिकायतें बदलीं।`,
          `आवृत्ती ${active} लागू आहे. तिने ${changed} खुल्या तक्रारी बदलल्या.`,
        )
      : t(
          `${tiles.length} open reports are on version ${active}.`,
          `${tiles.length} खुली शिकायतें संस्करण ${active} पर हैं।`,
          `${tiles.length} खुल्या तक्रारी आवृत्ती ${active} वर आहेत.`,
        );

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    setErrors([]);
    setConfirmBack(false);
    try {
      await work();
    } catch (error: unknown) {
      const code = error instanceof Error ? error.message : "";
      setStatus(
        code === "409"
          ? t("Cases changed just now. Try again.", "मामले अभी बदले। फिर कोशिश करें।", "प्रकरणे आत्ताच बदलली. पुन्हा प्रयत्न करा.")
          : code === "422"
            ? t("Check the report ID and date.", "शिकायत क्रमांक और तारीख जाँचें।", "तक्रार क्रमांक आणि तारीख तपासा.")
            : t("That did not work. Nothing changed.", "यह नहीं हुआ। कुछ नहीं बदला।", "हे झाले नाही. काहीही बदलले नाही."),
      );
    } finally {
      setBusy(false);
    }
  }

  const clear = () => {
    setCheck(null);
    setVerified(null);
    setFocus(null);
  };

  const choose = (version: number) => {
    setTarget(version);
    setErrors([]);
    setStatus("");
    clear();
  };

  const rehearse = () =>
    run(async () => {
      const result = await call<PolicyCheck>({ op: "preview", version: target, files });
      setVerified(null);
      setCheck(result.preview ? result : null);
      setErrors(result.errors);
      if (!result.preview)
        setStatus(t("This file has a mistake. The rules in use have not changed.", "फ़ाइल में गलती है। मौजूदा नियम वही हैं।", "फाइलमध्ये चूक आहे. सध्याचे नियम तसेच आहेत."));
    });

  const finish = async (result: ActivationResult) => {
    setErrors(result.errors);
    if (result.outcome === "REJECTED") {
      setStatus(
        t(
          `Refused. Version ${active} is still in force and no report changed.`,
          `अस्वीकार। संस्करण ${active} ही लागू है और कोई शिकायत नहीं बदली।`,
          `नाकारले. आवृत्ती ${active} अजूनही लागू आहे आणि कोणतीही तक्रार बदलली नाही.`,
        ),
      );
    } else {
      setFiles({});
      setPicker((n) => n + 1);
      if (result.outcome === "UNCHANGED")
        setStatus(t("Already in use. Nothing changed.", "पहले से लागू। कुछ नहीं बदला।", "आधीच लागू. काहीही बदलले नाही."));
    }
    // The wall keeps its squares while the new record loads, so the colours sweep across.
    await load();
    clear();
    reload();
  };

  const apply = () => run(async () => finish(await call<ActivationResult>({ op: "activate", version: target, files })));
  const tryBroken = () =>
    run(async () => {
      const result = await call<ActivationResult>({ op: "broken" });
      setVerified(null);
      setErrors(result.errors);
      setStatus(
        t(
          `A broken version 3 file was refused. Version ${active} is still in force and no report changed.`,
          `संस्करण 3 की गलत फ़ाइल अस्वीकार हुई। संस्करण ${active} ही लागू है और कोई शिकायत नहीं बदली।`,
          `आवृत्ती 3 ची चुकीची फाइल नाकारली. आवृत्ती ${active} अजूनही लागू आहे आणि कोणतीही तक्रार बदलली नाही.`,
        ),
      );
      setOverview(await call<PolicyOverview>({ op: "overview" }));
    });

  const goBack = () => {
    if (!confirmBack) return setConfirmBack(true);
    void run(async () => {
      if (wall.rewindTo === null) return finish(await call<ActivationResult>({ op: "reset" }));
      const result = await call<Rewound>({ op: "rewind" });
      await load();
      clear();
      reload();
      // Ready to run the same update again.
      setTarget(result.version + 1);
      setStatus(
        t(
          `Rewound to version ${result.version}. ${result.restored} reports restored`,
          `संस्करण ${result.version} पर वापस। ${result.restored} शिकायतें बहाल`,
          `आवृत्ती ${result.version} वर परत. ${result.restored} तक्रारी पूर्ववत`,
        ) +
          (result.kept.length
            ? t(`; ${result.kept.length} worked on since were left alone.`, `; ${result.kept.length} पर बाद में काम हुआ, वे वैसी ही रहीं।`, `; ${result.kept.length} वर नंतर काम झाले, त्या तशाच ठेवल्या.`)
            : "."),
      );
    });
  };

  const verify = () => run(async () => setVerified(await call<Verification & { version: number }>({ op: "verify" })));

  const find = (value: string) => {
    setSearch(value);
    const report = value.trim().toUpperCase();
    if (/^GRV-\d{5,}$/.test(report)) setSelected(report);
    else if (/^\d{3,}$/.test(report)) setSelected(`GRV-${report.padStart(5, "0")}`);
  };

  async function pickFiles(list: FileList | null) {
    const next: Partial<PolicyFiles> = {};
    for (const file of Array.from(list ?? [])) {
      const text = await file.text();
      const key = fileKind(text);
      if (key) next[key] = text;
      else setStatus(`${file.name}: ${t("not a rule file", "यह नीति फ़ाइल नहीं है", "ही धोरण फाइल नाही")}`);
    }
    setFiles(next);
    clear();
  }

  return (
    <article ref={ref} className="dv-card rb" data-present={present || undefined} aria-busy={busy}>
      <header className="rb-head">
        <div>
          <h3>
            <BookOpen size={22} />
            {t("Rule book", "नियम पुस्तिका", "नियम पुस्तिका")}
          </h3>
          <p>{t("Change the rules, then prove it.", "नियम बदलें, फिर साबित करें।", "नियम बदला, मग सिद्ध करा.")}</p>
        </div>
        <ol className="rb-versions">
          {overview.available.map((v) => (
            <li key={v}>
              <button type="button" data-active={v === active || undefined} aria-pressed={v === target} disabled={busy} onClick={() => choose(v)}>
                <b>V{v}</b>
                <small>{v === active ? t("in force", "लागू", "लागू") : v < active ? t("older", "पुराना", "जुनी") : t("update", "अद्यतन", "अद्यतन")}</small>
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="rb-present" onClick={toggle}>
          {present ? <Minimize size={17} /> : <Expand size={17} />}
          {present ? t("Exit", "बाहर", "बाहेर") : t("Present", "प्रस्तुत करें", "सादर करा")}
        </button>
      </header>

      <div className="rb-steps">
        <button type="button" disabled={busy || target <= active} onClick={rehearse}>
          <i>1</i>
          {t("Rehearse", "अभ्यास", "सराव")} V{target}
        </button>
        <HoldButton disabled={busy || !rehearsed} onDone={() => void apply()}>
          <i>2</i>
          {t("Hold to apply", "लागू करने के लिए दबाए रखें", "लागू करण्यासाठी दाबून ठेवा")} V{target}
        </HoldButton>
        <button type="button" disabled={busy || active === 1} onClick={verify}>
          <i>3</i>
          {t("Verify", "जाँचें", "पडताळा")}
        </button>
        <span className="rb-gap" />
        <button type="button" disabled={busy} onClick={tryBroken}>
          <FileWarning size={16} />
          {t("Try a broken update", "गलत अद्यतन आज़माएँ", "चुकीचे अद्यतन वापरून पहा")}
        </button>
        {active > 1 && (
          <button type="button" disabled={busy} onClick={goBack} onBlur={() => setConfirmBack(false)}>
            <RotateCcw size={16} />
            {confirmBack
              ? t("Press again to confirm", "पुष्टि के लिए फिर दबाएँ", "खात्रीसाठी पुन्हा दाबा")
              : `${t("Rewind to", "वापस", "परत")} V${wall.rewindTo ?? 1}`}
          </button>
        )}
      </div>

      <p className="rb-headline" aria-live="polite">
        {headline}
        {rehearsed && <em> {t("Nothing is written yet.", "अभी कुछ नहीं लिखा गया।", "अजून काहीही लिहिलेले नाही.")}</em>}
      </p>

      {broken && (
        <p className="rb-status" role="alert">
          {t("The wall could not refresh. Reload the page.", "सूची अद्यतन नहीं हुई। पेज फिर खोलें।", "यादी अद्ययावत झाली नाही. पान पुन्हा उघडा.")}
        </p>
      )}
      {status && (
        <p className="rb-status" role="status">
          {status}
        </p>
      )}
      {errors.length > 0 && (
        <ul className="rb-errors" role="alert">
          {errors.slice(0, 20).map((e, i) => (
            <li key={i}>
              <code>{e.file || "—"}</code> {t("line", "पंक्ति", "ओळ")} {e.row}: {e.cause}
            </li>
          ))}
        </ul>
      )}
      {verified && (
        <p className="rb-verdict" data-ok={verified.mismatched.length === 0 || undefined} role="status">
          <ShieldCheck size={26} />
          <span>
            {t(
              `Read again from the database: ${verified.matches} of ${verified.checked} open reports sit where version ${verified.version} puts them.`,
              `डेटाबेस से दोबारा पढ़ा: ${verified.checked} में से ${verified.matches} खुली शिकायतें वहीं हैं जहाँ संस्करण ${verified.version} रखता है।`,
              `डेटाबेसमधून पुन्हा वाचले: ${verified.checked} पैकी ${verified.matches} खुल्या तक्रारी आवृत्ती ${verified.version} नुसारच आहेत.`,
            )}
            {verified.held > 0 && ` ${t(`${verified.held} held for an officer.`, `${verified.held} अधिकारी के लिए रोकी गईं।`, `${verified.held} अधिकाऱ्यासाठी थांबवल्या.`)}`}
          </span>
          {verified.mismatched.slice(0, 5).map((report) => (
            <button type="button" key={report} onClick={() => setSelected(report)}>
              {report}
            </button>
          ))}
        </p>
      )}

      {compared && (
        <div className="rb-counts">
          {EFFECTS.filter((e) => counts.get(e)! > 0 || e === "department").map((e) => (
            <button type="button" key={e} data-effect={e} aria-pressed={focus === e} onClick={() => setFocus(focus === e ? null : e)}>
              <b>{counts.get(e)}</b>
              <span>{effectName(t, e)}</span>
            </button>
          ))}
        </div>
      )}
      <p className="rb-facts">
        {compared && (
          <>
            <span>
              <Check size={14} /> {newDates} {t("get a new deadline", "को नई समय-सीमा", "ना नवी मुदत")}
            </span>
            <span>
              <Check size={14} /> {reviews} {t("need an officer's review", "को अधिकारी की जाँच चाहिए", "ना अधिकाऱ्याची तपासणी हवी")}
            </span>
          </>
        )}
        {wall.outside > 0 && (
          <span>
            {wall.outside}{" "}
            {t("open reports have no category or taluka, so no rule reaches them", "खुली शिकायतों में श्रेणी या तालुका नहीं है", "खुल्या तक्रारींत प्रकार किंवा तालुका नाही")}
          </span>
        )}
      </p>

      <div className="rb-stage">
        <div>
          <CaseWall t={t} tiles={tiles} finished={wall.finished.length} rehearsing={!!rehearsed} focus={focus} selected={selected} onSelect={setSelected} />
        </div>
        <aside>
          <label>
            {t("Find any report", "कोई भी शिकायत खोजें", "कोणतीही तक्रार शोधा")}
            <input value={search} onChange={(e) => find(e.target.value)} placeholder="GRV-00806" />
          </label>
          {tile ? (
            <ProofCard
              t={t}
              tile={tile}
              names={names}
              single={!compared}
              beforeLabel={compared ? t("Before", "पहले", "आधी") : `V${active}`}
              afterLabel={rehearsed ? `V${target} · ${t("not applied", "लागू नहीं", "लागू नाही")}` : `V${active}`}
              onOpen={onOpen}
            />
          ) : (
            <p className="rb-hint">
              {finished
                ? t(`${selected} is finished. No update changes it.`, `${selected} पूरी हो चुकी है। अद्यतन इसे नहीं बदलता।`, `${selected} पूर्ण झाली आहे. अद्यतन ती बदलत नाही.`)
                : selected
                  ? t(
                      `${selected} is not on the wall: no such open report.`,
                      `${selected} सूची में नहीं है।`,
                      `${selected} यादीत नाही.`,
                    )
                  : t("Press any square to see that report.", "शिकायत देखने के लिए कोई भी खाना दबाएँ।", "तक्रार पाहण्यासाठी कोणताही चौकोन दाबा.")}
            </p>
          )}
        </aside>
      </div>

      <Details
        t={t}
        overview={overview}
        check={check}
        picker={picker}
        busy={busy}
        onFiles={(list) => void pickFiles(list)}
        onBackdate={async (report, submittedOn) => {
          let done = false;
          await run(async () => {
            await call({ op: "mark", report, submittedOn });
            done = true;
            await load();
            setStatus(t("Filing date moved.", "तारीख बदली गई।", "तारीख बदलली."));
          });
          return done;
        }}
      />
    </article>
  );
}
