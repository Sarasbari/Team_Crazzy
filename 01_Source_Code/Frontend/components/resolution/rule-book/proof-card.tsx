"use client";
/** Before and after for one report, and the rule that decided it. */
import { ArrowRight, Lock } from "lucide-react";

import type { Side, Tile } from "@/lib/policy-pack/proof";
import { publicLabel } from "../../citizen/public-label";
import type { Copy } from "../model";
import { effectName, formatDay, heldReason } from "./words";

interface ProofProps {
  t: Copy;
  tile: Tile;
  names: Record<string, string>;
  beforeLabel: string;
  afterLabel: string;
  /** True when there is nothing to compare: the report simply stands as it is. */
  single: boolean;
  onOpen: (report: string) => void;
}

export function ProofCard({ t, tile, names, beforeLabel, afterLabel, single, onOpen }: ProofProps) {
  const unit = (id: string | null) =>
    tile.hidden
      ? t("Restricted desk", "सुरक्षित कक्ष", "संरक्षित कक्ष")
      : id
        ? (names[id] ?? publicLabel(t, id))
        : t("Not assigned", "आवंटित नहीं", "नेमलेले नाही");
  const side = (title: string, value: Side, other: Side) => (
    <dl>
      <dt className="rb-side">{title}</dt>
      <dt>{t("Department", "विभाग", "विभाग")}</dt>
      <dd data-changed={value.departmentId !== other.departmentId || undefined}>{unit(value.departmentId)}</dd>
      <dt>{t("Due", "अंतिम तिथि", "मुदत")}</dt>
      <dd data-changed={value.dueOn !== other.dueOn || undefined}>
        {formatDay(t, value.dueOn)}
        {value.slaDays !== null && ` · ${value.slaDays} ${t("days allowed", "दिन", "दिवस")}`}
      </dd>
      <dt>{t("Still to be asked", "अभी पूछना बाकी", "अजून विचारायचे")}</dt>
      <dd data-changed={value.missing.join() !== other.missing.join() || undefined}>
        {tile.hidden ? t("Not shown", "नहीं दिखाया", "दाखवत नाही") : value.missing.length ? value.missing.map((id) => names[id] ?? id).join(" · ") : "—"}
      </dd>
    </dl>
  );

  return (
    <section className="rb-proof" data-effect={tile.effect}>
      <header>
        <strong>{tile.report}</strong>
        {!single && <span className="rb-badge">{effectName(t, tile.effect)}</span>}
        {tile.review && <span className="rb-badge rb-badge-plain">{t("Needs officer review", "अधिकारी की जाँच ज़रूरी", "अधिकाऱ्याची तपासणी आवश्यक")}</span>}
        <button type="button" onClick={() => onOpen(tile.report)}>
          {t("Open report", "शिकायत देखें", "तक्रार पहा")} <ArrowRight size={15} />
        </button>
      </header>
      <div className="rb-sides">
        {side(beforeLabel, tile.before, single ? tile.before : tile.after)}
        {!single && (
          <>
            <ArrowRight className="rb-arrow" size={28} aria-hidden="true" />
            {side(afterLabel, tile.after, tile.before)}
          </>
        )}
      </div>
      <p className="rb-why">
        {tile.hidden || tile.categoryId === null ? (
          <>
            <Lock size={14} />{" "}
            {t("Restricted report: subject, place and desk are not shown here.", "गोपनीय शिकायत: विषय, स्थान और कक्ष यहाँ नहीं दिखाए जाते।", "गोपनीय तक्रार: विषय, ठिकाण आणि कक्ष येथे दाखवले जात नाही.")}
          </>
        ) : tile.local ? (
          t(
            `Why: a local rule for ${publicLabel(t, tile.categoryId)} in ${tile.taluka} taluka.`,
            `कारण: ${tile.taluka} तालुका में ${publicLabel(t, tile.categoryId)} के लिए स्थानीय नियम।`,
            `कारण: ${tile.taluka} तालुक्यातील ${publicLabel(t, tile.categoryId)} साठी स्थानिक नियम.`,
          )
        ) : (
          t(
            `Why: the general rule for ${publicLabel(t, tile.categoryId)} (${tile.taluka} taluka).`,
            `कारण: ${publicLabel(t, tile.categoryId)} का सामान्य नियम (${tile.taluka} तालुका)।`,
            `कारण: ${publicLabel(t, tile.categoryId)} चा सर्वसाधारण नियम (${tile.taluka} तालुका).`,
          )
        )}
      </p>
      {tile.held && <p className="rb-why">{heldReason(t, tile.held)}</p>}
    </section>
  );
}
