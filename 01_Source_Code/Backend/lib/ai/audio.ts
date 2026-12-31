import { Input, BlobSource, WEBM, MP4, OGG, WAVE, MP3, FLAC, ADTS } from "mediabunny";

// MediaRecorder includes codec parameters. Sarvam requires the bare container MIME type.
export function speechUpload(audio: Blob): Blob {
  const type = audio.type.split(";", 1)[0]?.trim();
  return type && type !== audio.type ? audio.slice(0, audio.size, type) : audio;
}

// Only local containers, never playlists or external references.
export async function audioDuration(file: Blob) {
  const input = new Input({
    source: new BlobSource(file),
    formats: [WEBM, MP4, OGG, WAVE, MP3, FLAC, ADTS],
  });
  try {
    const tracks = await input.getTracks();
    const track = tracks[0];
    if (tracks.length !== 1 || !track?.isAudioTrack())
      throw new Error("Expected one audio track");
    const seconds =
      (await track.computeDuration()) - Math.min(0, await track.getFirstTimestamp());
    if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("Unknown duration");
    return seconds;
  } finally {
    input.dispose();
  }
}
