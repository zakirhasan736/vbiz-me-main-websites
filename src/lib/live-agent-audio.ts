export const LIVE_AGENT_PCM_SAMPLE_RATE = 16000;

/** Removes rumble (traffic, handling, air conditioning) below the voice range. */
const MIC_HIGHPASS_HZ = 110;

/** ScriptProcessor buffer — smaller = lower latency, larger = smoother quiet capture. */
export const LIVE_AGENT_MIC_BUFFER_SIZE = 1024;

/**
 * Bare `true` / `1` are exact constraints. Chrome then throws
 * `NotFoundError: Requested device not found` when the default mic cannot
 * satisfy them, even if a microphone is connected. `ideal` keeps the same
 * processing when the device supports it and still opens the mic when it does not.
 */
export const LIVE_AGENT_MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: { ideal: true },
    noiseSuppression: { ideal: true },
    autoGainControl: { ideal: true },
    channelCount: { ideal: 1 },
  },
};

export function isMissingMicrophoneError(err: unknown): boolean {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError' ||
    /requested device not found|device not found|could not start audio source/i.test(message)
  );
}

export function isMicrophonePermissionError(err: unknown): boolean {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    /permission denied|not allowed|permissions policy/i.test(message)
  );
}

/**
 * `null` means the browser hid the device list (typical before mic permission).
 * `false` means other devices were listed and none of them is a microphone.
 */
export async function hasAudioInputDevice(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return null;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (devices.length === 0) return null;
    return devices.some((device) => device.kind === 'audioinput');
  } catch {
    return null;
  }
}

/** Open the mic. Falls back to a plain audio request when preferred constraints match nothing. */
export async function acquireLiveAgentMicrophone(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new DOMException('Microphone is not available in this browser.', 'NotFoundError');
  }

  const attempts: MediaStreamConstraints[] = [LIVE_AGENT_MIC_CONSTRAINTS, { audio: true }];
  let lastError: unknown;

  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastError = err;
      if (isMicrophonePermissionError(err)) throw err;
      if (!isMissingMicrophoneError(err)) throw err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new DOMException('Requested device not found', 'NotFoundError');
}

export const LIVE_AGENT_VAD = {
  prefixPaddingMs: 600,
  /**
   * Silence before the agent takes its turn. Lower feels faster, but too low cuts in on
   * people who pause mid-sentence ("yes... please do that").
   */
  silenceDurationMs: 1000,
} as const;

/** After user turn ends, wait before coaching nudges — feels human, not instant robot reply */
export const LIVE_AGENT_POST_TURN_DELAY_MS = 1_500;

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (Math.abs(fromRate - toRate) < 1) return input;

  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    output[i] = s0 + (s1 - s0) * frac;
  }

  return output;
}

/** Encode mic audio for Gemini Live. Loudness is handled by the noise gate, not here. */
export function encodeMicChunk(input: Float32Array, sourceSampleRate: number) {
  const resampled = resampleLinear(input, sourceSampleRate, LIVE_AGENT_PCM_SAMPLE_RATE);
  const pcm16 = new Int16Array(resampled.length);
  for (let i = 0; i < resampled.length; i++) {
    const sample = Math.max(-1, Math.min(1, resampled[i]));
    pcm16[i] = sample * 0x7fff;
  }

  const uint8 = new Uint8Array(pcm16.buffer);
  let binary = '';
  for (let i = 0; i < uint8.byteLength; i++) {
    binary += String.fromCharCode(uint8[i]);
  }

  return {
    mimeType: `audio/pcm;rate=${LIVE_AGENT_PCM_SAMPLE_RATE}`,
    data: btoa(binary),
  };
}

export function createMicProcessingChain(audioContext: AudioContext, stream: MediaStream) {
  const source = audioContext.createMediaStreamSource(stream);

  const highpass = audioContext.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = MIC_HIGHPASS_HZ;

  const processor = audioContext.createScriptProcessor(LIVE_AGENT_MIC_BUFFER_SIZE, 1, 1);
  const silentOut = audioContext.createGain();
  silentOut.gain.value = 0;

  source.connect(highpass);
  highpass.connect(processor);
  processor.connect(silentOut);
  silentOut.connect(audioContext.destination);

  return { processor, silentOut };
}
