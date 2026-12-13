let canvas: HTMLCanvasElement | null = null;

/** Mean brightness 0..1 of the live preview, from a 24×18 sample. null when the video has no picture yet. */
export function measureLuma(video: HTMLVideoElement | null): number | null {
  if (!video || !video.videoWidth) return null;
  const c = (canvas ??= document.createElement("canvas"));
  c.width = 24;
  c.height = 18;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, 24, 18);
  const d = ctx.getImageData(0, 0, 24, 18).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return s / (d.length / 4) / 255;
}
