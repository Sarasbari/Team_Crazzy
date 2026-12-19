"use client";

import { useEffect, useState } from "react";
import type { Copy } from "@/components/resolution/model";

type Item = { id: string; status: string; filed: string; due: string | null; department: string | null };

export function CaseHistory({ t, token, onExpired, track }: {
  t: Copy; token: string; onExpired: () => void; track?: (id: string) => void;
}) {
  const [query, setQuery] = useState({ q: "", view: "all", after: "" });
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState("");
  const [phase, setPhase] = useState<"loading" | "ready" | "failed">("loading");
  const status: Record<string,string> = {
    Submitted: t("Submitted","दर्ज","दाखल"),
    "In Progress": t("In progress","कार्य जारी","काम सुरू"),
    Resolved: t("Resolved","हल हुआ","निराकरण झाले"),
    Closed: t("Closed","बंद","बंद"),
  };
  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams(query);
    if (!query.after) params.delete("after");
    fetch("/api/v1/citizen/cases?" + params, {
      headers: { authorization: "Bearer " + token }, cache: "no-store", signal: abort.signal,
    }).then(async response => {
      if (abort.signal.aborted) return;
      if (response.status === 401) return onExpired();
      if (!response.ok) throw Error();
      const page = await response.json();
      if (abort.signal.aborted) return;
      setItems(old => query.after ? [...old,...page.items] : page.items);
      setNext(page.next ?? "");
      setPhase("ready");
    }).catch(() => { if (!abort.signal.aborted) setPhase("failed"); });
    return () => abort.abort();
  }, [query,token,onExpired]);

  return <>
    <form onSubmit={e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      setPhase("loading");
      setItems([]);
      setNext("");
      setQuery({view:String(f.get("view")),q:String(f.get("q")).trim(),after:""});
    }}>
      <label>{t("Search receipt ID","रसीद खोजें","पावती शोधा")}
        <input name="q" maxLength={16} pattern="([Gg][Rr][Vv]-?)?[0-9]{1,12}" placeholder="GRV-00801" />
      </label>
      <label>{t("Status","स्थिति","स्थिती")}
        <select name="view">
          <option value="all">{t("All cases","सभी शिकायतें","सर्व तक्रारी")}</option>
          <option value="active">{t("Active","सक्रिय","सक्रिय")}</option>
          <option value="overdue">{t("Overdue","समय सीमा पार","मुदत संपली")}</option>
          <option value="resolved">{t("Resolved or closed","हल या बंद","निराकरण किंवा बंद")}</option>
        </select>
      </label>
      <button disabled={phase === "loading"}>{t("Refresh status","स्थिति अपडेट करें","स्थिती तपासा")}</button>
    </form>
    <div role="status">
      {phase === "loading" && t("Loading…","लोड हो रहा है…","लोड होत आहे…")}
      {phase === "failed" && t("Refresh to load cases.","फिर प्रयास करें।","पुन्हा प्रयत्न करा.")}
      {phase === "ready" && !items.length && (query.q || query.view !== "all"
        ? t("No matching cases.","कोई मेल नहीं।","जुळणारी तक्रार नाही.")
        : t("No saved cases.","कोई शिकायत नहीं।","तक्रारी नाहीत."))}
    </div>
    <ul>{items.map(item => {
      const text = ["NivaranOS",item.id,item.filed,status[item.status] ?? item.status,item.department,
        item.due && t("Due","समय सीमा","मुदत") + " " + new Date(item.due).toLocaleDateString("en-IN")].filter(Boolean).join("\n");
      return <li key={item.id}>
        <strong>{item.id}</strong> · {item.filed}
        <p>{text.split("\n").slice(3).join(" · ")}</p>
        {track && <button type="button" onClick={() => track(item.id)}>{t("Track","देखें","पहा")}</button>}
        <a download={item.id + ".txt"} href={"data:text/plain;charset=utf-8," + encodeURIComponent(text)}>
          {t("Download acknowledgement","पावती डाउनलोड करें","पावती डाउनलोड करा")}
        </a>
      </li>;
    })}</ul>
    {next && <button type="button" disabled={phase === "loading"} onClick={() => {
      setPhase("loading");
      setQuery({...query,after:next});
    }}>{t("Show more","और दिखाएँ","आणखी दाखवा")}</button>}
  </>;
}
