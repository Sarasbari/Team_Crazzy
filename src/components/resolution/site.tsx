"use client";
import { CameraPick, type Shot } from "../camera/camera";
import {Preview} from "../citizen/evidence";
import { useEffect, useRef, useState } from "react";
import { MapPin, LocateFixed, ImagePlus } from "lucide-react";
import { GeoMap } from "./geo";
import { api, type Copy } from "./model";

type Position = {
  latitude: number;
  longitude: number;
  source: "photo" | "device" | "manual";
  accuracy?: number;
};
export type Proof = Partial<Position> & {
  disputeFiles?:string[]; attachments?:string[]; clips?:string[];
  capturedAt?: string;
  checksum?: string;
  created?: string;
  landmark?: string;
  photo?: string;
  consent?: boolean;
};
type Draft = { local?: Proof; proof?: Proof; pending: boolean };
function SitePin({ point, t }: { point: Proof; t: Copy }) {
  const { latitude, longitude, source, accuracy } = point;
  if (latitude == null || longitude == null) return null;
  const coordinates = latitude + "," + longitude;
  return (
    <div className="rv-pin">
      <strong>
        {source === "photo"
          ? t("Photo GPS", "फ़ोटो GPS", "फोटो GPS")
          : source === "device"
            ? t("Device GPS", "डिवाइस GPS", "डिव्हाइस GPS")
            : t("Manual pin", "चुना स्थान", "निवडलेले स्थान")}
      </strong>
      <span>
        {accuracy == null
          ? t("Accuracy unavailable", "सटीकता उपलब्ध नहीं", "अचूकता उपलब्ध नाही")
          : "± " + accuracy + " m"}
      </span>
      <code>
        {latitude}, {longitude}
      </code>
      <a
        target="_blank"
        rel="noreferrer noopener"
        href={"https://www.google.com/maps/search/?api=1&query=" + coordinates}
      >
        {t("Open in Google Maps", "मानचित्र खोलें", "नकाशा उघडा")} ↗
      </a>
      <a
        target="_blank"
        rel="noreferrer noopener"
        href={"https://www.google.com/maps/dir/?api=1&destination=" + coordinates}
      >
        {t("Directions", "रास्ता", "मार्ग")} ↗
      </a>
    </div>
  );
}

export function SiteInput({
  onChange,
  t,
  initial,
  protect = false,
}: {
  /** A protected report never takes its location from the camera. */
  protect?: boolean;
  initial?: Proof;
  onChange: (v: Draft) => void;
  t: Copy;
}) {
  const [photo, setPhoto] = useState(initial?.photo ?? "");
  const [capturedAt, setCapturedAt] = useState(initial?.capturedAt);
  const [pin, setPin] = useState<Position | undefined>(
    initial?.source
      ? {
          source: initial.source,
          latitude: initial.latitude!,
          longitude: initial.longitude!,
          accuracy: initial.accuracy,
        }
      : undefined,
  );
  const [landmark, setLandmark] = useState(initial?.landmark ?? "");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const sequence = useRef(0);
  const active = !!(photo || pin || landmark.trim());
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  useEffect(() => {
    onChange({
      local: { photo: photo || undefined, landmark, capturedAt, ...pin },
      pending: busy || (active && !consent),
      proof:
        active && consent
          ? {
              photo: photo || undefined,
              landmark: landmark.trim() || undefined,
              ...pin,
              capturedAt,
              consent: true,
            }
          : undefined,
    });
  }, [active, busy, capturedAt, consent, landmark, onChange, photo, pin]);
  function setLocation(p?: Position) {
    setConsent(false);
    setPin(p);
    if (!photo) setCapturedAt(p ? new Date().toISOString() : undefined);
  }
  async function pick(file: File) {
    const token = ++sequence.current;
    setPhoto("");
    const keepDevice = pin && pin.source !== "photo";
    setLocation(keepDevice ? pin : undefined);
    setBusy(true);
    setMessage("");
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12000000)
        throw Error();
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const image = canvas.toDataURL("image/jpeg", 0.8);
      if (image.length > 2200000) throw Error();
      const coords = await import("exifr").then((mod) => mod.gps(file)).catch(() => undefined);
      if (sequence.current !== token) return;
      setPhoto(image);
      setCapturedAt(new Date().toISOString());
      if (keepDevice) {
        setMessage(
          t(
            "Your chosen pin was kept. To use photo GPS instead, remove the pin and reselect the photo.",
            "आपका स्थान रखा है। फ़ोटो का स्थान लेने के लिए पिन हटाकर फ़ोटो फिर चुनें।",
            "तुमचे स्थान ठेवले आहे. फोटोचे स्थान वापरण्यासाठी पिन काढून फोटो पुन्हा निवडा.",
          ),
        );
        return;
      }
      if (
        coords &&
        Number.isFinite(coords.latitude) &&
        Number.isFinite(coords.longitude) &&
        Math.abs(coords.latitude) <= 90 &&
        Math.abs(coords.longitude) <= 180
      ) {
        setLocation({ latitude: coords.latitude, longitude: coords.longitude, source: "photo" });
      } else
        setMessage(
          t(
            "No GPS in this photo. Use your location at the site or enter a landmark.",
            "फ़ोटो में स्थान नहीं मिला। स्थल का पता लिखें।",
            "फोटोत स्थान नाही. स्थळाची खूण लिहा.",
          ),
        );
    } catch {
      if (token === sequence.current)
        setMessage(
          t(
            "Choose a readable JPEG, PNG or WebP up to 12 MB.",
            "12 MB तक की तस्वीर चुनें।",
            "12 MB पर्यंतचा फोटो निवडा.",
          ),
        );
    } finally {
      if (token === sequence.current) setBusy(false);
    }
  }
  /** A camera photo brings the time and place of the shot; a pin the citizen chose stays. */
  function shot(taken: Shot) {
    sequence.current++;
    setBusy(false);
    setMessage("");
    setConsent(false);
    setPhoto(taken.image);
    setCapturedAt(taken.takenAt);
    if (pin?.source === "manual") return;
    if (taken.location) setPin({ source: "device", ...taken.location });
    else if (pin?.source === "photo") setPin(undefined);
  }
  function locate() {
    if (!navigator.geolocation) {
      setMessage("Location unavailable. Enter a landmark.");
      return;
    }
    const token = ++sequence.current;
    setBusy(true);
    setConsent(false);
    setMessage("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (sequence.current !== token) return;
        setLocation({
          source: "device",
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
        });
        setBusy(false);
      },
      () => {
        if (sequence.current === token) {
          setBusy(false);
          setMessage(
            t(
              "Location unavailable. Enter a landmark instead.",
              "स्थान उपलब्ध नहीं है। पता लिखें।",
              "स्थान उपलब्ध नाही. खूण लिहा.",
            ),
          );
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  }
  return (
    <fieldset className="rv-site" disabled={busy}>
      <legend>
        <MapPin size={17} />
        {t("Add a location or site photo", "घटना स्थल · वैकल्पिक", "घटनास्थळ · ऐच्छिक")}
      </legend>
      <p>
        {t(
          "Check the location before sharing. Keep faces, number plates and documents out of photos.",
          "चेहरे और निजी जानकारी न दिखाएँ। स्थान जाँचें।",
          "चेहरे व खाजगी माहिती टाळा. स्थान तपासा.",
        )}
      </p>
      <div className="rv-flex">
        <CameraPick t={t} locate={!protect} longest={1280} disabled={busy}
          label={t("Take photo", "फ़ोटो लें", "फोटो काढा")} shoot={shot} choose={(f) => void pick(f)} />
        <label className="rv-pick">
          <ImagePlus size={17} />
          {t("Choose from gallery", "गैलरी से चुनें", "गॅलरीतून निवडा")}
          <input
            type="file"
            name="site-photo"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void pick(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {photo && (
        <div className="rv-flex">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="Selected incident" />
          <button
            type="button"
            onClick={() => {
              setPhoto("");
              if (pin?.source === "photo") setLocation();
              setConsent(false);
              setMessage("");
            }}
          >
            × {t("Remove photo", "फ़ोटो हटाएँ", "फोटो काढा")}
          </button>
        </div>
      )}
      {busy && <p role="status">…</p>}
      {message && <p role="status">{message}</p>}
      <button type="button" onClick={locate}>
        <LocateFixed size={16} />{" "}
        {t("Use my current location", "यहाँ का स्थान लें", "येथील स्थान घ्या")}
      </button>
      <GeoMap
        point={pin}
        choose={(p) => {
          setMessage("");
          setLocation({ ...p, source: "manual" });
        }}
        t={t}
      />
      {pin && (
        <div className="rv-flex">
          <SitePin point={pin} t={t} />
          <button type="button" onClick={() => setLocation()}>
            {t("Remove pin", "स्थान हटाएँ", "स्थान काढा")}
          </button>
        </div>
      )}
      <label>
        {t(
          "Address or nearby landmark",
          "पता, निशानी या दिशा",
          "पत्ता, खूण किंवा दिशा",
        )}
        <input
          name="landmark"
          value={landmark}
          placeholder="e.g. East gate, near the bus stop"
          maxLength={160}
          onChange={(e) => {
            setLandmark(e.target.value);
            setConsent(false);
          }}
        />
      </label>
      {active && (
        <label className="rv-consent">
          <input
            type="checkbox"
            name="site-consent"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          {t(
            "I checked the site details and agree to share them with the officer and assigned team.",
            "विवरण जाँच लिए हैं। अधिकारी और टीम से साझा करें।",
            "तपशील तपासले. अधिकारी आणि पथकासोबत शेअर करा.",
          )}
        </label>
      )}
    </fieldset>
  );
}

export function SiteView({ report, t }: { report: string; t: Copy }) {
  const [site, setSite] = useState<Proof>();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const hide = () => {
      controller.abort();
      setOpen(false);
      setSite(undefined);
    };
    const timer = setTimeout(hide, 60000);
    document.addEventListener("visibilitychange", hide);
    api<Proof>({ op: "site_view", report }, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSite(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [open, report]);
  return (
    <section className="rv-site">
      <button
        type="button"
        onClick={() => {
          setSite(undefined);
          setFailed(false);
          setOpen(!open);
        }}
      >
        <MapPin size={16} />{" "}
        {open
          ? t("Hide site", "स्थान छिपाएँ", "स्थान लपवा")
          : t("View citizen evidence", "नागरिक प्रमाण देखें", "नागरिकाचा पुरावा पहा")}
      </button>
      {open &&
        (failed ? (
          <p role="alert">{t("Evidence unavailable","प्रमाण उपलब्ध नहीं है","पुरावा उपलब्ध नाही")}</p>
        ) : !site ? (
          <p>…</p>
        ) : (
          <>
            <p>
              {t(
                "Citizen supplied · verify on arrival",
                "स्थल पर पुष्टि करें",
                "स्थळी पडताळणी करा",
              )}
            </p>
            {site.attachments?.map((src,i)=><Preview key={i} src={src}/>)}
            {site.disputeFiles?.map((src,i)=><div key={i}>{t("Dispute evidence","विवाद प्रमाण","वादाचा पुरावा")}<Preview src={src}/></div>)}
            {site.clips?.map((src,i)=><div key={i}>{t("Work video","कार्य वीडियो","कामाचा व्हिडिओ")}<Preview src={src}/></div>)}
            {site.photo && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={"data:image/jpeg;base64," + site.photo} alt="Citizen site photo" />
              </>
            )}
            {site.landmark && (
              <p>
                <strong>{t("Address or landmark", "पता या निशानी", "पत्ता किंवा खूण")}</strong>
                <br />
                {site.landmark}
              </p>
            )}
            {(site.capturedAt || site.created) && (
              <small>
                {t("Recorded", "दर्ज", "नोंद")} ·{" "}
                {new Date(site.capturedAt || site.created!).toLocaleString()}
              </small>
            )}
            {site.checksum && <small>SHA-256 · {site.checksum.slice(0, 16)}…</small>}
            <SitePin point={site} t={t} />
            {site.latitude == null && (
              <p>{t("No pin shared", "स्थान साझा नहीं किया", "स्थान दिलेले नाही")}</p>
            )}
          </>
        ))}
    </section>
  );
}
