import type { NextRequest } from "next/server";

import { digest } from "@/lib/auth/receipt";
import { asLiveRole, DESK_HEADER, liveRole } from "@/lib/live-portals";
import { training } from "@/lib/services/resolution";

// Browsers share cookies across localhost ports. Keep one cookie per desk and
// bind its server-side session to the desk that accepted the credentials.
// Not "nivaran_staff": browsers may still hold sessions under that name which
// the old automatic sign-in made without asking anyone for a password.
export function portalSession(request:NextRequest){
  const host=request.headers.get("host");
  const local=training();
  const portRole=liveRole(host,local);
  // Without a port of its own, the desk is the page that sent the request.
  const role=portRole??(local?undefined:asLiveRole(request.headers.get(DESK_HEADER)));
  const cookie=role?"nivaran_desk_"+role:"nivaran_desk";
  const raw=request.cookies.get(cookie)?.value;
  const scope=(token:string)=>role?digest(role+":"+token):token;
  const session=raw&&/^[a-f0-9]{64}$/.test(raw)?scope(raw):undefined;
  const isLocalhost=/^localhost(?::\d+)?$/i.test(host??"");
  // Local desk ports share one cookie domain. Desk pages share an origin already.
  const sharedDomain=Boolean(portRole)&&isLocalhost;
  return {role,cookie,session,scope,sharedDomain};
}
