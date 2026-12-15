import { pcmBands } from './level-meter.mjs';

// No device enumeration, construction or recording until the user starts a take.
export function capture(PvRecorder, onFrame, onError, onLevel = () => {}) {
  const recorder = new PvRecorder(512, -1);
  let closed = false;
  let timer;
  const mic = {
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      try { recorder.stop(); } finally { recorder.release(); }
    },
  };
  try {
    if (recorder.sampleRate !== 16000) throw new Error('Expected 16000 Hz');
    recorder.start();
  } catch (error) {
    closed = true;
    recorder.release();
    throw error;
  }
  const read = async () => {
    if (closed) return;
    try {
      // Vendor read() hides a timer that can outlive release(). Own that timer
      // and use readSync() so no deferred native call can use a deleted handle.
      const frame = recorder.readSync();
      if (!frame.length || frame.length > 512) throw new Error('PCM frame limit');
      const bytes = Buffer.alloc(frame.length * 2);
      for (let i = 0; i < frame.length; i++) bytes.writeInt16LE(frame[i], i * 2);
      onLevel(pcmBands(frame));
      await onFrame(bytes.toString('base64'));
      if (!closed) timer = setTimeout(read, 0);
    } catch { if (!closed) onError(); }
  };
  timer = setTimeout(read, 0);
  return mic;
}
