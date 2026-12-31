"use client";
/** What the citizen added after filing, and the rating they gave the finished work. */
import { useCallback, useEffect, useState } from "react";
import { MessageSquarePlus, RefreshCw } from "lucide-react";
import { api, date, type Copy, type Row } from "./model";

interface Addition {
  id: number;
  note: string | null;
  /** JPEG as base64. */
  photo: string | null;
  at: string;
}
interface Additions {
  items: Addition[];
  rating?: number | null;
}

export function CitizenAdditions({ t, row }: { t: Copy; row: Row }) {
  const [data, set] = useState<Additions>();
  const [failed, fail] = useState(false);
  const load = useCallback((signal?: AbortSignal) => api<Additions>({ op: "additions", report: row.report }, undefined, signal)
    .then((next) => { set(next); fail(false); })
    .catch(() => { if (!signal?.aborted) fail(true); }),
  [row.report]);
  useEffect(() => {
    if (row.protected) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, row.protected]);

  // Protected reports take no additions, so there is nothing to show for them.
  if (row.protected) return null;
  const title = t("Added by the citizen later", "नागरिक ने बाद में जोड़ा", "नागरिकाने नंतर जोडलेले");
  const count = data?.items.length ?? 0;
  return <section className="oc-block" aria-label={title}>
    <h3><MessageSquarePlus size={16} aria-hidden="true" />{title}{data && " · " + count}</h3>
    {failed && !data && <p role="status" className="oc-quiet">{t("Could not load.", "लोड नहीं हुआ।", "लोड झाले नाही.")}</p>}
    {data && !count && <p className="oc-quiet">{t("Nothing added yet.", "अभी कुछ नहीं जोड़ा गया।", "अजून काही जोडलेले नाही.")}</p>}
    {!!count && <ul className="oc-related">{data!.items.map((item) => <li key={item.id}>
      <div>
        {item.note && <p dir="auto">“{item.note}”</p>}
        {item.photo && <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={"data:image/jpeg;base64," + item.photo} alt={t("Photo added by the citizen", "नागरिक का जोड़ा फ़ोटो", "नागरिकाने जोडलेला फोटो")} style={{ maxWidth: "100%", maxHeight: 320 }} />
          <small>{t("Photo not checked by AI.", "फ़ोटो AI ने नहीं जाँचा।", "फोटो AI ने तपासलेला नाही.")}</small>
        </>}
        <small>{date(item.at, t)}</small>
      </div>
    </li>)}</ul>}
    {!!data?.rating && <p>{t("Citizen’s rating", "नागरिक की रेटिंग", "नागरिकाचे रेटिंग")}: <b>{data.rating}/5</b> {"⭐".repeat(data.rating)}</p>}
    <button type="button" onClick={() => void load()}><RefreshCw size={14} aria-hidden="true" /> {t("Check again", "फिर देखें", "पुन्हा पाहा")}</button>
  </section>;
}
