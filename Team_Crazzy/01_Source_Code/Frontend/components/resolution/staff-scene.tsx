"use client";
import { useState } from "react";
import { RotateCcw, Ambulance, Stamp, Sprout, Trees, HeartHandshake, Accessibility, BellRing, Bus, Tractor, PawPrint, Scale, ShieldCheck, Umbrella, Origami, LifeBuoy, Send, type LucideIcon } from "lucide-react";
import { word, type Desk, type Copy } from "./model";

const scenes:Record<string,[LucideIcon,string,string,string]>={
 D004:[Ambulance,"rush","#ae3827","M0 92H210V34H259V92H320V122H0Z"],
 D006:[Stamp,"stamp","#97441c","M25 120L54 56L130 75L215 37L300 60L270 120Z"],
 D007:[Sprout,"grow","#28654a","M0 120Q130 8 320 120M0 120Q250 40 320 120"],
 D008:[Trees,"sway","#205749","M0 120Q40 46 100 90T250 82L320 110V120Z"],
 D009:[HeartHandshake,"beat","#b23f45","M0 120L66 56L133 120L230 39L320 120Z"],
 D010:[Accessibility,"climb","#245e68","M0 120L254 52H320V120Z"],
 D011:[BellRing,"ring","#994820","M16 120V80L80 45L143 80H290V120Z"],
 D012:[Bus,"ride","#196267","M0 100Q175 74 320 112V120H0Z"],
 D013:[Tractor,"plough","#775118","M0 120L100 84L200 120L260 80L320 120Z"],
 D014:[PawPrint,"step","#a04b2c","M10 120Q240 24 320 120Z"],
 D015:[Scale,"balance","#825126","M0 120V90H70V64H120V94H270V47H320V120Z"],
 D016:[ShieldCheck,"guard","#24485c","M0 120V50H41V75H215V58H280V20H320V120Z"],
 D017:[Umbrella,"open","#a13a47","M0 115Q90 60 159 115Q230 50 320 115V120H0Z"],
 D018:[Origami,"fly","#236155","M0 120L72 43L146 120L181 88L216 120Z"],
 D019:[LifeBuoy,"float","#aa3b19","M0 104Q40 74 80 104T160 104T240 104T320 104V120H0Z"],
 D020:[Send,"send","#c33f18","M0 120L38 68L98 120L150 63L214 120L265 45L320 120Z"]
};
function PaperScene({id}:{id:string}){
 const [Icon,motion,ink,land]=scenes[id]!;
 return <svg className="sd-hall" data-department={id} viewBox="0 0 320 130">
   <path d={land} fill="#c7ae75" transform="translate(0 6)"/>
   <path d={land} fill="#f6dfab" stroke="#e3c187"/>
   <path d="M10 108Q140 133 310 87" fill="none" stroke={ink} strokeDasharray="4 6"/>
   <g transform="translate(108 8)"><g className={"sd-motion sd-"+motion}>
     <circle cx="48" cy="51" r="47" fill="#bca476"/>
     <circle cx="48" cy="47" r="47" fill="#fffaea"/>
     <Icon x={10} y={9} width={76} height={76} color={ink} strokeWidth={1.55}/>
   </g></g>
 </svg>
}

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

export function StaffScene({ desk, t, change }: { desk: Pick<Desk,"role"|"department">; t: Copy; change: string }) {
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
          lead && scenes[desk.department] ? <PaperScene id={desk.department}/> : <Hall />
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
