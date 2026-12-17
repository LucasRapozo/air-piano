import {
  computeOverheadTriggerZone,
  type DoublePinchGestureState,
  type FingerSnapshot,
  type HandLandmarksInput,
  type TouchMode,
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

export interface SpatialGestureVisualState {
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

export const HAND_SKELETON_CONNECTIONS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];

export interface RenderFrameOptions {
  width: number;
  height: number;
  video: HTMLVideoElement | null;
  mirrorCamera: boolean;
  flipCameraVertical?: boolean;
  projection: VideoProjection;
  pianoBox: PianoBox;
  keys: readonly PianoKey[];
  hands?: readonly HandLandmarksInput[];
  showHandSkeleton?: boolean;
  touchMode?: TouchMode;
  touchSensitivity?: number;
  fingers: readonly FingerSnapshot[];
  activeKeyUntil: ReadonlyMap<string, number>;
  fingerPulseUntil: ReadonlyMap<string, number>;
  spatialGesture: SpatialGestureVisualState | null;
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

function drawOverheadTriggerZoneLayer(
  ctx: CanvasRenderingContext2D,
  pianoBox: PianoBox,
  touchSensitivity: number,
  width: number,
  height: number,
  theme: PianoThemePalette,
): void {
  const zone = computeOverheadTriggerZone(pianoBox, touchSensitivity);
  const leftPx = zone.left * width;
  const rightPx = zone.right * width;
  const triggerYPx = zone.triggerY * height;
  const bottomPx = zone.bottom * height;
  const widthPx = zone.width * width;

  ctx.save();
  ctx.fillStyle = theme.overheadRestingShade;
  ctx.fillRect(leftPx, triggerYPx, widthPx, Math.max(0, bottomPx - triggerYPx));

  ctx.beginPath();
  ctx.moveTo(leftPx, triggerYPx);
  ctx.lineTo(rightPx, triggerYPx);
  ctx.lineWidth = 2;
  ctx.strokeStyle = theme.overheadTriggerLine;
  ctx.stroke();

  ctx.fillStyle = theme.accentSoftRgba;
  ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText('ZONA DE DESCANSO', rightPx - 8, triggerYPx + 4);
  ctx.restore();
}

function drawHandSkeletonLayer(
  ctx: CanvasRenderingContext2D,
  hands: readonly HandLandmarksInput[],
  width: number,
  height: number,
  theme: PianoThemePalette,
): void {
  if (hands.length === 0) {
    return;
  }

  ctx.save();
  ctx.lineWidth = 1.5;

  for (const hand of hands) {
    ctx.strokeStyle = theme.fingerHover;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    for (const [startIdx, endIdx] of HAND_SKELETON_CONNECTIONS) {
      const start = hand.landmarks[startIdx];
      const end = hand.landmarks[endIdx];
      if (!start || !end) {
        continue;
      }
      ctx.moveTo(start.x * width, start.y * height);
      ctx.lineTo(end.x * width, end.y * height);
    }
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.globalAlpha = 0.4;
    for (const landmark of hand.landmarks) {
      ctx.beginPath();
      ctx.arc(landmark.x * width, landmark.y * height, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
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
    const isArmed = finger.armed && !isPulsing;
    const isActiveOverhead = finger.state === 'ACTIVE';
    const isHoveringKey = finger.hoveredNote !== null;

    ctx.beginPath();
    ctx.arc(cx, cy, isPulsing ? 18 : isActiveOverhead ? 14 : 11, 0, Math.PI * 2);
    ctx.fillStyle =
      isPulsing || isActiveOverhead ? theme.fingerPulseHalo : 'rgba(248, 250, 252, 0.16)';
    ctx.fill();

    if (isArmed) {
      ctx.beginPath();
      ctx.arc(cx, cy, 14, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = theme.accentRgba;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, isPulsing ? 7 : isActiveOverhead ? 6 : 5, 0, Math.PI * 2);
    if (isPulsing) {
      ctx.fillStyle = theme.fingerPulse;
    } else if (isActiveOverhead) {
      ctx.fillStyle = theme.overheadFingerActive;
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
  theme: PianoThemePalette,
): void {
  if (spatialGesture) {
    drawDoublePinchFeedback(ctx, spatialGesture.doublePinch, pianoBox, width, height, theme);
  }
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
    hands = [],
    showHandSkeleton = false,
    touchMode = 'frontal',
    touchSensitivity = 0.35,
    fingers,
    activeKeyUntil,
    fingerPulseUntil,
    spatialGesture,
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
  if (touchMode === 'overhead') {
    drawOverheadTriggerZoneLayer(ctx, pianoBox, touchSensitivity, width, height, theme);
  }
  drawSpatialFeedbackLayer(ctx, width, height, pianoBox, spatialGesture, theme);
  if (showHandSkeleton) {
    drawHandSkeletonLayer(ctx, hands, width, height, theme);
  }
  drawFingerMarkersLayer(ctx, fingers, width, height, fingerPulseUntil, theme, nowMs);
  drawMenuCursorLayer(ctx, menuCursor, menuConfirmPulse, theme, nowMs);
}
