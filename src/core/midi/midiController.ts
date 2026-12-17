export const MIDI_NOTE_ON = 0x90;
export const MIDI_NOTE_OFF = 0x80;
export const DEFAULT_MIDI_VELOCITY = 100;
export const DEFAULT_MIDI_NOTE_DURATION_MS = 320;

const NOTE_BASE_SEMITONES: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const NOTE_PATTERN = /^([A-Ga-g])([#b]?)(-?\d+)$/;

export interface MidiOutputInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: 'connected' | 'disconnected';
}

export interface MidiPortLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state?: 'connected' | 'disconnected' | string;
  send: (data: number[] | Uint8Array, timestamp?: number) => void;
}

export interface MidiAccessLike {
  outputs: {
    values(): Iterable<MidiPortLike>;
  };
  onstatechange: ((event: unknown) => void) | null;
}

export type RequestMidiAccessFn = (options?: { sysex?: boolean }) => Promise<MidiAccessLike>;

export interface MidiControllerOptions {
  requestMIDIAccess?: RequestMidiAccessFn | null;
  velocity?: number;
  defaultNoteDurationMs?: number;
}

interface ActiveNoteEntry {
  output: MidiPortLike;
  midiNote: number;
  timerId: ReturnType<typeof setTimeout>;
}

export function noteNameToMidi(note: string): number | null {
  const match = NOTE_PATTERN.exec(note.trim());
  if (!match) {
    return null;
  }

  const [, rawLetter, accidental, rawOctave] = match;
  if (!rawLetter || rawOctave === undefined) {
    return null;
  }

  const baseSemitone = NOTE_BASE_SEMITONES[rawLetter.toUpperCase()];
  if (baseSemitone === undefined) {
    return null;
  }

  const octave = Number.parseInt(rawOctave, 10);
  if (!Number.isFinite(octave)) {
    return null;
  }

  const accidentalOffset = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0;
  const midiNumber = (octave + 1) * 12 + baseSemitone + accidentalOffset;

  if (midiNumber < 0 || midiNumber > 127) {
    return null;
  }

  return midiNumber;
}

function resolveNavigatorMidiRequester(): RequestMidiAccessFn | null {
  if (typeof globalThis.navigator === 'undefined') {
    return null;
  }
  const nav = globalThis.navigator;
  if (typeof nav.requestMIDIAccess !== 'function') {
    return null;
  }
  return (options) => nav.requestMIDIAccess(options) as unknown as Promise<MidiAccessLike>;
}

function normalizeOutputInfo(port: MidiPortLike): MidiOutputInfo {
  const rawName = typeof port.name === 'string' ? port.name.trim() : '';
  const rawManufacturer = typeof port.manufacturer === 'string' ? port.manufacturer.trim() : '';
  return {
    id: port.id,
    name: rawName.length > 0 ? rawName : 'MIDI Output',
    manufacturer: rawManufacturer,
    state: port.state === 'disconnected' ? 'disconnected' : 'connected',
  };
}

export class MidiController {
  private readonly customRequester: RequestMidiAccessFn | null | undefined;
  private readonly velocity: number;
  private readonly defaultNoteDurationMs: number;

  private midiAccess: MidiAccessLike | null = null;
  private selectedOutputId: string | null = null;
  private readonly activeNotes = new Map<string, ActiveNoteEntry>();
  private readonly outputsChangeListeners = new Set<(outputs: MidiOutputInfo[]) => void>();
  private lifecycleToken = 0;

  constructor(options: MidiControllerOptions = {}) {
    this.customRequester = options.requestMIDIAccess;
    const rawVelocity = options.velocity ?? DEFAULT_MIDI_VELOCITY;
    this.velocity = Number.isFinite(rawVelocity)
      ? Math.min(127, Math.max(1, Math.round(rawVelocity)))
      : DEFAULT_MIDI_VELOCITY;
    const rawDuration = options.defaultNoteDurationMs ?? DEFAULT_MIDI_NOTE_DURATION_MS;
    this.defaultNoteDurationMs = Number.isFinite(rawDuration)
      ? Math.max(10, rawDuration)
      : DEFAULT_MIDI_NOTE_DURATION_MS;
  }

  isSupported(): boolean {
    return this.getRequester() !== null;
  }

  isConnected(): boolean {
    return this.midiAccess !== null;
  }

  async connect(): Promise<MidiOutputInfo[]> {
    const requester = this.getRequester();
    if (!requester) {
      return [];
    }

    const token = ++this.lifecycleToken;
    try {
      const access = await requester({ sysex: false });
      if (token !== this.lifecycleToken) {
        return [];
      }

      if (this.midiAccess && this.midiAccess !== access) {
        this.midiAccess.onstatechange = null;
      }

      this.midiAccess = access;
      access.onstatechange = () => {
        this.handleStateChange();
      };

      const outputs = this.getOutputs();
      if (
        this.selectedOutputId !== null &&
        !outputs.some((output) => output.id === this.selectedOutputId)
      ) {
        this.flushActiveNotes();
        this.selectedOutputId = null;
      }
      this.notifyOutputsChange(outputs);
      return outputs;
    } catch {
      return [];
    }
  }

  getOutputs(): MidiOutputInfo[] {
    if (!this.midiAccess) {
      return [];
    }

    const outputs: MidiOutputInfo[] = [];
    for (const port of this.midiAccess.outputs.values()) {
      if (port.state === 'disconnected') {
        continue;
      }
      outputs.push(normalizeOutputInfo(port));
    }
    return outputs;
  }

  getSelectedOutputId(): string | null {
    return this.selectedOutputId;
  }

  selectOutput(id: string | null): boolean {
    if (id !== this.selectedOutputId) {
      this.flushActiveNotes();
    }

    if (id === null) {
      this.selectedOutputId = null;
      return true;
    }

    const matchingPort = this.findConnectedPortById(id);
    if (!matchingPort) {
      this.selectedOutputId = null;
      return false;
    }

    this.selectedOutputId = id;
    return true;
  }

  sendNote(note: string, durationMs = this.defaultNoteDurationMs): boolean {
    if (this.selectedOutputId === null) {
      return false;
    }

    const output = this.findConnectedPortById(this.selectedOutputId);
    if (!output) {
      return false;
    }

    const midiNote = noteNameToMidi(note);
    if (midiNote === null) {
      return false;
    }

    const effectiveDuration = Number.isFinite(durationMs)
      ? Math.max(10, durationMs)
      : this.defaultNoteDurationMs;
    const key = `${output.id}:${midiNote}`;
    const existing = this.activeNotes.get(key);
    if (existing) {
      globalThis.clearTimeout(existing.timerId);
      this.activeNotes.delete(key);
      this.safeSendNoteOff(existing.output, existing.midiNote);
    }

    try {
      output.send([MIDI_NOTE_ON, midiNote, this.velocity]);
    } catch {
      return false;
    }

    const timerId = globalThis.setTimeout(() => {
      this.activeNotes.delete(key);
      this.safeSendNoteOff(output, midiNote);
    }, effectiveDuration);

    this.activeNotes.set(key, { output, midiNote, timerId });
    return true;
  }

  onOutputsChange(callback: (outputs: MidiOutputInfo[]) => void): () => void {
    this.outputsChangeListeners.add(callback);
    return () => {
      this.outputsChangeListeners.delete(callback);
    };
  }

  dispose(): void {
    this.lifecycleToken += 1;
    this.flushActiveNotes();

    if (this.midiAccess) {
      this.midiAccess.onstatechange = null;
      this.midiAccess = null;
    }

    this.selectedOutputId = null;
    this.outputsChangeListeners.clear();
  }

  private getRequester(): RequestMidiAccessFn | null {
    if (this.customRequester !== undefined) {
      return this.customRequester;
    }
    return resolveNavigatorMidiRequester();
  }

  private findConnectedPortById(id: string): MidiPortLike | null {
    if (!this.midiAccess) {
      return null;
    }
    for (const port of this.midiAccess.outputs.values()) {
      if (port.id === id && port.state !== 'disconnected') {
        return port;
      }
    }
    return null;
  }

  private handleStateChange(): void {
    const outputs = this.getOutputs();
    if (
      this.selectedOutputId !== null &&
      !outputs.some((output) => output.id === this.selectedOutputId)
    ) {
      this.flushActiveNotes();
      this.selectedOutputId = null;
    }
    this.notifyOutputsChange(outputs);
  }

  private notifyOutputsChange(outputs: MidiOutputInfo[]): void {
    for (const listener of this.outputsChangeListeners) {
      listener([...outputs]);
    }
  }

  private flushActiveNotes(): void {
    for (const entry of this.activeNotes.values()) {
      globalThis.clearTimeout(entry.timerId);
      this.safeSendNoteOff(entry.output, entry.midiNote);
    }
    this.activeNotes.clear();
  }

  private safeSendNoteOff(output: MidiPortLike, midiNote: number): void {
    try {
      output.send([MIDI_NOTE_OFF, midiNote, 0]);
    } catch {
      // Ignore send failures on unplugged devices
    }
  }
}
