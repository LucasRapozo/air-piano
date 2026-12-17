import type { FingerSnapshot } from '@/core/gestures';
import type { PianoKey } from '@/core/piano';

export interface VideoProjection {
  offsetX: number;
  offsetY: number;
  drawW: number;
  drawH: number;
  canvasW: number;
  canvasH: number;
}

export interface RenderFrameOptions {
  width: number;
  height: number;
  video: HTMLVideoElement | null;
  mirrorCamera: boolean;
  projection: VideoProjection;
  keys: readonly PianoKey[];
  fingers: readonly FingerSnapshot[];
  activeKeyUntil: ReadonlyMap<string, number>;
  fingerPulseUntil: ReadonlyMap<string, number>;
  nowMs: number;
}

export function computeCoverProjection(
  videoW: number,
  videoH: number,
  canvasW: number,
  canvasH: number,
): VideoProjection {
  if (videoW <= 0 || videoH <= 0 || canvasW <= 0 || canvasH <= 0) {
    return {
      offsetX: 0,
      offsetY: 0,
      drawW: canvasW,
      drawH: canvasH,
      canvasW,
      canvasH,
    };
  }

  const scale = Math.max(canvasW / videoW, canvasH / videoH);
  const drawW = videoW * scale;
  const drawH = videoH * scale;
  const offsetX = (canvasW - drawW) / 2;
  const offsetY = (canvasH - drawH) / 2;

  return {
    offsetX,
    offsetY,
    drawW,
    drawH,
    canvasW,
    canvasH,
  };
}

export function projectLandmarkToCanvasNormalized(
  x: number,
  y: number,
  mirrorCamera: boolean,
  projection: VideoProjection,
): { x: number; y: number } {
  const mx = mirrorCamera ? 1 - x : x;
  const nx =
    projection.canvasW > 0 ? (projection.offsetX + mx * projection.drawW) / projection.canvasW : mx;
  const ny =
    projection.canvasH > 0 ? (projection.offsetY + y * projection.drawH) / projection.canvasH : y;

  return { x: nx, y: ny };
}

function drawWebcamLayer(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | null,
  mirrorCamera: boolean,
  projection: VideoProjection,
): void {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return;
  }

  ctx.save();
  if (mirrorCamera) {
    ctx.translate(projection.canvasW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, projection.offsetX, projection.offsetY, projection.drawW, projection.drawH);
  ctx.restore();
}

function drawKeyboardLayer(
  ctx: CanvasRenderingContext2D,
  keys: readonly PianoKey[],
  width: number,
  height: number,
  activeKeyUntil: ReadonlyMap<string, number>,
  nowMs: number,
): void {
  for (const key of keys) {
    if (key.isBlack) {
      continue;
    }

    const px = key.x * width;
    const py = key.y * height;
    const pw = key.w * width;
    const ph = key.h * height;
    const isActive = (activeKeyUntil.get(key.note) ?? 0) > nowMs;

    ctx.fillStyle = isActive ? 'rgba(56, 189, 248, 0.95)' : 'rgba(248, 250, 252, 0.45)';
    ctx.fillRect(px, py, pw, ph);

    ctx.strokeStyle = isActive ? 'rgba(125, 211, 252, 0.98)' : 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px, py, pw, ph);

    const fontSize = Math.max(10, Math.min(14, Math.round(pw * 0.28)));
    ctx.fillStyle = isActive ? 'rgba(15, 23, 42, 0.98)' : 'rgba(15, 23, 42, 0.85)';
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(key.note, px + pw / 2, py + ph - 8);
  }

  for (const key of keys) {
    if (!key.isBlack) {
      continue;
    }

    const px = key.x * width;
    const py = key.y * height;
    const pw = key.w * width;
    const ph = key.h * height;
    const isActive = (activeKeyUntil.get(key.note) ?? 0) > nowMs;

    ctx.fillStyle = isActive ? 'rgba(14, 165, 233, 0.95)' : 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(px, py, pw, ph);

    ctx.strokeStyle = isActive ? 'rgba(125, 211, 252, 0.98)' : 'rgba(248, 250, 252, 0.3)';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(px, py, pw, ph);
  }
}

function drawFingerMarkersLayer(
  ctx: CanvasRenderingContext2D,
  fingers: readonly FingerSnapshot[],
  width: number,
  height: number,
  fingerPulseUntil: ReadonlyMap<string, number>,
  nowMs: number,
): void {
  for (const finger of fingers) {
    const cx = finger.x * width;
    const cy = finger.y * height;
    const isPulsing = finger.triggeredThisFrame || (fingerPulseUntil.get(finger.id) ?? 0) > nowMs;
    const isHoveringKey = finger.hoveredNote !== null;

    ctx.beginPath();
    ctx.arc(cx, cy, isPulsing ? 18 : 11, 0, Math.PI * 2);
    ctx.fillStyle = isPulsing ? 'rgba(56, 189, 248, 0.35)' : 'rgba(248, 250, 252, 0.16)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, isPulsing ? 7 : 5, 0, Math.PI * 2);
    if (isPulsing) {
      ctx.fillStyle = '#38bdf8';
    } else if (isHoveringKey) {
      ctx.fillStyle = '#7dd3fc';
    } else {
      ctx.fillStyle = '#f8fafc';
    }
    ctx.fill();

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.8)';
    ctx.stroke();
  }
}

export function renderFrame(ctx: CanvasRenderingContext2D, options: RenderFrameOptions): void {
  const {
    width,
    height,
    video,
    mirrorCamera,
    projection,
    keys,
    fingers,
    activeKeyUntil,
    fingerPulseUntil,
    nowMs,
  } = options;

  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, width, height);

  drawWebcamLayer(ctx, video, mirrorCamera, projection);
  drawKeyboardLayer(ctx, keys, width, height, activeKeyUntil, nowMs);
  drawFingerMarkersLayer(ctx, fingers, width, height, fingerPulseUntil, nowMs);
}
