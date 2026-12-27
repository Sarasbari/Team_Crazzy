"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Pause, Pencil, Play, RotateCcw, Search } from "lucide-react";
import type { UiLang } from "@/lib/i18n/ui-labels";

const starts = [0, 3, 6, 9, 12.65];
const copy = {
  en: {
    title: ["Your city.", "Your ", "voice"],
    voice: "Record voice",
    type: "Type report",
    track: "Track a report",
    play: "Play",
    pause: "Pause",
    replay: "Replay",
    steps: [
      "Speak or type in your language.",
      "Check your details before sending.",
      "Follow updates in My Cases.",
    ],
    scenes: [
      "A resident reports a water leak.",
      "The report travels to the officer.",
      "The officer assigns it to Water Supply.",
      "A crew repairs the pipe.",
      "The resident gets a resolution update.",
    ],
  },
  hi: {
    title: ["आपका शहर।", "आपकी ", "आवाज़"],
    voice: "बोलकर दर्ज करें",
    type: "शिकायत लिखें",
    track: "स्थिति देखें",
    play: "चलाएँ",
    pause: "रोकें",
    replay: "फिर से देखें",
    steps: [
      "अपनी भाषा में बोलें या लिखें।",
      "भेजने से पहले जानकारी जाँचें।",
      "स्थिति जानने के लिए आईडी रखें।",
    ],
    scenes: [
      "एक नागरिक पानी के रिसाव की सूचना देती हैं।",
      "शिकायत अधिकारी तक पहुँचती है।",
      "अधिकारी शिकायत जल विभाग को सौंपते हैं।",
      "कर्मचारी पाइप ठीक करते हैं।",
      "नागरिक को समाधान की सूचना मिलती है।",
    ],
  },
  mr: {
    title: ["तुमचं शहर.", "तुमचा ", "आवाज"],
    voice: "बोलून नोंदवा",
    type: "तक्रार लिहा",
    track: "स्थिती पहा",
    play: "सुरू करा",
    pause: "थांबवा",
    replay: "पुन्हा पहा",
    steps: [
      "आपल्या भाषेत बोला किंवा लिहा.",
      "तपशील आणि विभाग तपासा.",
      "स्थिती पाहण्यासाठी क्रमांक जपा.",
    ],
    scenes: [
      "एक नागरिक पाणी गळतीची तक्रार नोंदवते.",
      "तक्रार अधिकाऱ्यांकडे पोहोचते.",
      "अधिकारी तक्रार पाणीपुरवठा विभागाकडे पाठवतात.",
      "कर्मचारी पाइप दुरुस्त करतात.",
      "नागरिकाला तक्रार सुटल्याचा संदेश मिळतो.",
    ],
  },
};

export function Story({ lang }: { lang: UiLang }) {
  const video = useRef<HTMLVideoElement>(null);
  const [chapter, setChapter] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [still, setStill] = useState<number | null>(0);
  const [failed, setFailed] = useState(false);
  const t = copy[lang];
  useEffect(() => {
    const player = video.current!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection;
    const pause = () => {
      if (motion.matches || document.hidden) player.pause();
    };
    if (!motion.matches && !connection?.saveData) void player.play().catch(() => {});
    motion.addEventListener("change", pause);
    document.addEventListener("visibilitychange", pause);
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) player.pause();
    });
    observer.observe(player);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", pause);
      motion.removeEventListener("change", pause);
    };
  }, []);
  function play(restart = false) {
    const player = video.current!;
    if (restart) setChapter(0);
    if (restart || still !== null) player.currentTime = restart ? 0 : (starts[chapter] ?? 0);
    void player.play().catch(() => setPlaying(false));
  }
  return (
    <figure className="pc-story">
      <div className="pc-film">
        {(still !== null || failed) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={"/paper/chapter-" + chapter + ".webp"}
            alt=""
            width={620}
            height={400}
            fetchPriority={chapter === 0 ? "high" : "auto"}
            decoding={chapter === 0 ? "sync" : "async"}
          />
        )}
        <video
          ref={video}
          muted
          loop
          playsInline
          preload="none"
          aria-hidden="true"
          src="/paper/journey.webm"
          onError={() => setFailed(true)}
          onPlaying={() => {
            setStill(null);
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => {
            if (!e.currentTarget.paused)
              setChapter(starts.filter((n) => n <= e.currentTarget.currentTime).length - 1);
          }}
          style={{ visibility: still === null && !failed ? "visible" : "hidden" }}
        />
      </div>
      <div className="pc-chapters">
        {t.scenes.map((label, i) => (
          <button
            key={i}
            aria-label={label}
            aria-pressed={i === chapter}
            onClick={() => {
              video.current?.pause();
              setStill(i);
              setChapter(i);
            }}
          />
        ))}
      </div>
      <figcaption>
        {t.scenes[chapter]}
        {!failed && (
          <span>
            <button aria-label={t.replay} onClick={() => play(true)}>
              <RotateCcw size={16} />
            </button>
            <button
              aria-label={playing ? t.pause : t.play}
              onClick={() => (playing ? video.current?.pause() : play())}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
          </span>
        )}
      </figcaption>
    </figure>
  );
}

export function Welcome({
  lang,
  labels,
  training = false,
  intro,
  district,
  start,
}: {
  lang: UiLang;
  labels: string[];
  training?: boolean;
  intro: string;
  district: string;
  start: (choice: "voice" | "edit" | "track") => void;
}) {
  const t = copy[lang];
  return (
    <div className="pc-welcome">
      <div className="pc-hero">
        <div className="pc-intro">
          <span className="pc-eyebrow">{district}</span>
          <h1>
            {t.title[0]}
            <br />
            {t.title[1]}
            <em>{t.title[2]}</em>
            <span>.</span>
          </h1>
          <p>{intro}</p>
          <div className="pc-actions">
            {!training && (
              <button className="pc-primary" onClick={() => start("edit")}>
                <span>
                  <Mic size={19} />
                </span>
                {lang==="mr"?"बोला किंवा लिहा":lang==="hi"?"बोलें या लिखें":"Report a problem"}
              </button>
            )}
            {training && <button className={training ? "pc-primary" : undefined} onClick={() => start("edit")}>
              {training ? (
                <span>
                  <Pencil size={17} />
                </span>
              ) : (
                <Pencil size={17} />
              )}
              {t.type}
            </button>}
            <button className="pc-link" onClick={() => start("track")}>
              <Search size={16} />
              {t.track}
            </button>
          </div>
        </div>
        <Story lang={lang} />
      </div>
      <ol className="pc-steps">
        {labels.map((label, i) => (
          <li key={i}>
            <span>0{i + 1}</span>
            <div>
              <b>{label.replace(/^[0-9०-९]+\.\s*/, "")}</b>
              <p>
                {training
                  ? {
                      en: [
                        "Describe the issue in your own words.",
                        "Check your report before sending.",
                        "Keep your receipt to follow the repair.",
                      ],
                      hi: [
                        "समस्या अपने शब्दों में लिखें।",
                        "फ़ोटो, स्थान या पता जोड़ें।",
                        "प्रगति देखने के लिए रसीद रखें।",
                      ],
                      mr: [
                        "समस्या स्वतःच्या शब्दांत लिहा.",
                        "फोटो, स्थान किंवा खूण जोडा.",
                        "प्रगती पाहण्यासाठी पावती ठेवा.",
                      ],
                    }[lang][i]
                  : t.steps[i]}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
