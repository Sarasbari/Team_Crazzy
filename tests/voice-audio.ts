/** Made-up phone audio for the call tests: 16-bit mono PCM at 8 kHz. */
const RATE = 8000;

function pcm(ms: number, sample: (i: number) => number): Buffer {
  const audio = Buffer.alloc((RATE * ms) / 1000 * 2);
  for (let i = 0; i < audio.length / 2; i++) audio.writeInt16LE(Math.round(sample(i)), i * 2);
  return audio;
}

export const silence = (ms: number) => pcm(ms, () => 0);
export const speech = (ms: number) => pcm(ms, (i) => 6000 * Math.sin((2 * Math.PI * 300 * i) / RATE));
export const noise = (ms: number) => pcm(ms, (i) => (i % 2 ? 150 : -150));

/** Cuts audio into the 20 ms frames a phone line delivers. */
export function frames(...pieces: Buffer[]): Buffer[] {
  const audio = Buffer.concat(pieces);
  return Array.from({ length: Math.ceil(audio.length / 320) }, (_, i) => audio.subarray(i * 320, (i + 1) * 320));
}
