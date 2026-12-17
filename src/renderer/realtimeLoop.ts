import { AudioEngine } from '@/core/audio';
import {
  MenuGestureController,
  SpatialGestureDetector,
  TouchDetector,
  type FingerSnapshot,
  type HandLandmarksInput,
  type MenuBoundsRect,
  type MenuTargetRect,
  type TouchMode,
} from '@/core/gestures';
import { MidiController, type MidiOutputInfo } from '@/core/midi';
import {
  ChordDetector,
  getScaleChromaSet,
  type DetectedChord,
  type ScaleChromaInfo,
  type ScaleRoot,
  type ScaleType,
} from '@/core/music';
import { DEFAULT_PIANO_BOX, buildKeyboardLayout, type PianoBox, type PianoKey } from '@/core/piano';
import {
  DEFAULT_MAX_RECORDING_HEIGHT,
  DEFAULT_MAX_RECORDING_WIDTH,
  DEFAULT_VIDEO_CAPTURE_FPS,
  LocalMediaRecorder,
  computeRecordingDimensions,
  type RecordingMode,
  type RecordingResult,
} from '@/core/recorder';
import { HandTracker } from '@/core/vision';
import { usePianoStore, type NumOctaves, type PianoConfig } from '@/store/usePianoStore';
import {
  computeCoverProjection,
  projectLandmarkToCanvasNormalized,
  projectNormalizedToViewport,
  renderFrame,
  renderMenuCursorOverlay,
  type MenuConfirmPulse,
  type MenuCursorVisualState,
  type SpatialGestureVisualState,
} from './canvasRenderer';
import { getPianoTheme } from './themes';

const KEY_HIGHLIGHT_DURATION_MS = 240;
const FINGER_PULSE_DURATION_MS = 200;
const MENU_CONFIRM_PULSE_MS = 350;
const MENU_GEOMETRY_CACHE_TTL_MS = 250;
const FPS_EMA_ALPHA = 0.15;
const FPS_REPORT_INTERVAL_MS = 1000;

export interface AirPianoLoopDeps {
  handTracker?: HandTracker;
  touchDetector?: TouchDetector;
  spatialGestureDetector?: SpatialGestureDetector;
  menuGestureController?: MenuGestureController;
  chordDetector?: ChordDetector;
  audioEngine?: AudioEngine;
  midiController?: MidiController;
  mediaRecorder?: LocalMediaRecorder;
  onFpsChange?: (fps: number | null) => void;
}

interface MenuDomGeometry {
  targets: MenuTargetRect[];
  menuBounds: MenuBoundsRect | null;
  elementsById: Map<string, HTMLElement>;
}

function pruneExpiredTimestamps(map: Map<string, number>, nowMs: number): void {
  for (const [key, expiresAt] of map.entries()) {
    if (expiresAt <= nowMs) {
      map.delete(key);
    }
  }
}

function boxesEqual(a: PianoBox | null, b: PianoBox | null): boolean {
  if (!a || !b) {
    return false;
  }
  return a.cx === b.cx && a.cy === b.cy && a.w === b.w && a.h === b.h;
}

function chordsEqual(a: DetectedChord, b: DetectedChord): boolean {
  if (a.symbol !== b.symbol || a.notes.length !== b.notes.length) {
    return false;
  }
  for (let i = 0; i < a.notes.length; i += 1) {
    if (a.notes[i] !== b.notes[i]) {
      return false;
    }
  }
  return true;
}

function syncCanvasResolution(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
): { cssWidth: number; cssHeight: number } {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssWidth = Math.max(1, canvas.clientWidth);
  const cssHeight = Math.max(1, canvas.clientHeight);
  const targetWidth = Math.round(cssWidth * dpr);
  const targetHeight = Math.round(cssHeight * dpr);

  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  return { cssWidth, cssHeight };
}

function collectMenuDomGeometry(): MenuDomGeometry {
  const targets: MenuTargetRect[] = [];
  const elementsById = new Map<string, HTMLElement>();

  if (typeof document === 'undefined') {
    return { targets, menuBounds: null, elementsById };
  }

  const menuContainer = document.querySelector<HTMLElement>('[data-gesture-menu]');
  let menuBounds: MenuBoundsRect | null = null;
  if (menuContainer) {
    const rect = menuContainer.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      menuBounds = {
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
      };
    }
  }

  const nodes = document.querySelectorAll<HTMLElement>('[data-gesture-id]');
  for (const element of nodes) {
    const id = element.dataset.gestureId;
    if (!id) {
      continue;
    }

    if (element instanceof HTMLButtonElement && element.disabled) {
      continue;
    }
    if (element.getAttribute('aria-disabled') === 'true') {
      continue;
    }

    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      continue;
    }

    targets.push({
      id,
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    });
    elementsById.set(id, element);
  }

  return { targets, menuBounds, elementsById };
}

export class AirPianoLoop {
  private readonly handTracker: HandTracker;
  private readonly touchDetector: TouchDetector;
  private readonly spatialGestureDetector: SpatialGestureDetector;
  private readonly menuGestureController: MenuGestureController;
  private readonly chordDetector: ChordDetector;
  private readonly audioEngine: AudioEngine;
  private readonly midiController: MidiController;
  private readonly mediaRecorder: LocalMediaRecorder;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private cursorCanvas: HTMLCanvasElement | null = null;
  private cursorCtx: CanvasRenderingContext2D | null = null;
  private recordingCanvas: HTMLCanvasElement | null = null;
  private recordingCtx: CanvasRenderingContext2D | null = null;
  private isVideoRecording = false;
  private lastRecordingDrawMs = Number.NEGATIVE_INFINITY;
  private rafId: number | null = null;
  private running = false;
  private lifecycleToken = 0;
  private unsubscribeMidiOutputs: (() => void) | null = null;
  private lastSyncedMidiOutputId: string | null = null;
  private fpsListener: ((fps: number | null) => void) | null = null;

  private cachedMenuDom: MenuDomGeometry = {
    targets: [],
    menuBounds: null,
    elementsById: new Map(),
  };
  private cachedCanvasRect: DOMRect | null = null;
  private cachedOverlayRect: DOMRect | null = null;
  private menuDomDirty = true;
  private lastMenuDomRefreshMs = Number.NEGATIVE_INFINITY;
  private layoutObserver: MutationObserver | null = null;
  private resizeListenerAttached = false;

  private lastFrameMs: number | null = null;
  private lastFpsReportMs = Number.NEGATIVE_INFINITY;
  private smoothedFps = 0;
  private lastReportedFps: number | null = null;

  private activePianoBox: PianoBox = { ...DEFAULT_PIANO_BOX };
  private lastStorePianoBox: PianoBox | null = null;
  private lastLayoutBox: PianoBox | null = null;
  private cachedKeys: PianoKey[] = [];
  private lastBaseOctave: number | null = null;
  private lastNumOctaves: NumOctaves | null = null;
  private lastInvertKeys: boolean | null = null;
  private lastMirrorCamera: boolean | null = null;
  private lastFlipCameraVertical: boolean | null = null;
  private lastTouchMode: TouchMode | null = null;
  private lastLayoutLocked: boolean | null = null;

  private cachedScaleInfo: ScaleChromaInfo = getScaleChromaSet('C', 'off');
  private lastScaleRoot: ScaleRoot | null = null;
  private lastScaleType: ScaleType | null = null;
  private lastPublishedChord: DetectedChord = { symbol: null, notes: [] };

  private lastProjectedHands: HandLandmarksInput[] = [];
  private lastFingers: FingerSnapshot[] = [];
  private lastSpatialGesture: SpatialGestureVisualState | null = null;
  private lastMenuCursor: MenuCursorVisualState | null = null;
  private menuConfirmPulse: MenuConfirmPulse | null = null;
  private readonly activeKeyUntil = new Map<string, number>();
  private readonly fingerPulseUntil = new Map<string, number>();

  constructor(deps: AirPianoLoopDeps = {}) {
    this.handTracker = deps.handTracker ?? new HandTracker();
    this.touchDetector = deps.touchDetector ?? new TouchDetector();
    this.spatialGestureDetector = deps.spatialGestureDetector ?? new SpatialGestureDetector();
    this.menuGestureController = deps.menuGestureController ?? new MenuGestureController();
    this.chordDetector = deps.chordDetector ?? new ChordDetector();
    this.audioEngine = deps.audioEngine ?? new AudioEngine();
    this.midiController = deps.midiController ?? new MidiController();
    this.mediaRecorder = deps.mediaRecorder ?? new LocalMediaRecorder();
    this.fpsListener = deps.onFpsChange ?? null;

    this.audioEngine.setStatusListener((status) => {
      usePianoStore.getState().setSamplerStatus(status);
    });
    usePianoStore.getState().setMidiSupported(this.midiController.isSupported());
  }

  async start(
    canvas: HTMLCanvasElement,
    cursorCanvas: HTMLCanvasElement | null = null,
  ): Promise<void> {
    this.stop();

    const token = ++this.lifecycleToken;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível inicializar o contexto 2D do Canvas.');
    }

    await this.audioEngine.unlock();
    if (token !== this.lifecycleToken) {
      this.audioEngine.dispose();
      return;
    }

    try {
      await this.handTracker.start();
    } catch (error) {
      this.audioEngine.dispose();
      throw error;
    }

    if (token !== this.lifecycleToken) {
      this.handTracker.dispose();
      this.audioEngine.dispose();
      return;
    }

    const store = usePianoStore.getState();
    store.setMidiSupported(this.midiController.isSupported());
    store.setRecordingState(false, null);

    this.unsubscribeMidiOutputs = this.midiController.onOutputsChange((outputs) => {
      usePianoStore.getState().setMidiOutputs(outputs);
    });
    this.midiController.selectOutput(store.selectedMidiOutputId);
    this.lastSyncedMidiOutputId = store.selectedMidiOutputId;

    const initialBox = store.pianoBox;
    this.activePianoBox = { ...initialBox };
    this.lastStorePianoBox = initialBox;
    this.chordDetector.reset();
    this.lastPublishedChord = { symbol: null, notes: [] };
    store.setDetectedChord(this.lastPublishedChord);

    this.canvas = canvas;
    this.ctx = ctx;
    this.cursorCanvas = cursorCanvas;
    this.cursorCtx = cursorCanvas ? cursorCanvas.getContext('2d') : null;
    this.attachLayoutCacheListeners(canvas);
    this.running = true;
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  setFpsListener(listener: ((fps: number | null) => void) | null): void {
    this.fpsListener = listener;
  }

  async connectMidi(): Promise<MidiOutputInfo[]> {
    const store = usePianoStore.getState();
    store.setMidiSupported(this.midiController.isSupported());
    if (!this.midiController.isSupported()) {
      return [];
    }

    const outputs = await this.midiController.connect();
    const connected = this.midiController.isConnected();
    store.setMidiConnected(connected);
    store.setMidiOutputs(outputs);

    const currentSelected = usePianoStore.getState().selectedMidiOutputId;
    if (connected && outputs.length > 0 && currentSelected === null && outputs[0]) {
      this.midiController.selectOutput(outputs[0].id);
      usePianoStore.getState().setSelectedMidiOutputId(outputs[0].id);
      this.lastSyncedMidiOutputId = outputs[0].id;
    } else {
      this.midiController.selectOutput(currentSelected);
      this.lastSyncedMidiOutputId = currentSelected;
    }

    return outputs;
  }

  isRecording(): boolean {
    return this.mediaRecorder.isRecording();
  }

  startRecording(mode?: RecordingMode): void {
    if (!this.running || !this.canvas) {
      throw new Error('Inicie a câmera e o áudio antes de gravar.');
    }

    const store = usePianoStore.getState();
    const targetMode = mode ?? store.recordingMode;
    const audioStream = this.audioEngine.getAudioStream();

    let captureSource: HTMLCanvasElement | null = null;
    if (targetMode === 'video') {
      captureSource = this.prepareRecordingCanvas() ?? this.canvas;
    }

    try {
      this.mediaRecorder.start({
        mode: targetMode,
        canvas: captureSource,
        audioStream,
        videoFps: DEFAULT_VIDEO_CAPTURE_FPS,
      });
    } catch (error) {
      this.releaseRecordingCanvas();
      throw error;
    }

    if (targetMode === 'video') {
      this.isVideoRecording = this.recordingCanvas !== null && this.recordingCtx !== null;
      this.lastRecordingDrawMs = typeof performance !== 'undefined' ? performance.now() : 0;
    }
    store.setRecordingState(true, Date.now());
  }

  async stopRecording(): Promise<RecordingResult | null> {
    if (!this.mediaRecorder.isRecording()) {
      this.releaseRecordingCanvas();
      usePianoStore.getState().setRecordingState(false, null);
      return null;
    }

    try {
      return await this.mediaRecorder.stop();
    } finally {
      this.releaseRecordingCanvas();
      usePianoStore.getState().setRecordingState(false, null);
    }
  }

  stop(): void {
    this.lifecycleToken += 1;
    this.running = false;

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.detachLayoutCacheListeners();
    this.cachedMenuDom = { targets: [], menuBounds: null, elementsById: new Map() };
    this.cachedCanvasRect = null;
    this.cachedOverlayRect = null;
    this.menuDomDirty = true;
    this.lastMenuDomRefreshMs = Number.NEGATIVE_INFINITY;

    this.lastFrameMs = null;
    this.lastFpsReportMs = Number.NEGATIVE_INFINITY;
    this.smoothedFps = 0;
    if (this.lastReportedFps !== null) {
      this.lastReportedFps = null;
      this.fpsListener?.(null);
    }

    this.releaseRecordingCanvas();
    this.mediaRecorder.dispose();
    this.unsubscribeMidiOutputs?.();
    this.unsubscribeMidiOutputs = null;
    this.midiController.dispose();
    this.lastSyncedMidiOutputId = null;

    const store = usePianoStore.getState();
    store.setRecordingState(false, null);
    store.setMidiConnected(false);
    store.setMidiOutputs([]);

    this.handTracker.dispose();
    this.audioEngine.dispose();
    this.touchDetector.reset();
    this.spatialGestureDetector.reset();
    this.menuGestureController.reset();
    this.chordDetector.reset();

    if (this.lastPublishedChord.symbol !== null || this.lastPublishedChord.notes.length > 0) {
      this.lastPublishedChord = { symbol: null, notes: [] };
      usePianoStore.getState().setDetectedChord(this.lastPublishedChord);
    }

    this.lastProjectedHands = [];
    this.lastFingers = [];
    this.lastSpatialGesture = null;
    this.lastMenuCursor = null;
    this.menuConfirmPulse = null;
    this.activeKeyUntil.clear();
    this.fingerPulseUntil.clear();
    this.activePianoBox = { ...DEFAULT_PIANO_BOX };
    this.lastStorePianoBox = null;
    this.lastLayoutBox = null;
    this.cachedKeys = [];
    this.lastBaseOctave = null;
    this.lastNumOctaves = null;
    this.lastInvertKeys = null;
    this.lastMirrorCamera = null;
    this.lastFlipCameraVertical = null;
    this.lastTouchMode = null;
    this.lastLayoutLocked = null;
    this.lastScaleRoot = null;
    this.lastScaleType = null;
    this.cachedScaleInfo = getScaleChromaSet('C', 'off');

    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.clientWidth, this.canvas.clientHeight);
    }
    if (this.cursorCtx && this.cursorCanvas) {
      this.cursorCtx.clearRect(0, 0, this.cursorCanvas.clientWidth, this.cursorCanvas.clientHeight);
    }

    this.canvas = null;
    this.ctx = null;
    this.cursorCanvas = null;
    this.cursorCtx = null;
  }

  private prepareRecordingCanvas(): HTMLCanvasElement | null {
    if (!this.canvas || typeof document === 'undefined') {
      return this.canvas;
    }

    const sourceWidth = this.canvas.width > 0 ? this.canvas.width : this.canvas.clientWidth;
    const sourceHeight = this.canvas.height > 0 ? this.canvas.height : this.canvas.clientHeight;
    const { width, height } = computeRecordingDimensions(
      sourceWidth,
      sourceHeight,
      DEFAULT_MAX_RECORDING_WIDTH,
      DEFAULT_MAX_RECORDING_HEIGHT,
    );

    if (width <= 0 || height <= 0) {
      return this.canvas;
    }

    const recordingCanvas = document.createElement('canvas');
    recordingCanvas.width = width;
    recordingCanvas.height = height;
    const recordingCtx =
      recordingCanvas.getContext('2d', { alpha: false }) ?? recordingCanvas.getContext('2d');
    if (!recordingCtx) {
      recordingCanvas.width = 0;
      recordingCanvas.height = 0;
      return this.canvas;
    }

    recordingCtx.drawImage(this.canvas, 0, 0, width, height);
    this.recordingCanvas = recordingCanvas;
    this.recordingCtx = recordingCtx;
    return recordingCanvas;
  }

  private releaseRecordingCanvas(): void {
    this.isVideoRecording = false;
    this.lastRecordingDrawMs = Number.NEGATIVE_INFINITY;
    if (this.recordingCanvas) {
      this.recordingCanvas.width = 0;
      this.recordingCanvas.height = 0;
      this.recordingCanvas = null;
    }
    this.recordingCtx = null;
  }

  private ensureLayoutUpToDate(config: PianoConfig): void {
    if (
      boxesEqual(this.activePianoBox, this.lastLayoutBox) &&
      config.baseOctave === this.lastBaseOctave &&
      config.numOctaves === this.lastNumOctaves &&
      config.invertKeys === this.lastInvertKeys
    ) {
      return;
    }

    this.cachedKeys = buildKeyboardLayout(this.activePianoBox, {
      baseOctave: config.baseOctave,
      numOctaves: config.numOctaves,
      invertKeys: config.invertKeys,
    });
    this.lastLayoutBox = { ...this.activePianoBox };
    this.lastBaseOctave = config.baseOctave;
    this.lastNumOctaves = config.numOctaves;
    this.lastInvertKeys = config.invertKeys;
  }

  private ensureScaleUpToDate(config: PianoConfig): void {
    if (config.scaleRoot === this.lastScaleRoot && config.scaleType === this.lastScaleType) {
      return;
    }

    this.cachedScaleInfo = getScaleChromaSet(config.scaleRoot, config.scaleType);
    this.lastScaleRoot = config.scaleRoot;
    this.lastScaleType = config.scaleType;
  }

  private readonly handleLayoutInvalidation = (): void => {
    this.menuDomDirty = true;
  };

  private attachLayoutCacheListeners(canvas: HTMLCanvasElement): void {
    this.detachLayoutCacheListeners();
    this.menuDomDirty = true;
    this.lastMenuDomRefreshMs = Number.NEGATIVE_INFINITY;

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.handleLayoutInvalidation);
      this.resizeListenerAttached = true;
    }

    if (typeof MutationObserver !== 'undefined') {
      const observeRoot =
        canvas.parentElement ?? (typeof document !== 'undefined' ? document.body : null);
      if (observeRoot) {
        this.layoutObserver = new MutationObserver(this.handleLayoutInvalidation);
        this.layoutObserver.observe(observeRoot, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['disabled', 'aria-disabled', 'data-gesture-id', 'data-gesture-menu'],
        });
      }
    }
  }

  private detachLayoutCacheListeners(): void {
    if (this.resizeListenerAttached && typeof window !== 'undefined') {
      window.removeEventListener('resize', this.handleLayoutInvalidation);
      this.resizeListenerAttached = false;
    }

    if (this.layoutObserver) {
      this.layoutObserver.disconnect();
      this.layoutObserver = null;
    }
  }

  private getMenuLayoutSnapshot(nowMs: number): {
    canvasRect: DOMRect;
    overlayRect: DOMRect;
    menuDom: MenuDomGeometry;
  } | null {
    if (!this.canvas) {
      return null;
    }

    if (
      this.menuDomDirty ||
      !this.cachedCanvasRect ||
      nowMs - this.lastMenuDomRefreshMs >= MENU_GEOMETRY_CACHE_TTL_MS
    ) {
      const canvasRect = this.canvas.getBoundingClientRect();
      const overlayRect = this.cursorCanvas
        ? this.cursorCanvas.getBoundingClientRect()
        : canvasRect;
      this.cachedCanvasRect = canvasRect;
      this.cachedOverlayRect = overlayRect;
      this.cachedMenuDom = collectMenuDomGeometry();
      this.lastMenuDomRefreshMs = nowMs;
      this.menuDomDirty = false;
    }

    return {
      canvasRect: this.cachedCanvasRect,
      overlayRect: this.cachedOverlayRect ?? this.cachedCanvasRect,
      menuDom: this.cachedMenuDom,
    };
  }

  private updateFpsMetrics(nowMs: number): void {
    if (this.lastFrameMs !== null) {
      const dtMs = nowMs - this.lastFrameMs;
      if (dtMs > 0 && dtMs < 1000) {
        const instantFps = 1000 / dtMs;
        this.smoothedFps =
          this.smoothedFps === 0
            ? instantFps
            : this.smoothedFps * (1 - FPS_EMA_ALPHA) + instantFps * FPS_EMA_ALPHA;

        if (nowMs - this.lastFpsReportMs >= FPS_REPORT_INTERVAL_MS) {
          this.lastFpsReportMs = nowMs;
          const rounded = Math.max(1, Math.round(this.smoothedFps));
          if (rounded !== this.lastReportedFps) {
            this.lastReportedFps = rounded;
            this.fpsListener?.(rounded);
          }
        }
      }
    } else {
      this.lastFpsReportMs = nowMs;
    }

    this.lastFrameMs = nowMs;
  }

  private readonly tick = (nowMs: number): void => {
    if (!this.running || !this.canvas || !this.ctx) {
      return;
    }

    this.updateFpsMetrics(nowMs);

    const { cssWidth, cssHeight } = syncCanvasResolution(this.canvas, this.ctx);
    const cursorSurface =
      this.cursorCanvas && this.cursorCtx
        ? syncCanvasResolution(this.cursorCanvas, this.cursorCtx)
        : null;

    const config = usePianoStore.getState();
    const theme = getPianoTheme(config.theme);

    const orientationChanged =
      (this.lastMirrorCamera !== null && config.mirrorCamera !== this.lastMirrorCamera) ||
      (this.lastFlipCameraVertical !== null &&
        config.flipCameraVertical !== this.lastFlipCameraVertical);
    const touchModeChanged = this.lastTouchMode !== null && config.touchMode !== this.lastTouchMode;
    this.lastMirrorCamera = config.mirrorCamera;
    this.lastFlipCameraVertical = config.flipCameraVertical;
    this.lastTouchMode = config.touchMode;

    if (orientationChanged) {
      this.touchDetector.reset();
      this.spatialGestureDetector.reset();
      this.menuGestureController.reset();
      this.lastProjectedHands = [];
      this.lastFingers = [];
      this.lastSpatialGesture = null;
      this.lastMenuCursor = null;
    } else if (touchModeChanged) {
      this.touchDetector.reset();
      this.lastFingers = [];
    }

    if (config.layoutLocked && this.lastLayoutLocked === false) {
      this.spatialGestureDetector.reset();
      this.lastSpatialGesture = null;
    }
    this.lastLayoutLocked = config.layoutLocked;

    if (config.pianoBox !== this.lastStorePianoBox) {
      this.activePianoBox = { ...config.pianoBox };
      this.lastStorePianoBox = config.pianoBox;
      this.spatialGestureDetector.reset();
      this.lastSpatialGesture = null;
    }

    if (config.selectedMidiOutputId !== this.lastSyncedMidiOutputId) {
      this.midiController.selectOutput(config.selectedMidiOutputId);
      this.lastSyncedMidiOutputId = config.selectedMidiOutputId;
    }

    this.audioEngine.syncConfig({
      preset: config.preset,
      reverbOn: config.reverbOn,
      reverbWet: config.reverbWet,
      muteLocalAudio: config.muteLocalAudio,
    });

    this.ensureLayoutUpToDate(config);
    this.ensureScaleUpToDate(config);

    const video = this.handTracker.getVideoElement();
    const projection = computeCoverProjection(
      video?.videoWidth ?? cssWidth,
      video?.videoHeight ?? cssHeight,
      cssWidth,
      cssHeight,
    );

    const detectedHands = this.handTracker.detect(nowMs);
    if (detectedHands !== null) {
      const projectedHands: HandLandmarksInput[] = detectedHands.map((hand) => ({
        id: hand.id,
        landmarks: hand.landmarks.map((point) => {
          const projected = projectLandmarkToCanvasNormalized(
            point.x,
            point.y,
            config.mirrorCamera,
            projection,
            config.flipCameraVertical,
          );
          return {
            x: projected.x,
            y: projected.y,
            z: point.z,
          };
        }),
      }));

      this.lastProjectedHands = projectedHands;

      let spatialSuppressTouch = false;
      if (config.layoutLocked) {
        this.spatialGestureDetector.reset();
        this.lastSpatialGesture = null;
      } else {
        const spatialResult = this.spatialGestureDetector.update(
          projectedHands,
          this.activePianoBox,
          nowMs,
        );

        if (spatialResult.nextBox) {
          this.activePianoBox = spatialResult.nextBox;
        }

        if (spatialResult.committedBox) {
          usePianoStore.getState().setPianoBox(spatialResult.committedBox);
          const storedBox = usePianoStore.getState().pianoBox;
          this.lastStorePianoBox = storedBox;
          this.activePianoBox = { ...storedBox };
        }

        this.lastSpatialGesture = {
          doublePinch: spatialResult.doublePinch,
        };
        spatialSuppressTouch = spatialResult.suppressTouch;
      }

      this.ensureLayoutUpToDate(config);
      this.ensureScaleUpToDate(config);

      const menuEnabled = config.menuGestureEnabled && !spatialSuppressTouch;
      const layoutSnapshot = menuEnabled ? this.getMenuLayoutSnapshot(nowMs) : null;
      const menuDom = layoutSnapshot
        ? layoutSnapshot.menuDom
        : { targets: [], menuBounds: null, elementsById: new Map<string, HTMLElement>() };

      const viewportHands: HandLandmarksInput[] =
        menuEnabled && layoutSnapshot
          ? projectedHands.map((hand) => ({
              id: hand.id,
              landmarks: hand.landmarks.map((point) => {
                const viewportPoint = projectNormalizedToViewport(
                  point.x,
                  point.y,
                  layoutSnapshot.canvasRect,
                );
                return {
                  x: viewportPoint.x,
                  y: viewportPoint.y,
                  z: point.z,
                };
              }),
            }))
          : [];

      const menuResult = this.menuGestureController.update({
        hands: viewportHands,
        targets: menuDom.targets,
        menuBounds: menuDom.menuBounds,
        timestampMs: nowMs,
        enabled: config.menuGestureEnabled,
        spatialGestureActive: spatialSuppressTouch,
      });

      if (menuResult.isOverMenu && menuResult.cursor && layoutSnapshot) {
        const localX = menuResult.cursor.x - layoutSnapshot.overlayRect.left;
        const localY = menuResult.cursor.y - layoutSnapshot.overlayRect.top;

        this.lastMenuCursor = {
          x: localX,
          y: localY,
          progress: menuResult.progress,
          activeTargetId: menuResult.activeTargetId,
        };

        if (menuResult.triggeredTargetId) {
          this.menuConfirmPulse = {
            x: localX,
            y: localY,
            startedAtMs: nowMs,
            expiresAtMs: nowMs + MENU_CONFIRM_PULSE_MS,
          };
          const targetElement = menuDom.elementsById.get(menuResult.triggeredTargetId);
          targetElement?.click();
          this.menuDomDirty = true;
        }
      } else {
        this.lastMenuCursor = null;
      }

      const suppressTouch = spatialSuppressTouch || menuResult.suppressTouch;
      if (suppressTouch) {
        this.touchDetector.reset();
        this.lastFingers = [];
      } else {
        const touchResult = this.touchDetector.update(
          projectedHands,
          this.cachedKeys,
          nowMs,
          config.touchSensitivity,
          config.touchMode,
        );
        this.lastFingers = touchResult.fingers;

        for (const event of touchResult.events) {
          this.audioEngine.triggerNote(event.note);
          if (config.selectedMidiOutputId !== null) {
            this.midiController.sendNote(event.note);
          }
          this.chordDetector.recordNote(event.note, nowMs);
          this.activeKeyUntil.set(event.note, nowMs + KEY_HIGHLIGHT_DURATION_MS);
          this.fingerPulseUntil.set(event.fingerId, nowMs + FINGER_PULSE_DURATION_MS);
        }
      }
    }

    const evaluatedChord = this.chordDetector.evaluate(nowMs);
    if (!chordsEqual(evaluatedChord, this.lastPublishedChord)) {
      this.lastPublishedChord = evaluatedChord;
      usePianoStore.getState().setDetectedChord(evaluatedChord);
    }

    if (this.menuConfirmPulse && nowMs >= this.menuConfirmPulse.expiresAtMs) {
      this.menuConfirmPulse = null;
    }

    pruneExpiredTimestamps(this.activeKeyUntil, nowMs);
    pruneExpiredTimestamps(this.fingerPulseUntil, nowMs);

    renderFrame(this.ctx, {
      width: cssWidth,
      height: cssHeight,
      video,
      mirrorCamera: config.mirrorCamera,
      flipCameraVertical: config.flipCameraVertical,
      projection,
      pianoBox: this.activePianoBox,
      keys: this.cachedKeys,
      hands: this.lastProjectedHands,
      showHandSkeleton: config.showHandSkeleton,
      touchMode: config.touchMode,
      touchSensitivity: config.touchSensitivity,
      fingers: this.lastFingers,
      activeKeyUntil: this.activeKeyUntil,
      fingerPulseUntil: this.fingerPulseUntil,
      spatialGesture: this.lastSpatialGesture,
      menuCursor: this.cursorCtx ? null : this.lastMenuCursor,
      menuConfirmPulse: this.cursorCtx ? null : this.menuConfirmPulse,
      scaleInfo: this.cachedScaleInfo,
      theme,
      nowMs,
    });

    if (this.isVideoRecording && this.recordingCanvas && this.recordingCtx && this.canvas) {
      const minIntervalMs = 1000 / DEFAULT_VIDEO_CAPTURE_FPS - 2;
      if (nowMs - this.lastRecordingDrawMs >= minIntervalMs) {
        this.recordingCtx.drawImage(
          this.canvas,
          0,
          0,
          this.recordingCanvas.width,
          this.recordingCanvas.height,
        );
        this.lastRecordingDrawMs = nowMs;
      }
    }

    if (this.cursorCtx && cursorSurface) {
      renderMenuCursorOverlay(
        this.cursorCtx,
        cursorSurface.cssWidth,
        cursorSurface.cssHeight,
        this.lastMenuCursor,
        this.menuConfirmPulse,
        theme,
        nowMs,
      );
    }

    if (this.running) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };
}
