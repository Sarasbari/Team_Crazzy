/** Facts read from a repair photo. The database does the comparing. */
import exifr from "exifr";
import sharp, { type Sharp } from "sharp";
import { takenTime } from "@/lib/engines/capture";

export interface Fingerprints {
  /** 64 bits as text, or null when the picture is too plain to compare. */
  fingerprint: string | null;
  windows: string[];
}

export interface PhotoOrigin {
  latitude?: number;
  longitude?: number;
  taken?: string;
}

const SCALES = [0.9, 0.8, 0.7];
const POSITIONS = [0, 0.5, 1];
const PLAIN_STDEV = 6;

async function differenceHash(source: Sharp): Promise<{ bits: string; spread: number }> {
  const pixels = await source.greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let bits = "";
  for (let row = 0; row < 8; row++)
    for (let col = 0; col < 8; col++) bits += pixels[row * 9 + col]! > pixels[row * 9 + col + 1]! ? "1" : "0";
  const mean = pixels.reduce((sum, value) => sum + value, 0) / pixels.length;
  const spread = Math.sqrt(pixels.reduce((sum, value) => sum + (value - mean) ** 2, 0) / pixels.length);
  return { bits, spread };
}

export async function fingerprintPhoto(image: Buffer): Promise<Fingerprints> {
  const { width, height } = await sharp(image).metadata();
  const full = await differenceHash(sharp(image));
  if (!width || !height || full.spread < PLAIN_STDEV) return { fingerprint: null, windows: [] };
  const windows: string[] = [];
  for (const scale of SCALES) {
    const w = Math.floor(width * scale);
    const h = Math.floor(height * scale);
    for (const x of POSITIONS)
      for (const y of POSITIONS) {
        const region = { left: Math.round((width - w) * x), top: Math.round((height - h) * y), width: w, height: h };
        const part = await differenceHash(sharp(image).extract(region));
        if (part.spread >= PLAIN_STDEV) windows.push(part.bits);
      }
  }
  return { fingerprint: full.bits, windows };
}

export function hashDistance(a: string, b: string): number {
  let distance = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) distance++;
  return distance;
}

/** Camera clocks carry no zone unless they say so. The district is on India time. */
export function exifTime(value: unknown, offset: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parts = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(value);
  if (!parts) return undefined;
  const zone = typeof offset === "string" && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : "+05:30";
  const time = new Date(`${parts[1]}-${parts[2]}-${parts[3]}T${parts[4]}:${parts[5]}:${parts[6]}${zone}`);
  return Number.isNaN(time.getTime()) ? undefined : time.toISOString();
}

/** Read from the original upload: resizing for storage removes this information. */
export async function readPhotoOrigin(original: Buffer): Promise<PhotoOrigin> {
  const [position, tags] = await Promise.all([
    exifr.gps(original).catch(() => undefined),
    exifr
      .parse(original, { pick: ["DateTimeOriginal", "OffsetTimeOriginal"], reviveValues: false })
      .catch(() => undefined),
  ]);
  const origin: PhotoOrigin = {};
  if (
    position &&
    Number.isFinite(position.latitude) &&
    Number.isFinite(position.longitude) &&
    Math.abs(position.latitude) <= 90 &&
    Math.abs(position.longitude) <= 180
  ) {
    origin.latitude = position.latitude;
    origin.longitude = position.longitude;
  }
  const taken = exifTime(tags?.DateTimeOriginal, tags?.OffsetTimeOriginal);
  if (taken) origin.taken = taken;
  return origin;
}

export interface DeviceLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
}

/** What the app saw at the shutter, for a photo taken with the in-app camera. */
export interface Shutter {
  at?: string;
  live?: boolean;
}

/** The photo's own location and time win; the phone's are the fallback. */
export async function photoFacts(original: Buffer, stored: Buffer, device?: DeviceLocation, shutter?: Shutter) {
  const [origin, prints] = await Promise.all([readPhotoOrigin(original), fingerprintPhoto(stored)]);
  const fromPhoto = origin.latitude !== undefined;
  return {
    ...prints,
    taken: takenTime(origin.taken, shutter?.live, shutter?.at, Date.now()),
    ...(fromPhoto
      ? { latitude: origin.latitude, longitude: origin.longitude, locationSource: "photo" }
      : device
        ? { ...device, locationSource: "device" }
        : {}),
  };
}
