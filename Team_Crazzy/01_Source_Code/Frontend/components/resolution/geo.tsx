"use client";
import { useState, type PointerEvent } from "react";
import { MapPin } from "lucide-react";
import type { Copy } from "./model";

type Point = { latitude: number; longitude: number };
type Spot = { lat: number; lng: number; n: number };
const rad = Math.PI / 180;
function pixel(lat: number, lng: number, size: number) {
  return [
    (size * (lng + 180)) / 360,
    (size * (1 - Math.asinh(Math.tan(Math.max(-85.051, Math.min(85.051, lat)) * rad)) / Math.PI)) /
      2,
  ] as const;
}

export function GeoMap({
  point,
  spots = [],
  choose,
  t,
}: {
  point?: Point;
  spots?: Spot[];
  choose?: (p: Point) => void;
  t: Copy;
}) {
  const [zoom, setZoom] = useState(choose ? 17 : 12);
  const [tiles, setTiles] = useState(false);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<Point>();
  const [error, setError] = useState(false);
  const lat = point?.latitude ?? spots[0]?.lat ?? 19.14,
    lng = point?.longitude ?? spots[0]?.lng ?? 77.31;
  const size = 256 * 2 ** zoom;
  const [x, y] = pixel(lat, lng, size);
  function move(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const a = x + e.clientX - box.left - box.width / 2,
      b = y + e.clientY - box.top - box.height / 2;
    return {
      latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * Math.max(0, Math.min(1, b / size))))) / rad,
      longitude: (((a / size) * 360 + 360) % 360) - 180,
    };
  }
  return (
    <div className="rv-geo">
      <div className="rv-flex">
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setTiles(!tiles);
          }}
        >
          {tiles
            ? t("Hide map", "नक्शा छिपाएँ", "नकाशा लपवा")
            : t("Load street map", "नक्शा दिखाएँ", "नकाशा दाखवा")}
        </button>
        <small>
          {t(
            "Map tiles show the area to OpenStreetMap.",
            "नक्शा क्षेत्र OpenStreetMap को भेजता है।",
            "नकाशाचे क्षेत्र OpenStreetMap ला पाठवले जाते.",
          )}
        </small>
      </div>
      {(tiles || spots.length > 0) && (
        <>
          <div
            className="rv-map"
            style={{ touchAction: choose ? "none" : "auto" }}
            onPointerDown={(e) => {
              if (choose) {
                e.currentTarget.setPointerCapture(e.pointerId);
                setPreview(move(e));
              }
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) setPreview(move(e));
            }}
            onPointerCancel={() => setPreview(undefined)}
            onPointerUp={(e) => {
              if (choose && e.currentTarget.hasPointerCapture(e.pointerId)) {
                choose(move(e));
                setPreview(undefined);
              }
            }}
          >
            {tiles &&
              !failed &&
              Array.from({ length: 15 }, (_, i) => {
                const col = Math.floor(x / 256) + (i % 5) - 2,
                  row = Math.floor(y / 256) + Math.floor(i / 5) - 1;
                if (row < 0 || row >= 2 ** zoom) return null;
                return (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={i}
                    alt=""
                    draggable={false}
                    width={256}
                    height={256}
                    style={{
                      left: "calc(50% + " + (col * 256 - x) + "px)",
                      top: "calc(50% + " + (row * 256 - y) + "px)",
                    }}
                    onError={() => setFailed(true)}
                    src={
                      "https://tile.openstreetmap.org/" +
                      zoom +
                      "/" +
                      ((col + 2 ** zoom) % 2 ** zoom) +
                      "/" +
                      row +
                      ".png"
                    }
                  />
                );
              })}
            {spots.map((s) => {
              const [a, b] = pixel(s.lat, s.lng, size);
              return (
                <strong
                  key={s.lat + "-" + s.lng}
                  style={{
                    left: "calc(50% + " + (a - x) + "px)",
                    top: "calc(50% + " + (b - y) + "px)",
                  }}
                >
                  {s.n}
                </strong>
              );
            })}
            {choose && (
              <MapPin
                aria-hidden
                size={36}
                style={{
                  left:
                    "calc(50% + " +
                    (preview ? pixel(preview.latitude, preview.longitude, size)[0] - x : 0) +
                    "px)",
                  top:
                    "calc(50% + " +
                    (preview ? pixel(preview.latitude, preview.longitude, size)[1] - y : 0) +
                    "px)",
                }}
              />
            )}
          </div>
          <div className="rv-flex">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={zoom <= 3}
              onClick={() => setZoom(zoom - 1)}
            >
              −
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={zoom >= 19}
              onClick={() => setZoom(zoom + 1)}
            >
              +
            </button>
            {tiles && !failed ? (
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
              >
                © OpenStreetMap contributors
              </a>
            ) : (
              <small>
                {t("Coordinate grid · north up", "निर्देशांक · उत्तर ऊपर", "निर्देशांक · उत्तर वर")}
              </small>
            )}
          </div>
          {failed && (
            <p role="status">
              {t(
                "Street map unavailable. Use the coordinate grid or enter a pin below.",
                "नक्शा उपलब्ध नहीं। निर्देशांक भरें।",
                "नकाशा उपलब्ध नाही. निर्देशांक भरा.",
              )}
            </p>
          )}
          {choose && (
            <small>
              {t(
                "Drag the pin or tap to set the incident location.",
                "पिन खींचें या नक्शे पर टैप करें।",
                "पिन ओढा किंवा नकाशावर टॅप करा.",
              )}
            </small>
          )}
        </>
      )}
      {choose && (
        <details>
          <summary>{t("Set coordinates manually", "निर्देशांक भरें", "निर्देशांक भरा")}</summary>
          <div className="rv-coords" key={lat + "," + lng}>
            <label>
              {t("Latitude", "अक्षांश", "अक्षांश")}
              <input inputMode="decimal" defaultValue={point?.latitude} />
            </label>
            <label>
              {t("Longitude", "देशांतर", "रेखांश")}
              <input inputMode="decimal" defaultValue={point?.longitude} />
            </label>
            <button
              type="button"
              onClick={(e) => {
                const fields = e.currentTarget.parentElement!.querySelectorAll("input");
                const a = fields[0]!.value.trim(),
                  b = fields[1]!.value.trim();
                if (!a || !b || !(Math.abs(+a) <= 90 && Math.abs(+b) <= 180)) {
                  setError(true);
                  return;
                }
                setError(false);
                choose({ latitude: +a, longitude: +b });
              }}
            >
              {t("Set pin", "पिन लगाएँ", "पिन ठेवा")}
            </button>
          </div>
          {error && <p role="alert">−90…90 / −180…180</p>}
        </details>
      )}
    </div>
  );
}
