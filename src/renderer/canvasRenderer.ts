import type {
  DoublePinchGestureState,
  FingerSnapshot,
  OpenPalmGestureState,
} from '@/core/gestures';
import { getKeyScaleRole, type KeyScaleRole, type ScaleChromaInfo } from '@/core/music';
import type { PianoBox, PianoKey } from '@/core/piano';
import { PIANO_THEMES, type PianoThemePalette } from './themes';

export interface VideoProjection {
  offsetX: number;
  offsetY: number;
  drawW: number;
  drawH: number;
  canvasW: number;
  canvasH: number;
}

export interface CameraOrientation {
  mirrorCamera: boolean;
  flipCameraVertical: boolean;
}

export interface ViewportRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface AnchorConfirmPulse {
  x: number;
  y: number;
  startedAtMs: number;
  expiresAtMs: number;
}

export interface SpatialGestureVisualState {
  openPalm: OpenPalmGestureState;
  doublePinch: DoublePinchGestureState;
}

export interface MenuCursorVisualState {
  x: number;
  y: number;
  progress: number;
  activeTargetId: string | null;
}

export interface MenuConfirmPulse {
  x: number;
  y: number;
  startedAtMs: number;
  expiresAtMs: number;
}

export interface RenderFrameOptions {
  width: number;
  height: number;
  video: HTMLVideoElement | null;
  mirrorCamera: boolean;
  flipCameraVertical?: boolean;
  projection: VideoProjection;
  pianoBox: PianoBox;
  keys: readonly PianoKey[];
  fingers: readonly FingerSnapshot[];
  activeKeyUntil: ReadonlyMap<string, number>;
  fingerPulseUntil: ReadonlyMap<string, number>;
  spatialGesture: SpatialGestureVisualState | null;
  anchorConfirmPulse: AnchorConfirmPulse | null;
  menuCursor?: MenuCursorVisualState | null;
  menuConfirmPulse?: MenuConfirmPulse | null;
  scaleInfo?: ScaleChromaInfo;
  theme?: PianoThemePalette;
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

export function normalizeCameraPoint(
  x: number,
  y: number,
  orientation: CameraOrientation,
): { x: number; y: number } {
  return {
    x: orientation.mirrorCamera ? 1 - x : x,
    y: orientation.flipCameraVertical ? 1 - y : y,
  };
}

export function projectLandmarkToCanvasNormalized(
  x: number,
  y: number,
  mirrorCamera: boolean,
  projection: VideoProjection,
  flipCameraVertical = false,
): { x: number; y: number } {
  const { x: mx, y: my } = normalizeCameraPoint(x, y, {
    mirrorCamera,
    flipCameraVertical,
  });
  const nx =
    projection.canvasW > 0 ? (projection.offsetX + mx * projection.drawW) / projection.canvasW : mx;
  const ny =
    projection.canvasH > 0 ? (projection.offsetY + my * projection.drawH) / projection.canvasH : my;

  return { x: nx, y: ny };
}

export function projectNormalizedToViewport(
  nx: number,
  ny: number,
  rect: ViewportRectLike,
): { x: number; y: number } {
  return {
    x: rect.left + nx * rect.width,
    y: rect.top + ny * rect.height,
  };
}

function drawWebcamLayer(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | null,
  mirrorCamera: boolean,
  flipCameraVertical: boolean,
  projection: VideoProjection,
): void {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return;
  }

  ctx.save();
  if (mirrorCamera || flipCameraVertical) {
    ctx.translate(
      mirrorCamera ? projection.canvasW : 0,
      flipCameraVertical ? projection.canvasH : 0,
    );
    ctx.scale(mirrorCamera ? -1 : 1, flipCameraVertical ? -1 : 1);
  }
  ctx.drawImage(video, projection.offsetX, projection.offsetY, projection.drawW, projection.drawH);
  ctx.restore();
}

function drawScaleDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  role: KeyScaleRole,
  theme: PianoThemePalette,
  isBlack: boolean,
): void {
  if (role === 'none') {
    return;
  }

  const radius = role === 'root' ? (isBlack ? 4 : 4.5) : isBlack ? 3 : 3.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = role === 'root' ? theme.scaleRootDot : theme.scaleInScaleDot;
  ctx.fill();
}

function drawKeyboardLayer(
  ctx: CanvasRenderingContext2D,
  keys: readonly PianoKey[],
  width: number,
  height: number,
  activeKeyUntil: ReadonlyMap<string, number>,
  theme: PianoThemePalette,
  scaleInfo: ScaleChromaInfo | undefined,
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
    const role: KeyScaleRole =
      !isActive && scaleInfo?.enabled ? getKeyScaleRole(key.note, scaleInfo) : 'none';

    ctx.fillStyle = isActive ? theme.whiteKeyActive : theme.whiteKeyRest;
    ctx.fillRect(px, py, pw, ph);

    if (role === 'root') {
      ctx.fillStyle = theme.scaleRootTint;
      ctx.fillRect(px, py, pw, ph);
      ctx.fillStyle = theme.scaleRootDot;
      ctx.fillRect(px, py, pw, 4);
    } else if (role === 'in-scale') {
      ctx.fillStyle = theme.scaleInScaleTint;
      ctx.fillRect(px, py, pw, ph);
    }

    ctx.strokeStyle = isActive
      ? theme.whiteKeyBorderActive
      : role === 'root'
        ? theme.scaleRootBorder
        : theme.whiteKeyBorderRest;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px, py, pw, ph);

    const fontSize = Math.max(10, Math.min(14, Math.round(pw * 0.28)));
    ctx.fillStyle = isActive ? theme.whiteKeyLabelActive : theme.whiteKeyLabelRest;
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(key.note, px + pw / 2, py + ph - 8);

    drawScaleDot(ctx, px + pw / 2, py + ph - 28, role, theme, false);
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
    const role: KeyScaleRole =
      !isActive && scaleInfo?.enabled ? getKeyScaleRole(key.note, scaleInfo) : 'none';

    ctx.fillStyle = isActive ? theme.blackKeyActive : theme.blackKeyRest;
    ctx.fillRect(px, py, pw, ph);

    if (role === 'root') {
      ctx.fillStyle = theme.scaleRootTint;
      ctx.fillRect(px, py, pw, ph);
    } else if (role === 'in-scale') {
      ctx.fillStyle = theme.scaleInScaleTint;
      ctx.fillRect(px, py, pw, ph);
    }

    ctx.strokeStyle = isActive
      ? theme.blackKeyBorderActive
      : role === 'root'
        ? theme.scaleRootBorder
        : theme.blackKeyBorderRest;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(px, py, pw, ph);

    drawScaleDot(ctx, px + pw / 2, py + ph - 10, role, theme, true);
  }
}

function drawFingerMarkersLayer(
  ctx: CanvasRenderingContext2D,
  fingers: readonly FingerSnapshot[],
  width: number,
  height: number,
  fingerPulseUntil: ReadonlyMap<string, number>,
  theme: PianoThemePalette,
  nowMs: number,
): void {
  for (const finger of fingers) {
    const cx = finger.x * width;
    const cy = finger.y * height;
    const isPulsing = finger.triggeredThisFrame || (fingerPulseUntil.get(finger.id) ?? 0) > nowMs;
    const isHoveringKey = finger.hoveredNote !== null;

    ctx.beginPath();
    ctx.arc(cx, cy, isPulsing ? 18 : 11, 0, Math.PI * 2);
    ctx.fillStyle = isPulsing ? theme.fingerPulseHalo : 'rgba(248, 250, 252, 0.16)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, isPulsing ? 7 : 5, 0, Math.PI * 2);
    if (isPulsing) {
      ctx.fillStyle = theme.fingerPulse;
    } else if (isHoveringKey) {
      ctx.fillStyle = theme.fingerHover;
    } else {
      ctx.fillStyle = '#f8fafc';
    }
    ctx.fill();

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.8)';
    ctx.stroke();
  }
}

function drawOpenPalmFeedback(
  ctx: CanvasRenderingContext2D,
  openPalm: OpenPalmGestureState,
  width: number,
  height: number,
  theme: PianoThemePalette,
): void {
  if (!openPalm.active || !openPalm.center) {
    return;
  }

  const cx = openPalm.center.x * width;
  const cy = openPalm.center.y * height;
  const clampedProgress = Math.min(1, Math.max(0, openPalm.progress));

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
    ctx.strokeStyle = theme.accentHex;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(clampedProgress * 100)}%`, cx, cy);

  ctx.fillStyle = 'rgba(248, 250, 252, 0.95)';
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('Centralizando...', cx, cy + 42);
  ctx.restore();
}

function drawAnchorConfirmPulse(
  ctx: CanvasRenderingContext2D,
  pulse: AnchorConfirmPulse | null,
  width: number,
  height: number,
  theme: PianoThemePalette,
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
  ctx.strokeStyle = theme.confirmRgba(alpha);
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = theme.confirmTextRgba(alpha);
  ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('Centralizado', cx, cy + 42);
  ctx.restore();
}

function drawPinchPointMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  theme: PianoThemePalette,
): void {
  ctx.beginPath();
  ctx.arc(x, y, 16, 0, Math.PI * 2);
  ctx.fillStyle = theme.fingerPulseHalo;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fillStyle = theme.accentHex;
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
  theme: PianoThemePalette,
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
  ctx.strokeStyle = theme.accentRgba;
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
    ctx.fillStyle = theme.accentHex;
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
    ctx.strokeStyle = theme.accentSoftRgba;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    drawPinchPointMarker(ctx, lx, ly, theme);
    drawPinchPointMarker(ctx, rx, ry, theme);
  }

  ctx.restore();
}

function drawSpatialFeedbackLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pianoBox: PianoBox,
  spatialGesture: SpatialGestureVisualState | null,
  anchorConfirmPulse: AnchorConfirmPulse | null,
  theme: PianoThemePalette,
  nowMs: number,
): void {
  if (spatialGesture) {
    drawDoublePinchFeedback(ctx, spatialGesture.doublePinch, pianoBox, width, height, theme);
    drawOpenPalmFeedback(ctx, spatialGesture.openPalm, width, height, theme);
  }
  drawAnchorConfirmPulse(ctx, anchorConfirmPulse, width, height, theme, nowMs);
}

function drawMenuCursorLayer(
  ctx: CanvasRenderingContext2D,
  menuCursor: MenuCursorVisualState | null | undefined,
  menuConfirmPulse: MenuConfirmPulse | null | undefined,
  theme: PianoThemePalette,
  nowMs: number,
): void {
  if (menuConfirmPulse && nowMs < menuConfirmPulse.expiresAtMs) {
    const duration = Math.max(1, menuConfirmPulse.expiresAtMs - menuConfirmPulse.startedAtMs);
    const t = Math.min(1, Math.max(0, (nowMs - menuConfirmPulse.startedAtMs) / duration));
    const alpha = (1 - t) * 0.95;

    ctx.save();
    ctx.beginPath();
    ctx.arc(menuConfirmPulse.x, menuConfirmPulse.y, 16 + t * 24, 0, Math.PI * 2);
    ctx.strokeStyle = theme.confirmRgba(alpha);
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  if (!menuCursor) {
    return;
  }

  const progress = Math.min(1, Math.max(0, menuCursor.progress));

  ctx.save();
  ctx.beginPath();
  ctx.arc(menuCursor.x, menuCursor.y, 18, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(menuCursor.x, menuCursor.y, 14, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
  ctx.lineWidth = 3;
  ctx.stroke();

  if (progress > 0) {
    ctx.beginPath();
    ctx.arc(menuCursor.x, menuCursor.y, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.strokeStyle = theme.accentHex;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(menuCursor.x, menuCursor.y, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = menuCursor.activeTargetId ? theme.fingerHover : '#f8fafc';
  ctx.fill();
  ctx.restore();
}

export function renderMenuCursorOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  menuCursor: MenuCursorVisualState | null,
  menuConfirmPulse: MenuConfirmPulse | null,
  theme: PianoThemePalette,
  nowMs: number,
): void {
  ctx.clearRect(0, 0, width, height);
  drawMenuCursorLayer(ctx, menuCursor, menuConfirmPulse, theme, nowMs);
}

export function renderFrame(ctx: CanvasRenderingContext2D, options: RenderFrameOptions): void {
  const {
    width,
    height,
    video,
    mirrorCamera,
    flipCameraVertical = false,
    projection,
    pianoBox,
    keys,
    fingers,
    activeKeyUntil,
    fingerPulseUntil,
    spatialGesture,
    anchorConfirmPulse,
    menuCursor,
    menuConfirmPulse,
    scaleInfo,
    theme = PIANO_THEMES.ocean,
    nowMs,
  } = options;

  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, width, height);

  drawWebcamLayer(ctx, video, mirrorCamera, flipCameraVertical, projection);
  drawKeyboardLayer(ctx, keys, width, height, activeKeyUntil, theme, scaleInfo, nowMs);
  drawSpatialFeedbackLayer(
    ctx,
    width,
    height,
    pianoBox,
    spatialGesture,
    anchorConfirmPulse,
    theme,
    nowMs,
  );
  drawFingerMarkersLayer(ctx, fingers, width, height, fingerPulseUntil, theme, nowMs);
  drawMenuCursorLayer(ctx, menuCursor, menuConfirmPulse, theme, nowMs);
}
