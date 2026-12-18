"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, MapPin, LocateFixed, ImagePlus } from "lucide-react";
import { api, type Copy } from "./model";

type Position = {
  latitude: number;
  longitude: number;
  source: "photo" | "device" | "manual";
  accuracy?: number;
};
export type Proof = Partial<Position> & { landmark?: string; photo?: string; consent?: boolean };
type Draft = { proof?: Proof; pending: boolean };
export function SiteInput({ onChange, t }: { onChange: (v: Draft) => void; t: Copy }) {
  const [photo, setPhoto] = useState("");
  const [pin, setPin] = useState<Position>();
  const [landmark, setLandmark] = useState("");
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
      pending: busy || (active && !consent),
      proof:
        active && consent
          ? {
              photo: photo || undefined,
              landmark: landmark.trim() || undefined,
              ...pin,
              consent: true,
            }
          : undefined,
    });
  }, [active, busy, consent, landmark, onChange, photo, pin]);
  function setLocation(p?: Position) {
    setConsent(false);
    setPin(p);
  }
  async function pick(file: File) {
    const token = ++sequence.current;
    setPhoto("");
    setLocation();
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
          accuracy: Math.round(coords.accuracy),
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
        {t("Incident site · optional", "घटना स्थल · वैकल्पिक", "घटनास्थळ · ऐच्छिक")}
      </legend>
      <p>
        {t(
          "Photograph the issue. Avoid faces, plates and personal documents. Check the suggested location before sharing.",
          "चेहरे और निजी जानकारी न दिखाएँ। स्थान जाँचें।",
          "चेहरे व खाजगी माहिती टाळा. स्थान तपासा.",
        )}
      </p>
      <div className="rv-flex">
        {[true, false].map((camera) => (
          <label className="rv-pick" key={String(camera)}>
            {camera ? <Camera size={17} /> : <ImagePlus size={17} />}
            {camera
              ? t("Take photo", "फ़ोटो लें", "फोटो काढा")
              : t("Choose photo", "फ़ोटो चुनें", "फोटो निवडा")}
            <input
              type="file"
              name={camera ? "camera" : "site-photo"}
              accept="image/jpeg,image/png,image/webp"
              capture={camera ? "environment" : undefined}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void pick(f);
                e.target.value = "";
              }}
            />
          </label>
        ))}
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
        {t("Use my location at the site", "यहाँ का स्थान लें", "येथील स्थान घ्या")}
      </button>
      {pin && (
        <div className="rv-flex">
          <strong>
            {pin.source === "photo" ? "Photo GPS" : "Device GPS"} · {pin.latitude.toFixed(6)},{" "}
            {pin.longitude.toFixed(6)} {pin.accuracy !== undefined && "± " + pin.accuracy + " m"}
          </strong>
          <button type="button" onClick={() => setLocation()}>
            {t("Remove pin", "स्थान हटाएँ", "स्थान काढा")}
          </button>
        </div>
      )}
      <label>
        {t("Landmark or directions", "निशानी या दिशा", "खूण किंवा दिशा")}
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
          <p role="alert">Evidence unavailable</p>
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
            {site.photo && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={"data:image/jpeg;base64," + site.photo} alt="Citizen site photo" />
              </>
            )}
            {site.landmark && <strong>{site.landmark}</strong>}
            {site.latitude != null && site.longitude != null && (
              <p>
                {site.source === "photo" ? "Photo GPS" : "Device GPS"} · {site.latitude.toFixed(6)},{" "}
                {site.longitude.toFixed(6)} {site.accuracy != null && "± " + site.accuracy + " m"}
                <br />
                <a
                  target="_blank"
                  rel="noreferrer noopener"
                  href={
                    "https://www.google.com/maps/search/?api=1&query=" +
                    site.latitude +
                    "," +
                    site.longitude
                  }
                >
                  {t("Open in Google Maps", "मानचित्र खोलें", "नकाशा उघडा")} ↗
                </a>
              </p>
            )}
          </>
        ))}
    </section>
  );
}
