import {
  Mp4EncoderSession,
  type Mp4WorkerRequest,
  type Mp4WorkerResponse,
} from './mp4EncoderSession';

export interface Mp4WorkerScopeLike {
  onmessage: ((event: { data: Mp4WorkerRequest }) => void) | null;
  postMessage: (message: Mp4WorkerResponse, transfer?: Transferable[]) => void;
}

export function bindMp4EncoderWorker(scope: Mp4WorkerScopeLike): Mp4EncoderSession {
  const session = new Mp4EncoderSession({
    postMessage: (message, transfer) => {
      if (transfer && transfer.length > 0) {
        scope.postMessage(message, transfer);
      } else {
        scope.postMessage(message);
      }
    },
  });

  scope.onmessage = (event) => {
    void session.handleMessage(event.data);
  };

  return session;
}

if (
  typeof self !== 'undefined' &&
  typeof (self as { postMessage?: unknown }).postMessage === 'function' &&
  typeof window === 'undefined'
) {
  bindMp4EncoderWorker(self as unknown as Mp4WorkerScopeLike);
}
