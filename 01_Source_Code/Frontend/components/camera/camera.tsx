"use client";
/** The camera inside the app: what it takes is a picture of now, with the time and place of the shot. */
import { useEffect, useRef, useState } from "react";
import { Camera, MapPin, X } from "lucide-react";
import { frameSize } from "@/lib/engines/capture";
import type { Copy } from "../resolution/model";

export interface ShotLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
}

export interface Shot {
  /** JPEG data URL. */
  image: string;
  takenAt: string;
  location?: ShotLocation;
}

interface DialogProps {
  t: Copy;
  /** Records where the shot was taken. Leave off for protected reports. */
  locate: boolean;
  /** Longest side of the saved picture, in pixels. */
  longest: number;
  /** A faint earlier photo to line the new one up with. */
  ghost?: string;
  shoot: (shot: Shot) => void;
  close: () => void;
  /** No camera, or permission refused. */
  unavailable: () => void;
}

function CameraDialog({ t, locate, longest, ghost, shoot, close, unavailable }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const fail = useRef(unavailable);
  const [ready, setReady] = useState(false);
  const [fix, setFix] = useState<ShotLocation>();
  const [noFix, setNoFix] = useState(false);
  const [aligning, align] = useState(true);
  useEffect(() => { fail.current = unavailable; });

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let stopped = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    Promise.resolve()
      .then(() => navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      }))
      .then((opened) => {
        stream = opened;
        if (stopped) return stop();
        if (video.current) video.current.srcObject = opened;
      })
      .catch(() => { if (!stopped) fail.current(); });
    return () => {
      stopped = true;
      stop();
    };
  }, []);

  useEffect(() => {
    if (!locate || !navigator.geolocation) return;
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => setFix({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
      () => setNoFix(true),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [locate]);

  function take() {
    const source = video.current;
    if (!source?.videoWidth) return;
    const { width, height } = frameSize(source.videoWidth, source.videoHeight, longest);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.drawImage(source, 0, 0, width, height);
    shoot({ image: canvas.toDataURL("image/jpeg", 0.85), takenAt: new Date().toISOString(), ...(fix ? { location: fix } : {}) });
  }

  return (
    <dialog ref={dialog} className="cam" aria-label={t("Camera", "कैमरा", "कॅमेरा")}
      onCancel={(event) => { event.preventDefault(); close(); }}>
      <div className="cam-bar">
        <p role="status">
          {locate && <MapPin size={16} aria-hidden="true" />}
          {!locate ? "" : fix
            ? t(`Location ±${Math.round(fix.accuracy)} m`, `स्थान ±${Math.round(fix.accuracy)} मी`, `ठिकाण ±${Math.round(fix.accuracy)} मी`)
            : noFix
              ? t("Location is off", "स्थान बंद है", "ठिकाण बंद आहे")
              : t("Finding your location…", "स्थान खोज रहे हैं…", "ठिकाण शोधत आहोत…")}
        </p>
        <button type="button" onClick={close}><X size={18} aria-hidden="true" />{t("Close", "बंद", "बंद")}</button>
      </div>
      <div className="cam-view">
        <video ref={video} autoPlay muted playsInline onLoadedMetadata={() => setReady(true)} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {ghost && aligning && <img src={ghost} alt="" />}
      </div>
      <div className="cam-bar">
        <span>{ghost && <label><input type="checkbox" checked={aligning} onChange={(e) => align(e.target.checked)} />
          {t("Show before photo", "पहले का फोटो दिखाएँ", "आधीचा फोटो दाखवा")}</label>}</span>
        <button type="button" className="cam-shutter" disabled={!ready} onClick={take}
          aria-label={t("Capture", "फोटो खींचें", "फोटो टिपा")}><Camera size={28} aria-hidden="true" /></button>
        <span />
      </div>
    </dialog>
  );
}

interface CameraPickProps {
  t: Copy;
  label: string;
  locate?: boolean;
  longest?: number;
  ghost?: string;
  /** Opens the camera as soon as this appears. */
  autoOpen?: boolean;
  disabled?: boolean;
  shoot: (shot: Shot) => void;
  /** Used only when the camera cannot be opened. Leave out where only a live shot counts. */
  choose?: (file: File) => void;
}

/** A button that opens the camera. Without a camera, a file picker takes its place if `choose` is given. */
export function CameraPick({ t, label, locate = false, longest = 1600, ghost, autoOpen = false, disabled, shoot, choose }: CameraPickProps) {
  const [open, setOpen] = useState(autoOpen);
  const [blocked, block] = useState(false);
  if (blocked && !choose) {
    return (
      <div className="cam-fallback">
        <p role="alert">{t("This photo must be taken now. Allow the camera for this site, then try again.",
          "यह फोटो अभी खींचना ज़रूरी है। कैमरे की अनुमति दें, फिर कोशिश करें।",
          "हा फोटो आत्ताच काढणे आवश्यक आहे. कॅमेऱ्याला परवानगी द्या, मग पुन्हा प्रयत्न करा.")}</p>
        <button type="button" className="cam-open" onClick={() => { block(false); setOpen(true); }}>
          <Camera size={17} aria-hidden="true" />{t("Try again", "फिर कोशिश करें", "पुन्हा प्रयत्न करा")}
        </button>
      </div>
    );
  }
  if (blocked && choose) {
    return (
      <div className="cam-fallback">
        <p role="status">{t("The camera could not be opened. Use the phone’s picker instead.",
          "कैमरा नहीं खुला। फ़ोन से फोटो चुनें।", "कॅमेरा उघडला नाही. फोनमधून फोटो निवडा.")}</p>
        <label className="rv-pick">
          <Camera size={17} aria-hidden="true" />{t("Choose a photo", "फोटो चुनें", "फोटो निवडा")}
          <input type="file" name="camera" disabled={disabled} accept="image/jpeg,image/png,image/webp" capture="environment"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) choose(file);
              e.target.value = "";
            }} />
        </label>
      </div>
    );
  }
  return (
    <>
      <button type="button" className="cam-open" disabled={disabled} onClick={() => setOpen(true)}>
        <Camera size={17} aria-hidden="true" />{label}
      </button>
      {open && <CameraDialog t={t} locate={locate} longest={longest} ghost={ghost}
        shoot={(shot) => { setOpen(false); shoot(shot); }}
        close={() => setOpen(false)}
        unavailable={() => { setOpen(false); block(true); }} />}
    </>
  );
}
