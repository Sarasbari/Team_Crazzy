"use client";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { word, type Desk, type Copy } from "./model";

function Hall() {
  return (
    <svg className="sd-hall" viewBox="0 0 300 185">
      <path d="M150 66V4" stroke="#384640" strokeWidth="3" />
      <path className="sd-flag" d="M151 5l45 6-45 12z" fill="#ed5129" />
      <path d="M30 98h240v75H30z" fill="#e4a754" />
      <path d="M20 97l12-24h236l12 24" fill="#15665d" />
      <path d="M100 77a50 50 0 0 1 100 0" fill="#18554e" />
      <path d="M150 27q-36 10-33 50h66q3-40-33-50" fill="#398479" />
      {[43, 67, 217, 241].map((x) => (
        <path key={x} d={"M" + x + " 149v-32a8 8 0 0 1 16 0v32z"} fill="#183939" />
      ))}
      <path d="M90 81h120v92H90z" fill="#ffedc7" />
      <path d="M71 88l79-42 79 42v6H71z" fill="#dc512b" />
      <path d="M87 87l63-33 63 33z" fill="#fae8bd" />
      <circle cx="150" cy="74" r="12" fill="white" stroke="#263931" strokeWidth="3" />
      <path d="M150 66v8l7 3" stroke="#263931" strokeWidth="2.5" fill="none" />
      <path d="M105 99h90v70h-90z" fill="#194d46" />
      {[99, 126, 163, 190].map((x) => (
        <path key={x} d={"M" + x + " 97h11v72h-11z"} fill="#ffdda3" />
      ))}
      <path d="M79 166h142v7h10v8H69v-8h10z" fill="#bd5734" />
    </svg>
  );
}

export function StaffScene({ desk, t, change }: { desk: Desk; t: Copy; change: string }) {
  const [replay, setReplay] = useState(0);
  const role = desk.role;
  const office = role === "officer",
    field = role === "worker",
    lead = role === "department";
  const asset = office
    ? "chapter-2"
    : field
      ? desk.department === "D002"
        ? "chapter-3"
        : "track"
      : lead && ["D001", "D002", "D003", "D005"].includes(desk.department)
        ? desk.department
        : null;
  return (
    <div className="sd-scene" data-scene={role}>
      <div className="sd-art" key={change + ":" + replay} aria-hidden="true">
        <div className="sd-sun" />
        <div className="sd-cloud" />
        <div className="sd-city" />
        {asset ? (
          <div className="sd-cut" style={{ backgroundImage: "url(/paper/" + asset + ".webp)" }} />
        ) : (
          <Hall />
        )}
        {office && (
          <>
            <svg className="sd-route" viewBox="0 0 280 95">
              <path
                d="M2 83C94 116 161 23 111 30S101 121 255 10"
                fill="none"
                stroke="#c14c2a"
                strokeWidth="2"
                strokeDasharray="6 6"
              />
            </svg>
            <div className="sd-plane" />
          </>
        )}
        {field && (
          <svg className="sd-pin" viewBox="0 0 64 80">
            <path d="M32 78Q2 47 2 32a30 30 0 1 1 60 0q0 15-30 46" fill="#e45021" />
            <circle cx="32" cy="32" r="17" fill="#fff1ce" />
            <path d="M22 32l7 7 13-15" stroke="#15534c" strokeWidth="5" fill="none" />
          </svg>
        )}
        {lead && <div className="sd-orders" />}
        {role === "admin" && (
          <div className="sd-ledger">
            <i />
            <i />
            <i />
            <i />
          </div>
        )}
      </div>
      <button
        className="sd-replay"
        type="button"
        onClick={() => setReplay((n) => n + 1)}
        aria-label={t("Replay scene", "फिर चलाएँ", "पुन्हा पहा") + " · " + word(t, role)}
      >
        <RotateCcw size={16} />
      </button>
    </div>
  );
}
