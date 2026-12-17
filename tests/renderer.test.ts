import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_OPEN_PALM_HOLD_MS,
  SpatialGestureDetector,
  TouchDetector,
  type HandLandmarksInput,
  type LandmarkPoint,
  type NoteTriggerEvent,
} from '@/core/gestures';
import { DEFAULT_PIANO_BOX, buildKeyboardLayout } from '@/core/piano';
import {
  computeCoverProjection,
  normalizeCameraPoint,
  projectLandmarkToCanvasNormalized,
  projectNormalizedToViewport,
  renderFrame,
} from '@/renderer';

function transformHandLandmarks(
  hand: HandLandmarksInput,
  mirrorCamera: boolean,
  flipCameraVertical: boolean,
  canvasW = 1280,
  canvasH = 720,
): HandLandmarksInput {
  const projection = computeCoverProjection(canvasW, canvasH, canvasW, canvasH);
  return {
    id: hand.id,
    landmarks: hand.landmarks.map((point) => {
      const projected = projectLandmarkToCanvasNormalized(
        point.x,
        point.y,
        mirrorCamera,
        projection,
        flipCameraVertical,
      );
      return {
        x: projected.x,
        y: projected.y,
        z: point.z,
      };
    }),
  };
}

function createOverheadInvertedOpenPalm(palmX: number, rawPalmY: number): HandLandmarksInput {
  const hs = 0.12;
  // In an overhead camera mounted upside-down, fingers pointing toward screen top have higher raw y than wrist.
  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: palmX,
    y: rawPalmY - hs,
    z: 0,
  }));

  landmarks[0] = { x: palmX, y: rawPalmY - hs, z: 0 };
  landmarks[9] = { x: palmX, y: rawPalmY, z: 0 };

  const fingerColumns: ReadonlyArray<
    readonly [mcp: number, pip: number, tip: number, dx: number, dy: number]
  > = [
    [5, 6, 8, -0.32, -0.04],
    [9, 10, 12, 0, 0],
    [13, 14, 16, 0.32, -0.04],
    [17, 18, 20, 0.62, -0.12],
  ];

  for (const [mcpIdx, pipIdx, tipIdx, dx, dy] of fingerColumns) {
    const mcpX = palmX + dx * hs;
    const mcpY = rawPalmY + dy * hs;
    landmarks[mcpIdx] = { x: mcpX, y: mcpY, z: 0 };
    landmarks[pipIdx] = { x: mcpX, y: mcpY + 0.55 * hs, z: 0 };
    landmarks[tipIdx] = { x: mcpX, y: mcpY + 1.05 * hs, z: 0 };
  }

  landmarks[4] = { x: palmX - 0.95 * hs, y: rawPalmY - 0.25 * hs, z: 0 };

  return { id: 'Right', landmarks };
}

function createOverheadTouchHand(
  id: string,
  rawWristY: number,
  rawIndexX: number,
  rawIndexY: number,
  rawBaseTipY = 0.7,
): HandLandmarksInput {
  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: rawIndexX,
    y: rawBaseTipY,
    z: 0,
  }));

  landmarks[0] = { x: rawIndexX, y: rawWristY, z: 0 };
  landmarks[8] = { x: rawIndexX, y: rawIndexY, z: 0 };

  return { id, landmarks };
}

describe('camera orientation & cover coordinate mapping', () => {
  it('normalizes coordinates across all 4 combinations of mirrorCamera and flipCameraVertical', () => {
    expect(
      normalizeCameraPoint(0.2, 0.3, { mirrorCamera: false, flipCameraVertical: false }),
    ).toEqual({
      x: 0.2,
      y: 0.3,
    });

    const mirrorOnly = normalizeCameraPoint(0.2, 0.3, {
      mirrorCamera: true,
      flipCameraVertical: false,
    });
    expect(mirrorOnly.x).toBeCloseTo(0.8, 6);
    expect(mirrorOnly.y).toBeCloseTo(0.3, 6);

    const verticalOnly = normalizeCameraPoint(0.2, 0.3, {
      mirrorCamera: false,
      flipCameraVertical: true,
    });
    expect(verticalOnly.x).toBeCloseTo(0.2, 6);
    expect(verticalOnly.y).toBeCloseTo(0.7, 6);

    const both = normalizeCameraPoint(0.2, 0.3, {
      mirrorCamera: true,
      flipCameraVertical: true,
    });
    expect(both.x).toBeCloseTo(0.8, 6);
    expect(both.y).toBeCloseTo(0.7, 6);
  });

  it('aligns cover-cropped video pixels identically with viewport coordinates when flipCameraVertical is true', () => {
    // 1. Vertical crop: 640x480 webcam drawn onto 1280x720 canvas (drawW=1280, drawH=960, offsetY=-120)
    const verticalCrop = computeCoverProjection(640, 480, 1280, 720);
    expect(verticalCrop.offsetX).toBe(0);
    expect(verticalCrop.offsetY).toBe(-120);

    const rect = { left: 40, top: 80, width: 1280, height: 720 };
    for (const rawY of [0.875, 0.85, 0.5, 0.125]) {
      const normalized = projectLandmarkToCanvasNormalized(0.25, rawY, false, verticalCrop, true);
      const viewport = projectNormalizedToViewport(normalized.x, normalized.y, rect);

      // Expected canvas pixel under ctx.translate(0, canvasH); ctx.scale(1, -1); ctx.drawImage(video, offsetX, offsetY, drawW, drawH)
      const expectedCanvasPixelY =
        verticalCrop.canvasH - (verticalCrop.offsetY + rawY * verticalCrop.drawH);
      expect(normalized.y * verticalCrop.canvasH).toBeCloseTo(expectedCanvasPixelY, 6);
      expect(viewport.y).toBeCloseTo(rect.top + expectedCanvasPixelY, 6);
    }

    // Raw bottom-cropped edge maps cleanly to the top edge of the visible canvas
    const topEdge = projectLandmarkToCanvasNormalized(0.5, 0.875, false, verticalCrop, true);
    expect(topEdge.y).toBeCloseTo(0, 6);
    expect(projectNormalizedToViewport(topEdge.x, topEdge.y, rect).y).toBeCloseTo(rect.top, 6);

    // 2. Horizontal crop: 1280x720 webcam drawn onto 600x800 portrait canvas with both axes flipped
    const horizCrop = computeCoverProjection(1280, 720, 600, 800);
    const point = projectLandmarkToCanvasNormalized(0.3, 0.2, true, horizCrop, true);
    const expectedCanvasPixelX = horizCrop.canvasW - (horizCrop.offsetX + 0.3 * horizCrop.drawW);
    const expectedCanvasPixelY = horizCrop.canvasH - (horizCrop.offsetY + 0.2 * horizCrop.drawH);
    expect(point.x * horizCrop.canvasW).toBeCloseTo(expectedCanvasPixelX, 6);
    expect(point.y * horizCrop.canvasH).toBeCloseTo(expectedCanvasPixelY, 6);
  });

  it('allows overhead vertically inverted hands to trigger Open Palm anchoring after landmark mapping', () => {
    const detector = new SpatialGestureDetector();
    const rawHand = createOverheadInvertedOpenPalm(0.45, 0.42);
    const mappedHand = transformHandLandmarks(rawHand, true, true);

    const startRes = detector.update([mappedHand], DEFAULT_PIANO_BOX, 0);
    expect(startRes.openPalm.active).toBe(true);

    const confirmRes = detector.update([mappedHand], DEFAULT_PIANO_BOX, DEFAULT_OPEN_PALM_HOLD_MS);
    expect(confirmRes.openPalm.confirmedThisFrame).toBe(true);
    expect(confirmRes.committedBox).not.toBeNull();
    // Raw palm (x=0.45, y=0.42) mirrored & flipped vertically maps to (cx=0.55, cy=0.58)
    expect(confirmRes.committedBox?.cx).toBeCloseTo(0.55, 5);
    expect(confirmRes.committedBox?.cy).toBeCloseTo(0.58, 5);
  });

  it('allows overhead vertically inverted finger strikes to trigger TouchDetector notes cleanly', () => {
    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 2,
      invertKeys: false,
    });
    const c4 = keys.find((key) => key.note === 'C4');
    expect(c4).toBeDefined();
    if (!c4) {
      return;
    }

    const rawIndexX = 1 - (c4.x + c4.w * 0.4);
    const targetTopScreenY = c4.y + c4.h * 0.15;
    const rawStartY = 1 - targetTopScreenY;
    const rawWristY = 1 - 0.4;

    const detector = new TouchDetector();
    const events: NoteTriggerEvent[] = [];

    // Moving finger toward smaller raw y (downward strike on flipped screen) fires C4
    for (let step = 0; step < 8; step += 1) {
      const t = step * 16;
      const rawFingerY = rawStartY - 1.2 * (t / 1000);
      const rawHand = createOverheadTouchHand('Right', rawWristY, rawIndexX, rawFingerY);
      const mapped = transformHandLandmarks(rawHand, true, true);
      const res = detector.update([mapped], keys, t, 0.35);
      events.push(...res.events);
    }

    expect(events).toHaveLength(1);
    expect(events[0]?.note).toBe('C4');

    // Whole-hand translation moving together in raw camera space cancels out with zero false notes
    const calmDetector = new TouchDetector();
    const wholeHandEvents: NoteTriggerEvent[] = [];
    for (let step = 0; step < 8; step += 1) {
      const t = step * 16;
      const delta = 1.2 * (t / 1000);
      const rawHand = createOverheadTouchHand(
        'Right',
        rawWristY - delta,
        rawIndexX,
        rawStartY - delta,
        0.7 - delta,
      );
      const mapped = transformHandLandmarks(rawHand, true, true);
      const res = calmDetector.update([mapped], keys, t, 0.35);
      wholeHandEvents.push(...res.events);
    }

    expect(wholeHandEvents).toHaveLength(0);
  });

  it('applies combined horizontal and vertical Canvas transforms only to the webcam layer while keeping keys upright', () => {
    const callOrder: string[] = [];
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(() => {
        callOrder.push('fillText');
      }),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      setLineDash: vi.fn(),
      save: vi.fn(() => {
        callOrder.push('save');
      }),
      restore: vi.fn(() => {
        callOrder.push('restore');
      }),
      translate: vi.fn((x: number, y: number) => {
        callOrder.push(`translate:${x},${y}`);
      }),
      scale: vi.fn((x: number, y: number) => {
        callOrder.push(`scale:${x},${y}`);
      }),
      drawImage: vi.fn(() => {
        callOrder.push('drawImage');
      }),
    } as unknown as CanvasRenderingContext2D;

    const fakeVideo = {
      readyState: 2,
      videoWidth: 1280,
      videoHeight: 720,
    } as unknown as HTMLVideoElement;

    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 1,
      invertKeys: false,
    });

    renderFrame(ctx, {
      width: 1280,
      height: 720,
      video: fakeVideo,
      mirrorCamera: true,
      flipCameraVertical: true,
      projection: computeCoverProjection(1280, 720, 1280, 720),
      pianoBox: DEFAULT_PIANO_BOX,
      keys,
      fingers: [],
      activeKeyUntil: new Map(),
      fingerPulseUntil: new Map(),
      spatialGesture: null,
      anchorConfirmPulse: null,
      nowMs: 100,
    });

    const saveIdx = callOrder.indexOf('save');
    const translateIdx = callOrder.indexOf('translate:1280,720');
    const scaleIdx = callOrder.indexOf('scale:-1,-1');
    const drawImageIdx = callOrder.indexOf('drawImage');
    const restoreIdx = callOrder.indexOf('restore');
    const firstTextIdx = callOrder.indexOf('fillText');

    expect(saveIdx).toBeGreaterThanOrEqual(0);
    expect(translateIdx).toBeGreaterThan(saveIdx);
    expect(scaleIdx).toBeGreaterThan(translateIdx);
    expect(drawImageIdx).toBeGreaterThan(scaleIdx);
    expect(restoreIdx).toBeGreaterThan(drawImageIdx);
    expect(firstTextIdx).toBeGreaterThan(restoreIdx);
  });
});
