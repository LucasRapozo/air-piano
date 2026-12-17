import type { PianoThemeId } from '@/store/usePianoStore';

export interface PianoThemePalette {
  readonly id: PianoThemeId;
  readonly label: string;
  readonly swatchHex: string;
  readonly whiteKeyRest: string;
  readonly whiteKeyActive: string;
  readonly whiteKeyBorderRest: string;
  readonly whiteKeyBorderActive: string;
  readonly whiteKeyLabelRest: string;
  readonly whiteKeyLabelActive: string;
  readonly blackKeyRest: string;
  readonly blackKeyActive: string;
  readonly blackKeyBorderRest: string;
  readonly blackKeyBorderActive: string;
  readonly scaleRootTint: string;
  readonly scaleRootBorder: string;
  readonly scaleRootDot: string;
  readonly scaleInScaleTint: string;
  readonly scaleInScaleDot: string;
  readonly fingerHover: string;
  readonly fingerPulse: string;
  readonly fingerPulseHalo: string;
  readonly overheadTriggerLine: string;
  readonly overheadRestingShade: string;
  readonly overheadFingerActive: string;
  readonly accentHex: string;
  readonly accentRgba: string;
  readonly accentSoftRgba: string;
  readonly confirmRgba: (alpha: number) => string;
  readonly confirmTextRgba: (alpha: number) => string;
}

export const PIANO_THEMES: Record<PianoThemeId, PianoThemePalette> = {
  ocean: {
    id: 'ocean',
    label: 'Ocean',
    swatchHex: '#38bdf8',
    whiteKeyRest: 'rgba(240, 249, 255, 0.45)',
    whiteKeyActive: 'rgba(56, 189, 248, 0.95)',
    whiteKeyBorderRest: 'rgba(15, 23, 42, 0.45)',
    whiteKeyBorderActive: 'rgba(125, 211, 252, 0.98)',
    whiteKeyLabelRest: 'rgba(15, 23, 42, 0.85)',
    whiteKeyLabelActive: 'rgba(15, 23, 42, 0.98)',
    blackKeyRest: 'rgba(15, 23, 42, 0.78)',
    blackKeyActive: 'rgba(14, 165, 233, 0.95)',
    blackKeyBorderRest: 'rgba(186, 230, 253, 0.3)',
    blackKeyBorderActive: 'rgba(125, 211, 252, 0.98)',
    scaleRootTint: 'rgba(14, 165, 233, 0.24)',
    scaleRootBorder: 'rgba(56, 189, 248, 0.9)',
    scaleRootDot: '#0ea5e9',
    scaleInScaleTint: 'rgba(56, 189, 248, 0.1)',
    scaleInScaleDot: 'rgba(56, 189, 248, 0.78)',
    fingerHover: '#7dd3fc',
    fingerPulse: '#38bdf8',
    fingerPulseHalo: 'rgba(56, 189, 248, 0.35)',
    overheadTriggerLine: 'rgba(125, 211, 252, 0.85)',
    overheadRestingShade: 'rgba(14, 165, 233, 0.12)',
    overheadFingerActive: '#38bdf8',
    accentHex: '#38bdf8',
    accentRgba: 'rgba(56, 189, 248, 0.92)',
    accentSoftRgba: 'rgba(125, 211, 252, 0.85)',
    confirmRgba: (alpha) => `rgba(52, 211, 153, ${alpha.toFixed(3)})`,
    confirmTextRgba: (alpha) => `rgba(167, 243, 208, ${alpha.toFixed(3)})`,
  },
  amber: {
    id: 'amber',
    label: 'Amber',
    swatchHex: '#f59e0b',
    whiteKeyRest: 'rgba(255, 251, 235, 0.45)',
    whiteKeyActive: 'rgba(251, 191, 36, 0.95)',
    whiteKeyBorderRest: 'rgba(28, 25, 23, 0.45)',
    whiteKeyBorderActive: 'rgba(253, 224, 71, 0.98)',
    whiteKeyLabelRest: 'rgba(28, 25, 23, 0.85)',
    whiteKeyLabelActive: 'rgba(28, 25, 23, 0.98)',
    blackKeyRest: 'rgba(28, 25, 23, 0.78)',
    blackKeyActive: 'rgba(245, 158, 11, 0.95)',
    blackKeyBorderRest: 'rgba(253, 230, 138, 0.32)',
    blackKeyBorderActive: 'rgba(253, 224, 71, 0.98)',
    scaleRootTint: 'rgba(245, 158, 11, 0.24)',
    scaleRootBorder: 'rgba(251, 191, 36, 0.9)',
    scaleRootDot: '#f59e0b',
    scaleInScaleTint: 'rgba(251, 191, 36, 0.1)',
    scaleInScaleDot: 'rgba(251, 191, 36, 0.8)',
    fingerHover: '#fcd34d',
    fingerPulse: '#f59e0b',
    fingerPulseHalo: 'rgba(245, 158, 11, 0.35)',
    overheadTriggerLine: 'rgba(252, 211, 77, 0.85)',
    overheadRestingShade: 'rgba(245, 158, 11, 0.12)',
    overheadFingerActive: '#f59e0b',
    accentHex: '#f59e0b',
    accentRgba: 'rgba(245, 158, 11, 0.92)',
    accentSoftRgba: 'rgba(252, 211, 77, 0.85)',
    confirmRgba: (alpha) => `rgba(52, 211, 153, ${alpha.toFixed(3)})`,
    confirmTextRgba: (alpha) => `rgba(167, 243, 208, ${alpha.toFixed(3)})`,
  },
  violet: {
    id: 'violet',
    label: 'Violet',
    swatchHex: '#a855f7',
    whiteKeyRest: 'rgba(250, 245, 255, 0.45)',
    whiteKeyActive: 'rgba(192, 132, 252, 0.95)',
    whiteKeyBorderRest: 'rgba(24, 24, 27, 0.45)',
    whiteKeyBorderActive: 'rgba(233, 213, 255, 0.98)',
    whiteKeyLabelRest: 'rgba(24, 24, 27, 0.85)',
    whiteKeyLabelActive: 'rgba(24, 24, 27, 0.98)',
    blackKeyRest: 'rgba(24, 16, 40, 0.78)',
    blackKeyActive: 'rgba(168, 85, 247, 0.95)',
    blackKeyBorderRest: 'rgba(221, 214, 254, 0.32)',
    blackKeyBorderActive: 'rgba(233, 213, 255, 0.98)',
    scaleRootTint: 'rgba(168, 85, 247, 0.24)',
    scaleRootBorder: 'rgba(192, 132, 252, 0.9)',
    scaleRootDot: '#a855f7',
    scaleInScaleTint: 'rgba(192, 132, 252, 0.1)',
    scaleInScaleDot: 'rgba(192, 132, 252, 0.8)',
    fingerHover: '#d8b4fe',
    fingerPulse: '#a855f7',
    fingerPulseHalo: 'rgba(168, 85, 247, 0.35)',
    overheadTriggerLine: 'rgba(216, 180, 254, 0.85)',
    overheadRestingShade: 'rgba(168, 85, 247, 0.12)',
    overheadFingerActive: '#a855f7',
    accentHex: '#a855f7',
    accentRgba: 'rgba(168, 85, 247, 0.92)',
    accentSoftRgba: 'rgba(216, 180, 254, 0.85)',
    confirmRgba: (alpha) => `rgba(52, 211, 153, ${alpha.toFixed(3)})`,
    confirmTextRgba: (alpha) => `rgba(167, 243, 208, ${alpha.toFixed(3)})`,
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald',
    swatchHex: '#10b981',
    whiteKeyRest: 'rgba(236, 253, 245, 0.45)',
    whiteKeyActive: 'rgba(52, 211, 153, 0.95)',
    whiteKeyBorderRest: 'rgba(15, 23, 42, 0.45)',
    whiteKeyBorderActive: 'rgba(167, 243, 208, 0.98)',
    whiteKeyLabelRest: 'rgba(15, 23, 42, 0.85)',
    whiteKeyLabelActive: 'rgba(15, 23, 42, 0.98)',
    blackKeyRest: 'rgba(6, 32, 26, 0.78)',
    blackKeyActive: 'rgba(16, 185, 129, 0.95)',
    blackKeyBorderRest: 'rgba(167, 243, 208, 0.3)',
    blackKeyBorderActive: 'rgba(167, 243, 208, 0.98)',
    scaleRootTint: 'rgba(16, 185, 129, 0.24)',
    scaleRootBorder: 'rgba(52, 211, 153, 0.9)',
    scaleRootDot: '#10b981',
    scaleInScaleTint: 'rgba(52, 211, 153, 0.1)',
    scaleInScaleDot: 'rgba(52, 211, 153, 0.8)',
    fingerHover: '#6ee7b7',
    fingerPulse: '#10b981',
    fingerPulseHalo: 'rgba(16, 185, 129, 0.35)',
    overheadTriggerLine: 'rgba(110, 231, 183, 0.85)',
    overheadRestingShade: 'rgba(16, 185, 129, 0.12)',
    overheadFingerActive: '#10b981',
    accentHex: '#10b981',
    accentRgba: 'rgba(16, 185, 129, 0.92)',
    accentSoftRgba: 'rgba(110, 231, 183, 0.85)',
    confirmRgba: (alpha) => `rgba(56, 189, 248, ${alpha.toFixed(3)})`,
    confirmTextRgba: (alpha) => `rgba(186, 230, 253, ${alpha.toFixed(3)})`,
  },
};

export const PIANO_THEME_LIST: readonly PianoThemePalette[] = [
  PIANO_THEMES.ocean,
  PIANO_THEMES.amber,
  PIANO_THEMES.violet,
  PIANO_THEMES.emerald,
];

export function getPianoTheme(id: PianoThemeId): PianoThemePalette {
  return PIANO_THEMES[id];
}
