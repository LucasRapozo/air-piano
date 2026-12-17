export {
  HAND_SKELETON_CONNECTIONS,
  computeCoverProjection,
  normalizeCameraPoint,
  projectLandmarkToCanvasNormalized,
  projectNormalizedToViewport,
  renderFrame,
  renderMenuCursorOverlay,
  type CameraOrientation,
  type MenuConfirmPulse,
  type MenuCursorVisualState,
  type RenderFrameOptions,
  type SpatialGestureVisualState,
  type VideoProjection,
  type ViewportRectLike,
} from './canvasRenderer';
export {
  AirPianoLoop,
  RECORDING_VIDEO_INFERENCE_MIN_INTERVAL_MS,
  shouldRunHandInference,
  type AirPianoLoopDeps,
} from './realtimeLoop';
export { PIANO_THEMES, PIANO_THEME_LIST, getPianoTheme, type PianoThemePalette } from './themes';
