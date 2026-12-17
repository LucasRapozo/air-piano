import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
  SpatialGestureDetector,
  FINGERTIP_LANDMARK_INDICES,
  TouchDetector,
  computeOverheadTriggerZone,
  type FingerSnapshot,
  type HandLandmarksInput,
  type LandmarkPoint,
  type NoteTriggerEvent,
} from '@/core/gestures';
import { DEFAULT_PIANO_BOX, buildKeyboardLayout } from '@/core/piano';
import {
  HAND_SKELETON_CONNECTIONS,
  RECORDING_VIDEO_INFERENCE_MIN_INTERVAL_MS,
  computeCoverProjection,
  normalizeCameraPoint,
  projectLandmarkToCanvasNormalized,
  projectNormalizedToViewport,
  renderFrame,
  shouldRunHandInference,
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

function createOverheadInvertedOkPinchHand(
  id: string,
  pinchX: number,
  rawPinchY: number,
): HandLandmarksInput {
  const hs = 0.12;
  // In an overhead camera mounted upside-down, fingers extended toward top of hand have larger raw y than wrist.
  const palmOriginX = pinchX + 0.35 * hs;
  const palmOriginY = rawPinchY - 0.35 * hs;
  const toRaw = (lx: number, ly: number): LandmarkPoint => ({
    x: palmOriginX + lx * hs,
    y: palmOriginY - ly * hs,
    z: 0,
  });

  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => toRaw(0, 1));
  landmarks[0] = toRaw(0, 1);
  landmarks[9] = toRaw(0, 0);
  landmarks[4] = toRaw(-0.41, -0.35);
  landmarks[8] = toRaw(-0.29, -0.35);
  landmarks[10] = toRaw(0.15, -0.55);
  landmarks[12] = toRaw(0.3, -1.05);
  landmarks[13] = toRaw(0.32, 0.04);
  landmarks[14] = toRaw(0.45, -0.5);
  landmarks[16] = toRaw(0.58, -1.0);
  landmarks[17] = toRaw(0.62, 0.12);
  landmarks[18] = toRaw(0.72, -0.4);
  landmarks[20] = toRaw(0.82, -0.9);

  return { id, landmarks };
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

  it('allows overhead vertically inverted OK-sign hands to drive Double Pinch after landmark mapping', () => {
    const detector = new SpatialGestureDetector();
    const rawHands = [
      createOverheadInvertedOkPinchHand('Left', 0.2, 0.42),
      createOverheadInvertedOkPinchHand('Right', 0.7, 0.42),
    ];
    const mappedHands = rawHands.map((hand) => transformHandLandmarks(hand, true, true));

    const startRes = detector.update(mappedHands, DEFAULT_PIANO_BOX, 0);
    expect(startRes.doublePinch.active).toBe(false);

    const activeRes = detector.update(
      mappedHands,
      DEFAULT_PIANO_BOX,
      DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
    );
    expect(activeRes.doublePinch.active).toBe(true);
    expect(activeRes.doublePinch.midpoint?.x).toBeCloseTo(0.55, 5);
    expect(activeRes.doublePinch.midpoint?.y).toBeCloseTo(0.58, 5);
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

  it('draws 21-point hand skeleton connections underneath fingertip markers only when showHandSkeleton is enabled', () => {
    const buildCtx = (callOrder: string[]) =>
      ({
        fillStyle: '',
        strokeStyle: '',
        globalAlpha: 1,
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        fillText: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn((_x: number, _y: number, radius: number) => {
          callOrder.push(`arc:${radius}`);
        }),
        fill: vi.fn(),
        stroke: vi.fn(() => {
          callOrder.push('stroke');
        }),
        moveTo: vi.fn(() => {
          callOrder.push('moveTo');
        }),
        lineTo: vi.fn(() => {
          callOrder.push('lineTo');
        }),
        setLineDash: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        drawImage: vi.fn(),
      }) as unknown as CanvasRenderingContext2D;

    const hand: HandLandmarksInput = {
      id: 'hand-0',
      landmarks: Array.from({ length: 21 }, (_, idx) => ({
        x: 0.2 + (idx % 5) * 0.05,
        y: 0.3 + Math.floor(idx / 5) * 0.08,
        z: 0,
      })),
    };
    const finger: FingerSnapshot = {
      id: `hand-0-${FINGERTIP_LANDMARK_INDICES[1]}`,
      handId: 'hand-0',
      landmarkIndex: FINGERTIP_LANDMARK_INDICES[1],
      x: 0.35,
      y: 0.4,
      vyRel: 0,
      state: 'IDLE',
      armed: false,
      hoveredNote: null,
      triggeredThisFrame: false,
    };
    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 1,
      invertKeys: false,
    });
    const projection = computeCoverProjection(1280, 720, 1280, 720);

    const hiddenOrder: string[] = [];
    const hiddenCtx = buildCtx(hiddenOrder);
    renderFrame(hiddenCtx, {
      width: 1280,
      height: 720,
      video: null,
      mirrorCamera: true,
      projection,
      pianoBox: DEFAULT_PIANO_BOX,
      keys,
      hands: [hand],
      showHandSkeleton: false,
      fingers: [finger],
      activeKeyUntil: new Map(),
      fingerPulseUntil: new Map(),
      spatialGesture: null,
      nowMs: 100,
    });

    expect(hiddenCtx.moveTo).not.toHaveBeenCalled();
    expect(hiddenCtx.lineTo).not.toHaveBeenCalled();
    expect(hiddenOrder).toContain('arc:11');

    const visibleOrder: string[] = [];
    const visibleCtx = buildCtx(visibleOrder);
    renderFrame(visibleCtx, {
      width: 1280,
      height: 720,
      video: null,
      mirrorCamera: true,
      projection,
      pianoBox: DEFAULT_PIANO_BOX,
      keys,
      hands: [hand],
      showHandSkeleton: true,
      fingers: [finger],
      activeKeyUntil: new Map(),
      fingerPulseUntil: new Map(),
      spatialGesture: null,
      nowMs: 100,
    });

    expect(HAND_SKELETON_CONNECTIONS).toHaveLength(21);
    expect(visibleCtx.moveTo).toHaveBeenCalledTimes(HAND_SKELETON_CONNECTIONS.length);
    expect(visibleCtx.lineTo).toHaveBeenCalledTimes(HAND_SKELETON_CONNECTIONS.length);

    const lastSkeletonMoveIdx = visibleOrder.lastIndexOf('moveTo');
    const fingerHaloArcIdx = visibleOrder.indexOf('arc:11');
    expect(lastSkeletonMoveIdx).toBeGreaterThanOrEqual(0);
    expect(fingerHaloArcIdx).toBeGreaterThan(lastSkeletonMoveIdx);
  });

  it('draws armed fingertip ring only when finger.armed is true and not pulsing', () => {
    const createTrackingCtx = () => {
      const radii: number[] = [];
      const ctx = {
        fillStyle: '',
        strokeStyle: '',
        globalAlpha: 1,
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        fillText: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn((_x: number, _y: number, radius: number) => {
          radii.push(radius);
        }),
        fill: vi.fn(),
        stroke: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        setLineDash: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        drawImage: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
      return { ctx, radii };
    };

    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 1,
      invertKeys: false,
    });
    const projection = computeCoverProjection(1280, 720, 1280, 720);

    const baseFinger: FingerSnapshot = {
      id: `hand-0-${FINGERTIP_LANDMARK_INDICES[1]}`,
      handId: 'hand-0',
      landmarkIndex: FINGERTIP_LANDMARK_INDICES[1],
      x: 0.45,
      y: 0.65,
      vyRel: 0,
      state: 'RESTING',
      armed: true,
      hoveredNote: 'C3',
      triggeredThisFrame: false,
    };

    const armedRender = createTrackingCtx();
    renderFrame(armedRender.ctx, {
      width: 1280,
      height: 720,
      video: null,
      mirrorCamera: true,
      projection,
      pianoBox: DEFAULT_PIANO_BOX,
      keys,
      fingers: [baseFinger],
      activeKeyUntil: new Map(),
      fingerPulseUntil: new Map(),
      spatialGesture: null,
      nowMs: 100,
    });
    expect(armedRender.radii).toContain(14);

    const unarmedRender = createTrackingCtx();
    renderFrame(unarmedRender.ctx, {
      width: 1280,
      height: 720,
      video: null,
      mirrorCamera: true,
      projection,
      pianoBox: DEFAULT_PIANO_BOX,
      keys,
      fingers: [{ ...baseFinger, state: 'RESTING', armed: false }],
      activeKeyUntil: new Map(),
      fingerPulseUntil: new Map(),
      spatialGesture: null,
      nowMs: 100,
    });
    expect(unarmedRender.radii).not.toContain(14);

    const pulsingRender = createTrackingCtx();
    renderFrame(pulsingRender.ctx, {
      width: 1280,
      height: 720,
      video: null,
      mirrorCamera: true,
      projection,
      pianoBox: DEFAULT_PIANO_BOX,
      keys,
      fingers: [{ ...baseFinger, armed: true, triggeredThisFrame: true }],
      activeKeyUntil: new Map(),
      fingerPulseUntil: new Map(),
      spatialGesture: null,
      nowMs: 100,
    });
    expect(pulsingRender.radii).not.toContain(14);
    expect(pulsingRender.radii).toContain(18);
  });

  it('renders overhead trigger line, resting zone shade and ACTIVE finger dot only in overhead mode', () => {
    const createTrackingCtx = () => {
      const radii: number[] = [];
      const texts: string[] = [];
      const moves: Array<[number, number]> = [];
      const lines: Array<[number, number]> = [];
      const ctx = {
        fillStyle: '',
        strokeStyle: '',
        globalAlpha: 1,
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        fillText: vi.fn((text: string) => {
          texts.push(text);
        }),
        beginPath: vi.fn(),
        arc: vi.fn((_x: number, _y: number, radius: number) => {
          radii.push(radius);
        }),
        fill: vi.fn(),
        stroke: vi.fn(),
        moveTo: vi.fn((x: number, y: number) => {
          moves.push([x, y]);
        }),
        lineTo: vi.fn((x: number, y: number) => {
          lines.push([x, y]);
        }),
        setLineDash: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        drawImage: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
      return { ctx, radii, texts, moves, lines };
    };

    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 1,
      invertKeys: false,
    });
    const projection = computeCoverProjection(1280, 720, 1280, 720);
    const zone = computeOverheadTriggerZone(DEFAULT_PIANO_BOX, 0.35);

    const activeFinger: FingerSnapshot = {
      id: `hand-0-${FINGERTIP_LANDMARK_INDICES[1]}`,
      handId: 'hand-0',
      landmarkIndex: FINGERTIP_LANDMARK_INDICES[1],
      x: 0.45,
      y: 0.65,
      vyRel: 0,
      state: 'ACTIVE',
      armed: false,
      hoveredNote: 'C3',
      triggeredThisFrame: false,
    };

    const frontalRender = createTrackingCtx();
    renderFrame(frontalRender.ctx, {
      width: 1280,
      height: 720,
      video: null,
      mirrorCamera: true,
      projection,
      pianoBox: DEFAULT_PIANO_BOX,
      keys,
      touchMode: 'frontal',
      touchSensitivity: 0.35,
      fingers: [],
      activeKeyUntil: new Map(),
      fingerPulseUntil: new Map(),
      spatialGesture: null,
      nowMs: 100,
    });
    expect(frontalRender.moves).toHaveLength(0);
    expect(frontalRender.texts).not.toContain('ZONA DE DESCANSO');

    const overheadRender = createTrackingCtx();
    renderFrame(overheadRender.ctx, {
      width: 1280,
      height: 720,
      video: null,
      mirrorCamera: true,
      projection,
      pianoBox: DEFAULT_PIANO_BOX,
      keys,
      touchMode: 'overhead',
      touchSensitivity: 0.35,
      fingers: [activeFinger],
      activeKeyUntil: new Map(),
      fingerPulseUntil: new Map(),
      spatialGesture: null,
      nowMs: 100,
    });

    const expectedTriggerY = zone.triggerY * 720;
    expect(overheadRender.moves).toEqual([[zone.left * 1280, expectedTriggerY]]);
    expect(overheadRender.lines).toEqual([[zone.right * 1280, expectedTriggerY]]);
    expect(overheadRender.texts).toContain('ZONA DE DESCANSO');
    expect(overheadRender.radii).toContain(14);
    expect(overheadRender.radii).toContain(6);
  });

  it('caps hand inference cadence during video recording while keeping non-recording uncapped', () => {
    expect(RECORDING_VIDEO_INFERENCE_MIN_INTERVAL_MS).toBe(50);

    // Not recording video: always allow inference regardless of interval.
    expect(shouldRunHandInference(false, 10, 0)).toBe(true);
    expect(shouldRunHandInference(false, 16, 0)).toBe(true);

    // First inference during recording always runs.
    expect(shouldRunHandInference(true, 100, Number.NEGATIVE_INFINITY)).toBe(true);

    // Subsequent frames within 50 ms are skipped (~20 Hz cap), then allowed at >= 50 ms.
    expect(shouldRunHandInference(true, 116, 100)).toBe(false);
    expect(shouldRunHandInference(true, 149, 100)).toBe(false);
    expect(shouldRunHandInference(true, 150, 100)).toBe(true);
    expect(shouldRunHandInference(true, 175, 100)).toBe(true);
  });
});
