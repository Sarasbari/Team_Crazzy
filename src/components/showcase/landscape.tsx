import {useId} from "react";

export function Landscape(){
  const id=useId().replaceAll(":","");
  return <svg aria-hidden="true" viewBox="0 0 800 430" preserveAspectRatio="xMidYMax slice" className="nv-landscape">
    <defs>
      <linearGradient id={id+"sky"} x2="0" y2="1"><stop stopColor="#c6e5de"/><stop offset=".67" stopColor="#fff0c7"/></linearGradient>
      <linearGradient id={id+"water"} x2="0" y2="1"><stop stopColor="#80c9bf"/><stop offset="1" stopColor="#328e85"/></linearGradient>
      <g id={id+"tree"}><path d="M-20 0Q-40-24-18-47Q-2-77 16-50Q43-17 20 0Z" fill="#266a59"/><path d="M0-39V9M-12-20L0-9 14-25" fill="none" stroke="#123f38" strokeWidth="4"/></g>
      <g id={id+"home"}>
        <path d="M0 0V-38L32-65 63-38V0" fill="#fff2d5"/><path d="M63-38H128V0H63Z" fill="#edbe8a"/>
        <path d="M32-65H101L137-34H64Z" fill="#cb6139"/><path d="M-6-33L32-65 66-34" stroke="#963f2c" strokeWidth="6" fill="none"/>
        <path d="M24 0V-26H41V0M77-28H91V-12H77ZM104-28H118V-12H104Z" fill="#16463f"/>
        <path d="M51-57H101M57-51H108M64-45H116" stroke="#e8874d" strokeWidth="2"/>
      </g>
    </defs>
    <path fill={"url(#"+id+"sky)"} d="M0 0H800V430H0Z"/>
    <circle cx="555" cy="145" r="92" fill="#ffda82"/><circle cx="555" cy="145" r="74" fill="#ffb74f"/>
    <g fill="#fff9e7"><path d="M60 102q9-17 46-13q25-41 77-7q38-7 63 20Z"/><path d="M615 89q20-12 41-8q23-26 62 0q23-2 36 8Z"/></g>
    <path d="M0 165Q137 71 315 182Q418 96 578 203L800 106V339H0" fill="#90bcb0"/>
    <path d="M0 199Q157 152 270 227Q400 230 506 190Q649 136 800 230V310H0" fill="#5e9984"/>
    <path d="M0 259Q240 167 473 250T800 211V430H0" fill="#abbf70"/>
    <path d="M0 275Q200 250 400 279T800 253V317H0" fill="#f1cb69"/>
    <g stroke="#214f49" fill="none" strokeWidth="3" strokeLinecap="round">
      <path d="M346 91q10-3 18 7q3-10 14-12M396 69q11 0 14 7q7-8 14-8M402 108q8-3 13 5q4-7 12-7"/>
    </g>
    <path d="M491 259V154H560V259ZM490 184H561" stroke="#346457" strokeWidth="7" fill="none"/>
    <path d="M491 196L560 250M560 196L491 250" stroke="#346457" strokeWidth="4"/>
    <path d="M476 141L491 171H559L576 141" fill="#e7ae6d"/>
    <path d="M475 130Q526 107 576 130V144H475Z" fill="#fff3cb"/>
    <path d="M475 130H576" stroke="#c05c32" strokeWidth="7"/>
    {[20,94,220,253,415,435,594,632,733,760].map((x,i)=><use key={x} href={"#"+id+"tree"} transform={"translate("+x+" "+(252+i%3*9)+") scale("+(1+i%3*.36)+")"}/>)}
    <use href={"#"+id+"home"} transform="translate(115 260) scale(.75)"/>
    <use href={"#"+id+"home"} transform="translate(297 264) scale(1.38)"/>
    <use href={"#"+id+"home"} transform="translate(494 273) scale(.86)"/>
    <use href={"#"+id+"home"} transform="translate(648 259) scale(.63)"/>
    <path d="M0 300Q206 252 412 290T800 265V430H0" fill="#639660"/>
    <path d="M0 328Q220 267 536 327T800 310V430H0" fill="#38795f"/>
    <path d="M0 341Q205 277 398 337T800 339V430H0" fill="#d9b34f"/>
    <path d="M274 294Q489 271 602 301C712 330 383 349 748 430H277C288 373 713 320 274 294Z" fill={"url(#"+id+"water)"}/>
    <g stroke="#fff1cb" strokeWidth="3"><path d="M476 305h71m-60 7h25m-63 61h64m-121 32h106m10-8h38"/></g>
    <path d="M0 351L310 430H0M800 345L615 430H800" fill="#14594c"/>
    <use href={"#"+id+"tree"} transform="translate(68 385) scale(2.1)"/>
    <use href={"#"+id+"tree"} transform="translate(744 383) scale(1.7)"/>
    <use href={"#"+id+"tree"} transform="translate(158 373) scale(1.2)"/>
    <path d="M0 377Q220 338 335 430H0M800 386Q712 367 625 430H800" fill="#0d483f"/>
  </svg>;
}
