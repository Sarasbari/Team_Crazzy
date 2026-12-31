"use client";
import {staffName,dueDate} from "./staff-copy";
import {useState} from "react";
import { GeoMap } from "./geo";
import { date, word, type Catalog, type Copy, type Desk } from "./model";

export function Briefing({
  desk,
  t,
  open,
  selected,
  catalog,
}: {
  desk: Desk;
  selected?: string;
  t: Copy;
  open: (id: string) => void;
  catalog: Catalog;
}) {
  const [expanded,setExpanded]=useState(false);
  const reasons = [
    "",
    t("Needs review", "समीक्षा", "पुनरावलोकन"),
    t("Escalated", "उच्च प्राथमिकता", "वरिष्ठांकडे"),
    t("Overdue", "विलंब", "विलंब"),
    t("Due within 24 h", "24 घंटे शेष", "२४ तासांत"),
    t("Next deadline", "अगली समय सीमा", "पुढील मुदत"),
  ];
  const totals = desk.performance?.reduce(
    (a, d) => ({ total: a.total + d.total, closed: a.closed + d.closed, late: a.late + d.overdue }),
    { total: 0, closed: 0, late: 0 },
  );
  if (desk.role === "admin")
    return (
      <section className="rv-card rv-brief">
        <h2>{t("Department performance", "विभाग का प्रदर्शन", "विभागाची कामगिरी")}</h2>
        {totals && totals.total > 0 ? (
          <div className="sd-score">
            <div
              className="sd-ring"
              style={{
                background:
                  "conic-gradient(var(--pc-teal) " +
                  (100 * totals.closed) / totals.total +
                  "%,#e6e5db 0)",
              }}
            >
              <b>{Math.round((100 * totals.closed) / totals.total)}%</b>
            </div>
            <div>
              <strong>
                {totals.closed} / {totals.total} {t("closed", "बंद", "बंद")}
              </strong>
              <p>
                {totals.late} {t("past deadline", "समय सीमा पार", "मुदत संपली")}
              </p>
            </div>
          </div>
        ) : (
          <p>{t("No reports yet", "अभी कोई शिकायत नहीं", "अद्याप तक्रारी नाहीत")}</p>
        )}
        <details className="sd-explain">
          <summary>{t("About these figures", "आँकड़ों के बारे में", "आकडेवारीबद्दल")}</summary>
          <p>
            {t(
              "Repeat rate counts reports linked to earlier closures. Bottleneck shows the most common open stage.",
              "दोबारा दर्ज मामलों का प्रतिशत और सबसे आम लंबित चरण।",
              "पुन्हा आलेल्या तक्रारींचे प्रमाण व सर्वाधिक प्रलंबित टप्पा.",
            )}
          </p>
        </details>
        <details><summary>{t("Compare departments","विभागों की तुलना","विभागांची तुलना")}</summary>
        <div className="rv-scroll">
          <table>
            <thead>
              <tr>
                {[
                  word(t, "department"),
                  t("Closed / total", "बंद / कुल", "बंद / एकूण"),
                  t("Overdue", "विलंब", "विलंब"),
                  t("Repeat", "पुनरावृत्ति", "पुनरावृत्ती"),
                  t("Bottleneck", "रुकावट", "अडथळा"),
                ].map((v) => (
                  <th key={v}>{v}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {desk.performance?.map((d) => (
                <tr key={d.unit}>
                  <th>{catalog.departments.find((x) => x.id === d.unit)?.name ?? (d.unit==="Routing"?t("Routing","विभाग चयन","विभाग निवड"):d.unit)}</th>
                  <td>
                    {d.closed} / {d.total}
                    <span className="sd-meter">
                      <i style={{ width: (100 * d.closed) / Math.max(1, d.total) + "%" }} />
                    </span>
                  </td>
                  <td>{d.overdue}</td>
                  <td>{d.total ? ((100 * d.repeats) / d.total).toFixed(1) + "%" : "—"}</td>
                  <td>{d.bottleneck ? word(t, d.bottleneck) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></details>
        <details>
          <summary>
            {t("Evidence access history", "प्रमाण का इतिहास", "पुरावा इतिहास")} ·{" "}
            {desk.access?.length ?? 0}
          </summary>
          <div className="rv-scroll">
            {desk.access?.map((a, i) => (
              <p key={i}>
                <code>{a.report}</code> · {a.actor==="Citizen"?word(t,"citizen"):a.actor} · {({
                  SITE_VIEW:t("SITE_VIEW","स्थल देखा","स्थळ पाहिले"),
                  IMAGE:t("IMAGE","फ़ोटो देखी","फोटो पाहिला"),
                  RELEASE:t("RELEASE","प्रमाण साझा किया","पुरावा उपलब्ध केला"),
                  COMPARISON:t("COMPARISON","तुलना देखी","तुलना पाहिली")
                } as Record<string,string>)[a.activity]??a.activity} · {date(a.happened,t)} IST
              </p>
            ))}
          </div>
        </details>
      </section>
    );
  const crew =
    desk.roster
      ?.filter((m) => desk.loads?.[m.id] !== undefined)
      .sort((a, b) => desk.loads![a.id]! - desk.loads![b.id]!) ?? [];
  const peak = Math.max(1, ...crew.map((m) => desk.loads![m.id]!));
  return (
    <section className="rv-card rv-brief">
      <h2>
        {desk.role === "department"
          ? t("Workload & deadlines", "कार्यभार और समय", "कामाचा भार व मुदत")
          : desk.role === "worker"
            ? t("Next visits", "अगले दौरे", "पुढील भेटी")
            : t("Priority inbox", "प्राथमिकता", "प्राधान्यक्रम")}
      </h2>
      {desk.role === "department" && (
        <div className="sd-crew">
          {crew.length === 0 && (
            <p>{t("No active members", "सक्रिय कर्मचारी नहीं", "सक्रिय सदस्य नाहीत")}</p>
          )}
          {crew.map((m) => (
            <div key={m.id}>
              <b>{staffName(t,m.person)}</b>
              <span className="sd-meter">
                <i style={{ width: (100 * desk.loads![m.id]!) / peak + "%" }} />
              </span>
              <span>
                {desk.loads![m.id]} {t("active", "सक्रिय", "सक्रिय")}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="rv-focus">
        {desk.focus?.slice(0,expanded?undefined:3).map((x, i) => (
          <button
            type="button"
            key={x.report}
            aria-pressed={selected === x.report}
            data-urgent={x.urgency <= 3}
            onClick={() => open(x.report)}
          >
            <b className="sd-num">{String(i + 1).padStart(2, "0")}</b>
            <span>
              <code>{x.report}</code>
              <small>{word(t, x.stage)}</small>
            </span>
            <span>
              <strong>{reasons[x.urgency]}</strong>
              <small>{x.due ? dueDate(t,x.due) : "—"}</small>
            </span>
          </button>
        ))}
      </div>
      {(desk.focus?.length??0)>3&&<button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        {expanded?t("Show fewer","कम दिखाएँ","कमी दाखवा"):t("Show all","सब दिखाएँ","सर्व दाखवा")+" ("+desk.focus?.length+")"}
      </button>}
      {!desk.focus?.length && (
        <p>{t("No active cases.", "सक्रिय शिकायत नहीं।", "सक्रिय तक्रारी नाहीत.")}</p>
      )}
      {!!desk.hotspots?.length && (
        <details>
          <summary>
            {t(
              "Hotspots · open reports by approximate area",
              "क्षेत्रवार शिकायतें",
              "परिसरातील तक्रारी",
            )}{" "}
            · {desk.hotspots.length}
          </summary>
          <GeoMap spots={desk.hotspots} t={t} />
          <div className="rv-flex">
            {desk.hotspots.map((h) => (
              <span className="rv-chip" key={h.lat + "-" + h.lng}>
                {h.lat}, {h.lng} · {h.n}
              </span>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
