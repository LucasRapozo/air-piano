export const PCM_CAPTURE_WORKLET_NAME = 'air-piano-pcm-capture';
export const PCM_CAPTURE_BUFFER_FRAMES = 2048;

export interface PcmChunkPayload {
  planar: Float32Array;
  numberOfFrames: number;
  sampleRate: number;
  numberOfChannels: number;
}

export interface PcmCaptureHandle {
  sampleRate: number;
  numberOfChannels: number;
  disconnect: () => void;
}

export interface AudioWorkletCapableContext {
  audioWorklet?: {
    addModule?: (moduleUrl: string) => Promise<void>;
  };
  destination?: AudioNode;
}

export const PCM_CAPTURE_WORKLET_SOURCE = `
class AirPianoPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._chunkSize = ${PCM_CAPTURE_BUFFER_FRAMES};
    this._left = new Float32Array(this._chunkSize);
    this._right = new Float32Array(this._chunkSize);
    this._offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    const leftIn = input && input[0] ? input[0] : null;
    const rightIn = input && input[1] ? input[1] : leftIn;
    const quantumFrames = leftIn ? leftIn.length : 128;

    let readIndex = 0;
    while (readIndex < quantumFrames) {
      const remainingSpace = this._chunkSize - this._offset;
      const toCopy = Math.min(remainingSpace, quantumFrames - readIndex);

      if (leftIn) {
        this._left.set(leftIn.subarray(readIndex, readIndex + toCopy), this._offset);
      } else {
        this._left.fill(0, this._offset, this._offset + toCopy);
      }

      if (rightIn) {
        this._right.set(rightIn.subarray(readIndex, readIndex + toCopy), this._offset);
      } else {
        this._right.fill(0, this._offset, this._offset + toCopy);
      }

      this._offset += toCopy;
      readIndex += toCopy;

      if (this._offset >= this._chunkSize) {
        const planar = new Float32Array(this._chunkSize * 2);
        planar.set(this._left, 0);
        planar.set(this._right, this._chunkSize);
        this.port.postMessage(
          {
            planar,
            numberOfFrames: this._chunkSize,
            sampleRate: sampleRate,
            numberOfChannels: 2,
          },
          [planar.buffer],
        );
        this._offset = 0;
      }
    }

    return true;
  }
}

if (typeof registerProcessor === 'function') {
  try {
    registerProcessor('${PCM_CAPTURE_WORKLET_NAME}', AirPianoPcmCaptureProcessor);
  } catch {
    // Processor already registered in this AudioWorkletGlobalScope
  }
}
`;

const workletLoadPromises = new WeakMap<object, Promise<void>>();

export async function loadPcmCaptureWorklet(rawContext: AudioWorkletCapableContext): Promise<void> {
  const existing = workletLoadPromises.get(rawContext as object);
  if (existing) {
    return existing;
  }

  const addModule = rawContext.audioWorklet?.addModule;
  if (typeof addModule !== 'function') {
    throw new Error('AudioWorklet não disponível neste contexto de áudio.');
  }

  const blob = new Blob([PCM_CAPTURE_WORKLET_SOURCE], { type: 'application/javascript' });
  const blobUrl = URL.createObjectURL(blob);

  const loadPromise = Promise.resolve(addModule.call(rawContext.audioWorklet, blobUrl))
    .catch((error: unknown) => {
      workletLoadPromises.delete(rawContext as object);
      throw error;
    })
    .finally(() => {
      URL.revokeObjectURL(blobUrl);
    });

  workletLoadPromises.set(rawContext as object, loadPromise);
  return loadPromise;
}
