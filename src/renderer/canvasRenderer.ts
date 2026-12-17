import type { DoublePinchGestureState, FingerSnapshot, PrayingGestureState } from '@/core/gestures';
import type { PianoBox, PianoKey } from '@/core/piano';

export interface VideoProjection {
  offsetX: number;
  offsetY: number;
  drawW: number;
  drawH: number;
  canvasW: number;
  canvasH: number;
}

export interface PrayingConfirmPulse {
  x: number;
  y: number;
  startedAtMs: number;
  expiresAtMs: number;
}

export interface SpatialGestureVisualState {
  praying: PrayingGestureState;
  doublePinch: DoublePinchGestureState;
}

export interface RenderFrameOptions {
  width: number;
  height: number;
  video: HTMLVideoElement | null;
  mirrorCamera: boolean;
  projection: VideoProjection;
  pianoBox: PianoBox;
  keys: readonly PianoKey[];
  fingers: readonly FingerSnapshot[];
  activeKeyUntil: ReadonlyMap<string, number>;
  fingerPulseUntil: ReadonlyMap<string, number>;
  spatialGesture: SpatialGestureVisualState | null;
  prayingConfirmPulse: PrayingConfirmPulse | null;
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

function drawPrayingFeedback(
  ctx: CanvasRenderingContext2D,
  praying: PrayingGestureState,
  width: number,
  height: number,
): void {
  if (!praying.active || !praying.center) {
    return;
  }

  const cx = praying.center.x * width;
  const cy = praying.center.y * height;
  const clampedProgress = Math.min(1, Math.max(0, praying.progress));

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 27, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 4;
  ctx.stroke();

  if (clampedProgress > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, 27, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clampedProgress);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(clampedProgress * 100)}%`, cx, cy);

  ctx.fillStyle = 'rgba(224, 242, 254, 0.95)';
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('Centralizando...', cx, cy + 42);
  ctx.restore();
}

function drawPrayingConfirmPulse(
  ctx: CanvasRenderingContext2D,
  pulse: PrayingConfirmPulse | null,
  width: number,
  height: number,
  nowMs: number,
): void {
  if (!pulse || nowMs >= pulse.expiresAtMs) {
    return;
  }

  const duration = Math.max(1, pulse.expiresAtMs - pulse.startedAtMs);
  const progress = Math.min(1, Math.max(0, (nowMs - pulse.startedAtMs) / duration));
  const alpha = (1 - progress) * 0.9;
  const cx = pulse.x * width;
  const cy = pulse.y * height;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 28 + progress * 36, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(52, 211, 153, ${alpha.toFixed(3)})`;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = `rgba(167, 243, 208, ${alpha.toFixed(3)})`;
  ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('Centralizado', cx, cy + 42);
  ctx.restore();
}

function drawPinchPointMarker(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.beginPath();
  ctx.arc(x, y, 16, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#38bdf8';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#f8fafc';
  ctx.stroke();
}

function drawDoublePinchFeedback(
  ctx: CanvasRenderingContext2D,
  doublePinch: DoublePinchGestureState,
  pianoBox: PianoBox,
  width: number,
  height: number,
): void {
  if (!doublePinch.active) {
    return;
  }

  const left = (pianoBox.cx - pianoBox.w / 2) * width;
  const top = (pianoBox.cy - pianoBox.h / 2) * height;
  const boxW = pianoBox.w * width;
  const boxH = pianoBox.h * height;

  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(left, top, boxW, boxH);
  ctx.setLineDash([]);

  const handleSize = 10;
  const corners: ReadonlyArray<readonly [number, number]> = [
    [left, top],
    [left + boxW, top],
    [left, top + boxH],
    [left + boxW, top + boxH],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(cx - handleSize / 2, cy - handleSize / 2, handleSize, handleSize);
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - handleSize / 2, cy - handleSize / 2, handleSize, handleSize);
  }

  if (doublePinch.leftPinch && doublePinch.rightPinch) {
    const lx = doublePinch.leftPinch.x * width;
    const ly = doublePinch.leftPinch.y * height;
    const rx = doublePinch.rightPinch.x * width;
    const ry = doublePinch.rightPinch.y * height;

    ctx.beginPath();
    ctx.setLineDash([6, 4]);
    ctx.moveTo(lx, ly);
    ctx.lineTo(rx, ry);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    drawPinchPointMarker(ctx, lx, ly);
    drawPinchPointMarker(ctx, rx, ry);
  }

  ctx.restore();
}

function drawSpatialFeedbackLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pianoBox: PianoBox,
  spatialGesture: SpatialGestureVisualState | null,
  prayingConfirmPulse: PrayingConfirmPulse | null,
  nowMs: number,
): void {
  if (spatialGesture) {
    drawDoublePinchFeedback(ctx, spatialGesture.doublePinch, pianoBox, width, height);
    drawPrayingFeedback(ctx, spatialGesture.praying, width, height);
  }
  drawPrayingConfirmPulse(ctx, prayingConfirmPulse, width, height, nowMs);
}

export function renderFrame(ctx: CanvasRenderingContext2D, options: RenderFrameOptions): void {
  const {
    width,
    height,
    video,
    mirrorCamera,
    projection,
    pianoBox,
    keys,
    fingers,
    activeKeyUntil,
    fingerPulseUntil,
    spatialGesture,
    prayingConfirmPulse,
    nowMs,
  } = options;

  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, width, height);

  drawWebcamLayer(ctx, video, mirrorCamera, projection);
  drawKeyboardLayer(ctx, keys, width, height, activeKeyUntil, nowMs);
  drawSpatialFeedbackLayer(
    ctx,
    width,
    height,
    pianoBox,
    spatialGesture,
    prayingConfirmPulse,
    nowMs,
  );
  drawFingerMarkersLayer(ctx, fingers, width, height, fingerPulseUntil, nowMs);
}
