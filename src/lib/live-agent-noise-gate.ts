/**
 * Voice gate for the Live Agent microphone.
 *
 * Learns how loud the room is, then lets audio through only when someone speaks
 * clearly above it. The rest of the time the agent receives pure silence, so a
 * fan, TV or traffic cannot be mistaken for the visitor talking.
 *
 * It works on loudness only: a second person talking as loudly as the visitor
 * still gets through.
 */
export const LIVE_AGENT_GATE = {
  /** Quietest RMS that can count as speech. Low enough for a voice about 3 m from the phone. */
  minSpeechRms: 0.004,
  /** Speech must be this many times louder than the room to open the gate. */
  openRatio: 2.5,
  /** Once open, stay open down to this multiple, so soft word endings survive. */
  holdRatio: 1.8,
  /** Upper limit for the threshold, so a loud room never locks the visitor out. */
  maxThresholdRms: 0.06,
  /** Speech must last this long to open the gate (ignores clicks and taps). */
  openAfterMs: 80,
  /** While the agent talks, demand louder and longer speech before it is interrupted. */
  bargeInThresholdMultiplier: 2,
  /** Higher minimum while the agent talks, so its own voice from the speaker does not interrupt it. */
  bargeInMinRms: 0.01,
  bargeInOpenAfterMs: 200,
  /** Keep the gate open through short pauses between words. */
  hangoverMs: 700,
  /** Audio kept from just before the gate opened, so first syllables are not cut. */
  preRollMs: 350,
  /** How far back to look when judging the room level. */
  floorWindowMs: 5_000,
} as const;

/** Loudness we aim for when speech is sent. */
const TARGET_SPEECH_RMS = 0.12;
const MAX_SPEECH_GAIN = 8;

export type GateResult = {
  /** This frame is live speech (not hangover, not background). */
  isSpeech: boolean;
  /** Frames to send, in order. Silent frames keep the stream continuous. */
  frames: Float32Array[];
};

function rmsOf(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, samples.length));
}

export function createLiveAgentNoiseGate() {
  let clockMs = 0;
  let level = 0;
  let open = false;
  let loudForMs = 0;
  let quietForMs = 0;
  let gain = 1;
  let history: { at: number; level: number }[] = [];
  let preRoll: { ms: number; samples: Float32Array }[] = [];

  const reset = () => {
    open = false;
    level = 0;
    loudForMs = 0;
    quietForMs = 0;
    gain = 1;
    history = [];
    preRoll = [];
  };

  /** Slides the gain across the frame. Jumping between frames is audible as flicker. */
  const applyGain = (samples: Float32Array, targetGain: number) => {
    const out = new Float32Array(samples.length);
    const from = gain;
    for (let i = 0; i < samples.length; i++) {
      const g = from + ((targetGain - from) * (i + 1)) / samples.length;
      out[i] = Math.max(-1, Math.min(1, samples[i] * g));
    }
    gain = targetGain;
    return out;
  };

  const process = (
    input: Float32Array,
    sampleRate: number,
    options: { agentSpeaking: boolean },
  ): GateResult => {
    // The browser reuses its input buffer, so keep our own copy.
    const samples = new Float32Array(input);
    const frameMs = (samples.length / sampleRate) * 1000;
    clockMs += frameMs;

    const rms = rmsOf(samples);
    level += (rms - level) * (1 - Math.exp(-frameMs / 30));

    history.push({ at: clockMs, level });
    while (history[0].at < clockMs - LIVE_AGENT_GATE.floorWindowMs) history.shift();
    const levels = history.map((entry) => entry.level).sort((a, b) => a - b);
    // Closed: use the louder end of the room, since real noise swells and fades.
    // Open: use the quietest moment, which stays low in speech but rises under a constant noise.
    const floor = open ? levels[0] : levels[Math.floor(levels.length * 0.8)];

    const ratio = open ? LIVE_AGENT_GATE.holdRatio : LIVE_AGENT_GATE.openRatio;
    let threshold = Math.min(
      LIVE_AGENT_GATE.maxThresholdRms,
      Math.max(LIVE_AGENT_GATE.minSpeechRms * (open ? 0.6 : 1), floor * ratio),
    );
    const needsBargeIn = options.agentSpeaking && !open;
    if (needsBargeIn) {
      threshold = Math.max(
        LIVE_AGENT_GATE.bargeInMinRms,
        threshold * LIVE_AGENT_GATE.bargeInThresholdMultiplier,
      );
    }

    const loud = level >= threshold;

    if (open) {
      quietForMs = loud ? 0 : quietForMs + frameMs;
      if (quietForMs > LIVE_AGENT_GATE.hangoverMs) {
        open = false;
        loudForMs = 0;
      } else {
        const wanted = Math.max(1, Math.min(MAX_SPEECH_GAIN, TARGET_SPEECH_RMS / Math.max(level, 1e-4)));
        // Drop quickly when speech gets loud; hold the gain through pauses so noise is not lifted.
        const step = wanted < gain ? 0.3 : loud ? 0.05 : 0;
        return { isSpeech: loud, frames: [applyGain(samples, gain + (wanted - gain) * step)] };
      }
    }

    preRoll.push({ ms: frameMs, samples });
    let preRollMs = 0;
    for (const frame of preRoll) preRollMs += frame.ms;
    while (preRoll.length > 1 && preRollMs > LIVE_AGENT_GATE.preRollMs) {
      preRollMs -= preRoll[0].ms;
      preRoll.shift();
    }

    // Check the frame itself too: `level` lags, so a single tap would look like a longer sound.
    loudForMs = loud && rms >= threshold * 0.5 ? loudForMs + frameMs : 0;
    const openAfterMs = needsBargeIn ? LIVE_AGENT_GATE.bargeInOpenAfterMs : LIVE_AGENT_GATE.openAfterMs;

    if (loudForMs >= openAfterMs) {
      open = true;
      quietForMs = 0;
      gain = Math.max(1, Math.min(MAX_SPEECH_GAIN, TARGET_SPEECH_RMS / Math.max(level, 1e-4)));
      const frames = preRoll.map((frame) => applyGain(frame.samples, gain));
      preRoll = [];
      return { isSpeech: true, frames };
    }

    return { isSpeech: false, frames: [new Float32Array(samples.length)] };
  };

  return { process, reset };
}
