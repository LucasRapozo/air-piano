export interface OneEuroFilterOptions {
  minCutoff?: number;
  beta?: number;
  dCutoff?: number;
}

const DEFAULT_MIN_CUTOFF = 3.0;
const DEFAULT_BETA = 6.0;
const DEFAULT_D_CUTOFF = 1.0;

function smoothingAlpha(cutoffHz: number, dtSeconds: number): number {
  const safeCutoff = Math.max(1e-4, cutoffHz);
  const tau = 1 / (2 * Math.PI * safeCutoff);
  return dtSeconds / (dtSeconds + tau);
}

/**
 * Temporal low-pass filter with adaptive cutoff based on signal speed.
 * Uses identical response characteristics across landmarks so rigid hand translation
 * cancels out cleanly when computing relative fingertip-to-wrist velocities.
 */
export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;

  private prevRaw: number | null = null;
  private prevFiltered: number | null = null;
  private prevDeriv = 0;

  constructor(options: OneEuroFilterOptions = {}) {
    this.minCutoff = options.minCutoff ?? DEFAULT_MIN_CUTOFF;
    this.beta = options.beta ?? DEFAULT_BETA;
    this.dCutoff = options.dCutoff ?? DEFAULT_D_CUTOFF;
  }

  filter(value: number, dtSeconds: number): number {
    if (!Number.isFinite(value)) {
      return this.prevFiltered ?? 0;
    }

    if (this.prevRaw === null || this.prevFiltered === null) {
      this.prevRaw = value;
      this.prevFiltered = value;
      this.prevDeriv = 0;
      return value;
    }

    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) {
      return this.prevFiltered;
    }

    const rawDeriv = (value - this.prevRaw) / dtSeconds;
    const alphaD = smoothingAlpha(this.dCutoff, dtSeconds);
    const filteredDeriv = this.prevDeriv + alphaD * (rawDeriv - this.prevDeriv);

    const cutoff = this.minCutoff + this.beta * Math.abs(filteredDeriv);
    const alphaX = smoothingAlpha(cutoff, dtSeconds);
    const filteredValue = this.prevFiltered + alphaX * (value - this.prevFiltered);

    this.prevRaw = value;
    this.prevFiltered = filteredValue;
    this.prevDeriv = filteredDeriv;

    return filteredValue;
  }

  reset(): void {
    this.prevRaw = null;
    this.prevFiltered = null;
    this.prevDeriv = 0;
  }
}

export class Point2DFilter {
  private readonly xFilter: OneEuroFilter;
  private readonly yFilter: OneEuroFilter;

  constructor(options: OneEuroFilterOptions = {}) {
    this.xFilter = new OneEuroFilter(options);
    this.yFilter = new OneEuroFilter(options);
  }

  filter(x: number, y: number, dtSeconds: number): { x: number; y: number } {
    return {
      x: this.xFilter.filter(x, dtSeconds),
      y: this.yFilter.filter(y, dtSeconds),
    };
  }

  reset(): void {
    this.xFilter.reset();
    this.yFilter.reset();
  }
}
