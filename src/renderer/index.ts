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
export { AirPianoLoop, type AirPianoLoopDeps } from './realtimeLoop';
export { PIANO_THEMES, PIANO_THEME_LIST, getPianoTheme, type PianoThemePalette } from './themes';
