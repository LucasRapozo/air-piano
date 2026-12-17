import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MIDI_NOTE_DURATION_MS,
  DEFAULT_MIDI_VELOCITY,
  MIDI_NOTE_OFF,
  MIDI_NOTE_ON,
  MidiController,
  noteNameToMidi,
  type MidiAccessLike,
  type MidiOutputInfo,
  type MidiPortLike,
  type RequestMidiAccessFn,
} from '@/core/midi';

type MidiSendFn = (data: number[] | Uint8Array, timestamp?: number) => void;

interface MockPort extends MidiPortLike {
  send: ReturnType<typeof vi.fn<MidiSendFn>>;
}

function createMockMidiEnvironment(initialPorts: MockPort[] = []): {
  access: MidiAccessLike;
  ports: Map<string, MockPort>;
  requestMIDIAccess: ReturnType<typeof vi.fn<RequestMidiAccessFn>>;
} {
  const ports = new Map<string, MockPort>(initialPorts.map((port) => [port.id, port]));
  const access: MidiAccessLike = {
    outputs: {
      values: () => ports.values(),
    },
    onstatechange: null,
  };
  const requestMIDIAccess = vi.fn<RequestMidiAccessFn>(async () => access);
  return { access, ports, requestMIDIAccess };
}

function createMockPort(
  id: string,
  name = 'Virtual Synth',
  state: 'connected' | 'disconnected' = 'connected',
): MockPort {
  return {
    id,
    name,
    manufacturer: 'Air Piano Tests',
    state,
    send: vi.fn<MidiSendFn>(),
  };
}

describe('noteNameToMidi', () => {
  it('converts scientific pitch names accurately and rejects invalid inputs', () => {
    expect(noteNameToMidi('C4')).toBe(60);
    expect(noteNameToMidi('A4')).toBe(69);
    expect(noteNameToMidi('F#3')).toBe(54);
    expect(noteNameToMidi('C1')).toBe(24);
    expect(noteNameToMidi('Bb3')).toBe(58);
    expect(noteNameToMidi('C-1')).toBe(0);
    expect(noteNameToMidi('G9')).toBe(127);

    expect(noteNameToMidi('G#9')).toBeNull();
    expect(noteNameToMidi('C-2')).toBeNull();
    expect(noteNameToMidi('H4')).toBeNull();
    expect(noteNameToMidi('C')).toBeNull();
    expect(noteNameToMidi('')).toBeNull();
  });
});

describe('MidiController', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('connects, selects an output, and schedules Note On / Note Off messages with fake timers', async () => {
    vi.useFakeTimers();

    const portA = createMockPort('out-1', 'IAC Driver Bus 1');
    const portB = createMockPort('out-2', 'Hardware Synth');
    const { requestMIDIAccess } = createMockMidiEnvironment([portA, portB]);

    const controller = new MidiController({ requestMIDIAccess });
    expect(controller.isSupported()).toBe(true);
    expect(controller.isConnected()).toBe(false);

    const outputs = await controller.connect();
    expect(requestMIDIAccess).toHaveBeenCalledWith({ sysex: false });
    expect(controller.isConnected()).toBe(true);
    expect(outputs).toHaveLength(2);
    expect(controller.selectOutput('out-1')).toBe(true);
    expect(controller.getSelectedOutputId()).toBe('out-1');

    // Default duration: 320 ms
    expect(controller.sendNote('C4')).toBe(true);
    expect(portA.send).toHaveBeenCalledTimes(1);
    expect(portA.send).toHaveBeenNthCalledWith(1, [MIDI_NOTE_ON, 60, DEFAULT_MIDI_VELOCITY]);

    vi.advanceTimersByTime(DEFAULT_MIDI_NOTE_DURATION_MS - 1);
    expect(portA.send).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(portA.send).toHaveBeenCalledTimes(2);
    expect(portA.send).toHaveBeenNthCalledWith(2, [MIDI_NOTE_OFF, 60, 0]);

    // Custom duration + retrigger flushes active note before sending new Note On
    expect(controller.sendNote('F#3', 200)).toBe(true);
    expect(portA.send).toHaveBeenLastCalledWith([MIDI_NOTE_ON, 54, DEFAULT_MIDI_VELOCITY]);

    vi.advanceTimersByTime(100);
    expect(controller.sendNote('F#3', 200)).toBe(true);
    expect(portA.send).toHaveBeenNthCalledWith(4, [MIDI_NOTE_OFF, 54, 0]);
    expect(portA.send).toHaveBeenNthCalledWith(5, [MIDI_NOTE_ON, 54, DEFAULT_MIDI_VELOCITY]);

    vi.advanceTimersByTime(199);
    expect(portA.send).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(1);
    expect(portA.send).toHaveBeenNthCalledWith(6, [MIDI_NOTE_OFF, 54, 0]);

    // Invalid note name does not send
    expect(controller.sendNote('INVALID')).toBe(false);
    expect(portA.send).toHaveBeenCalledTimes(6);

    controller.dispose();
  });

  it('notifies onOutputsChange when MIDI devices hot-plug or disconnect', async () => {
    const portA = createMockPort('out-1', 'Primary Out');
    const { access, ports, requestMIDIAccess } = createMockMidiEnvironment([portA]);
    const controller = new MidiController({ requestMIDIAccess });

    const snapshots: MidiOutputInfo[][] = [];
    const unsubscribe = controller.onOutputsChange((outputs) => snapshots.push(outputs));

    await controller.connect();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.map((o) => o.id)).toEqual(['out-1']);
    expect(controller.selectOutput('out-1')).toBe(true);

    // Plug a second device
    const portB = createMockPort('out-2', 'External Piano');
    ports.set(portB.id, portB);
    access.onstatechange?.({});
    expect(snapshots).toHaveLength(2);
    expect(snapshots[1]?.map((o) => o.id)).toEqual(['out-1', 'out-2']);
    expect(controller.getSelectedOutputId()).toBe('out-1');

    // Selected device disconnects -> clears selection
    portA.state = 'disconnected';
    access.onstatechange?.({});
    expect(snapshots).toHaveLength(3);
    expect(snapshots[2]?.map((o) => o.id)).toEqual(['out-2']);
    expect(controller.getSelectedOutputId()).toBeNull();

    unsubscribe();
    controller.dispose();
  });

  it('degrades gracefully when Web MIDI is unsupported or access is denied', async () => {
    const unsupported = new MidiController({ requestMIDIAccess: null });
    expect(unsupported.isSupported()).toBe(false);
    expect(await unsupported.connect()).toEqual([]);
    expect(unsupported.isConnected()).toBe(false);
    expect(unsupported.getOutputs()).toEqual([]);
    expect(unsupported.selectOutput('any')).toBe(false);
    expect(unsupported.sendNote('C4')).toBe(false);

    const deniedRequester = vi.fn<RequestMidiAccessFn>(async () => {
      throw new DOMException('MIDI access denied', 'SecurityError');
    });
    const denied = new MidiController({ requestMIDIAccess: deniedRequester });
    expect(denied.isSupported()).toBe(true);
    expect(await denied.connect()).toEqual([]);
    expect(denied.isConnected()).toBe(false);
    expect(denied.getOutputs()).toEqual([]);
    denied.dispose();
  });

  it('cancels pending timers and flushes Note Off for open notes on dispose()', async () => {
    vi.useFakeTimers();

    const port = createMockPort('out-1', 'Synth');
    const { access, requestMIDIAccess } = createMockMidiEnvironment([port]);
    const controller = new MidiController({ requestMIDIAccess });

    await controller.connect();
    controller.selectOutput('out-1');

    controller.sendNote('C4');
    controller.sendNote('E4');
    controller.sendNote('G4');
    expect(port.send).toHaveBeenCalledTimes(3);

    controller.dispose();

    expect(access.onstatechange).toBeNull();
    expect(controller.isConnected()).toBe(false);
    expect(controller.getSelectedOutputId()).toBeNull();
    expect(port.send).toHaveBeenCalledTimes(6);
    expect(port.send).toHaveBeenCalledWith([MIDI_NOTE_OFF, 60, 0]);
    expect(port.send).toHaveBeenCalledWith([MIDI_NOTE_OFF, 64, 0]);
    expect(port.send).toHaveBeenCalledWith([MIDI_NOTE_OFF, 67, 0]);

    // Advancing timers later should not send duplicate Note Offs
    vi.advanceTimersByTime(1000);
    expect(port.send).toHaveBeenCalledTimes(6);
  });

  it('flushes active notes when switching outputs and handles send errors or empty port names safely', async () => {
    vi.useFakeTimers();

    const portA = createMockPort('out-1', '');
    const portB = createMockPort('out-2', 'External Piano');
    const { requestMIDIAccess } = createMockMidiEnvironment([portA, portB]);
    const controller = new MidiController({ requestMIDIAccess });

    const outputs = await controller.connect();
    expect(outputs[0]?.name).toBe('MIDI Output');
    expect(controller.selectOutput('non-existent')).toBe(false);

    controller.selectOutput('out-1');
    expect(controller.sendNote('C4')).toBe(true);

    // Switching ports flushes active Note Off on portA immediately
    expect(controller.selectOutput('out-2')).toBe(true);
    expect(portA.send).toHaveBeenCalledWith([MIDI_NOTE_OFF, 60, 0]);

    // Simulated unplugged port send throws -> sendNote returns false cleanly
    portB.send.mockImplementation(() => {
      throw new Error('Port unavailable');
    });
    expect(controller.sendNote('E4')).toBe(false);

    expect(controller.selectOutput(null)).toBe(true);
    expect(controller.getSelectedOutputId()).toBeNull();
    controller.dispose();
  });
});
