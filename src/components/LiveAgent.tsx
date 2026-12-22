'use client';

import { useState, useRef, useEffect } from 'react';
import Image from 'next/image';
import { Mic, Square, Loader2, Volume2, MicOff, AlertCircle } from 'lucide-react';
import { loadLiveAgentRuntime } from '@/lib/live-agent-runtime';
import {
  acquireLiveAgentMicrophone,
  createMicProcessingChain,
  encodeMicChunk,
  hasAudioInputDevice,
  isMicrophonePermissionError,
  isMissingMicrophoneError,
  LIVE_AGENT_VAD,
} from '@/lib/live-agent-audio';
import { createLiveAgentNoiseGate } from '@/lib/live-agent-noise-gate';
import {
  buildAgentSilenceRecoveryNudge,
  buildIdleWakeNudge,
  buildUserSilenceNudge,
  LIVE_AGENT_AGENT_SILENCE_MS,
  LIVE_AGENT_MAX_SILENCE_NUDGES,
  LIVE_AGENT_MIN_SPEECH_MS,
  LIVE_AGENT_NUDGE_COOLDOWN_MS,
  LIVE_AGENT_RECOVERY_NUDGE_COOLDOWN_MS,
  LIVE_AGENT_RESPONSE_TIMEOUT_MS,
  LIVE_AGENT_USER_SILENCE_MS,
} from '@/lib/live-agent-conversation';
import {
  buildLiveAgentSystemPrompt,
  DEFAULT_CARD_DATA,
  buildLiveAgentGreetingIntroPrompt,
} from '@/lib/live-agent-prompt';
import { scheduleAfterSiteLoad } from '@/lib/deferred-load';
import { LIVE_AGENT_AVATAR } from '@/lib/site-assets';
import { LIVE_AGENT_DEFAULT_VOICE, resolveLiveAgentVoice } from '@/lib/live-agent-voices';
import {
  buildAffirmativeProceedNudge,
  buildUnclearSpeechNudge,
  isFillerOnlyTranscript,
  isLikelyAffirmativeReply,
  isLikelyUnclearReply,
} from '@/lib/live-agent-affirmatives';
import {
  buildMultiQuestionNudge,
  buildMustAnswerQuestionNudge,
  looksLikeMultipleQuestions,
  looksLikeVisitorQuestion,
} from '@/lib/live-agent-questions';
import { LIVE_AGENT_POST_TURN_DELAY_MS } from '@/lib/live-agent-audio';

const SYSTEM_PROMPT = buildLiveAgentSystemPrompt(DEFAULT_CARD_DATA, undefined, {
  voice: true,
});

type LiveAgentSession = {
  token: string;
  model: string;
  voice: string;
};

function formatLiveAgentError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message || '')
          : '';
  const text = raw || JSON.stringify(err ?? '');

  if (/reported as leaked|leaked/i.test(text)) {
    return 'The assistant could not start because the backend Gemini key was revoked as leaked. Update GEMINI_API_KEY on vbiz-me-backend and restart.';
  }
  if (/PERMISSION_DENIED|API_KEY_INVALID|API key not valid|403/i.test(text)) {
    return 'The assistant could not start. Check GEMINI_API_KEY on vbiz-me-backend.';
  }
  if (/quota|resource.?exhausted|429/i.test(text)) {
    return 'Gemini API quota exceeded. Check billing/limits in Google AI Studio.';
  }
  if (isMissingMicrophoneError(err) || /requested device not found|device not found/i.test(text)) {
    return 'No microphone was found. Connect a mic, then tap the button to try again.';
  }
  if (isMicrophonePermissionError(err) || /permission denied|not allowed/i.test(text)) {
    return 'Microphone access is blocked. Allow the mic for this site, then try again.';
  }
  return raw || 'Could not start voice session.';
}

async function resolveLiveAgentSession(): Promise<LiveAgentSession> {
  const bakedVoice = resolveLiveAgentVoice();
  const response = await fetch('/api/live-agent/config', { method: 'POST', cache: 'no-store' });
  const data = (await response.json()) as {
    token?: string;
    model?: string;
    voice?: string;
    expiresAt?: string;
    message?: string;
    apiKey?: string;
  };
  if (typeof data.apiKey === 'string' && data.apiKey.trim()) {
    throw new Error('Live Agent refused a leaked API key payload. Restart the landing page with the latest backend token route.');
  }
  if (!response.ok || !data.token?.trim() || !data.model?.trim()) {
    throw new Error(data.message || 'Could not start a live assistant session from the vBiz Me API.');
  }
  if (data.expiresAt && Date.parse(data.expiresAt) <= Date.now()) {
    throw new Error('The live session expired before it could start. Please try again.');
  }
  return {
    token: data.token.trim(),
    model: data.model.trim(),
    voice: data.voice?.trim() || bakedVoice,
  };
}

type LiveAgentProps = {
  initialOpen?: boolean;
  autoConnect?: boolean;
};

export function LiveAgent({ initialOpen = false, autoConnect = false }: LiveAgentProps) {
  const [isOpen, setIsOpen] = useState(initialOpen);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const sessionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmContextRef = useRef<AudioContext | null>(null);
  const scheduledSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  const nextStartTimeRef = useRef<number>(0);
  const checkSpeakingRef = useRef<number>(0);
  const _lastAudioTime = useRef<number>(0);
  const isMutedRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const aiRef = useRef<any>(null);
  const modelRef = useRef<string>('gemini-3.1-flash-live-preview');
  const voiceRef = useRef<string>(LIVE_AGENT_DEFAULT_VOICE);
  const isConnectedRef = useRef(false);
  const isConnectingRef = useRef(false);
  const lastUserActivityRef = useRef(0);
  const lastNudgeSentRef = useRef(0);
  const lastRecoveryNudgeSentRef = useRef(0);
  const userSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const agentSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const responseWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const responseWatchdogRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepaliveIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastServerActivityRef = useRef(0);
  const lastAgentResponseAtRef = useRef(0);
  const userTurnStartedAtRef = useRef(0);
  const needsReconnectRef = useRef(false);
  const skipGreetingOnConnectRef = useRef(false);
  const lastInputTranscriptRef = useRef('');
  const pendingTurnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turnSeqRef = useRef(0);
  const silenceNudgeCountRef = useRef(0);
  /** Speech heard since the agent last replied. Short blips must not trigger recovery prompts. */
  const speechMsRef = useRef(0);
  const softReconnectRef = useRef<(() => Promise<void>) | null>(null);
  /** Bumps on each disconnect so late mic/session callbacks never send on a closed socket. */
  const connectionGenRef = useRef(0);
  const isDisconnectingRef = useRef(false);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  const clearSilenceTimers = () => {
    if (userSilenceTimerRef.current) {
      clearTimeout(userSilenceTimerRef.current);
      userSilenceTimerRef.current = null;
    }
    if (agentSilenceTimerRef.current) {
      clearTimeout(agentSilenceTimerRef.current);
      agentSilenceTimerRef.current = null;
    }
  };

  const clearResponseWatchdog = () => {
    if (responseWatchdogRef.current) {
      clearTimeout(responseWatchdogRef.current);
      responseWatchdogRef.current = null;
    }
    if (responseWatchdogRetryRef.current) {
      clearTimeout(responseWatchdogRetryRef.current);
      responseWatchdogRetryRef.current = null;
    }
  };

  const clearKeepalive = () => {
    if (keepaliveIntervalRef.current) {
      clearInterval(keepaliveIntervalRef.current);
      keepaliveIntervalRef.current = null;
    }
  };

  const syncSpeakingState = () => {
    if (Date.now() >= _lastAudioTime.current && isSpeakingRef.current) {
      isSpeakingRef.current = false;
      setIsSpeaking(false);
    }
  };

  const ensureAudioContextsActive = () => {
    void audioContextRef.current?.resume();
    void pcmContextRef.current?.resume();
  };

  const safeSendRealtimeInput = (payload: Record<string, unknown>) => {
    if (!isConnectedRef.current || isDisconnectingRef.current) return false;
    const session = sessionRef.current;
    if (!session) return false;

    try {
      if (typeof session.sendRealtimeInput === 'function') {
        session.sendRealtimeInput(payload);
        return true;
      }
      if (typeof session.send === 'function' && 'text' in payload) {
        session.send({ text: payload.text });
        return true;
      }
    } catch (e) {
      // SDK logs "WebSocket is already in CLOSING or CLOSED state" when the
      // socket drops mid-stream — treat as a soft disconnect, don't spam.
      const message = e instanceof Error ? e.message : String(e);
      if (/CLOSING|CLOSED|WebSocket/i.test(message)) {
        needsReconnectRef.current = true;
        return false;
      }
      console.warn('Could not send realtime input:', e);
    }
    return false;
  };

  const sendConversationNudge = (
    text: string,
    options?: { recovery?: boolean; bypassCooldown?: boolean },
  ) => {
    if (!sessionRef.current || !isConnectedRef.current) return;

    const now = Date.now();
    const isRecovery = options?.recovery ?? false;
    const cooldownMs = isRecovery
      ? LIVE_AGENT_RECOVERY_NUDGE_COOLDOWN_MS
      : LIVE_AGENT_NUDGE_COOLDOWN_MS;
    const lastSent = isRecovery ? lastRecoveryNudgeSentRef.current : lastNudgeSentRef.current;

    if (!options?.bypassCooldown && now - lastSent < cooldownMs) return;
    if (isSpeakingRef.current) return;

    if (isRecovery) {
      lastRecoveryNudgeSentRef.current = now;
    } else {
      lastNudgeSentRef.current = now;
    }

    safeSendRealtimeInput({ text });
  };

  const startResponseWatchdog = (turnStartedAt: number) => {
    clearResponseWatchdog();
    const staleSession = needsReconnectRef.current;
    const firstDelay = staleSession ? 2_000 : LIVE_AGENT_RESPONSE_TIMEOUT_MS;

    responseWatchdogRef.current = setTimeout(() => {
      responseWatchdogRef.current = null;
      if (userTurnStartedAtRef.current !== turnStartedAt) return;
      if (lastAgentResponseAtRef.current >= turnStartedAt) return;
      if (speechMsRef.current < LIVE_AGENT_MIN_SPEECH_MS) return;
      syncSpeakingState();
      if (isSpeakingRef.current) return;

      if (staleSession || needsReconnectRef.current) {
        needsReconnectRef.current = false;
        void softReconnectRef.current?.();
        return;
      }

      sendConversationNudge(buildAgentSilenceRecoveryNudge(), {
        recovery: true,
        bypassCooldown: true,
      });

      responseWatchdogRetryRef.current = setTimeout(() => {
        responseWatchdogRetryRef.current = null;
        if (userTurnStartedAtRef.current !== turnStartedAt) return;
        if (lastAgentResponseAtRef.current >= turnStartedAt) return;
        syncSpeakingState();
        if (isSpeakingRef.current) return;

        needsReconnectRef.current = false;
        void softReconnectRef.current?.();
      }, LIVE_AGENT_RESPONSE_TIMEOUT_MS);
    }, firstDelay);
  };

  const clearPendingTurnHandling = () => {
    if (pendingTurnTimerRef.current) {
      clearTimeout(pendingTurnTimerRef.current);
      pendingTurnTimerRef.current = null;
    }
    turnSeqRef.current += 1;
  };

  const handleTurnEndNudges = (transcript: string) => {
    if (!transcript || !isConnectedRef.current) return;

    if (isFillerOnlyTranscript(transcript)) {
      sendConversationNudge(buildUnclearSpeechNudge(transcript), {
        recovery: true,
        bypassCooldown: true,
      });
      return;
    }

    if (isLikelyAffirmativeReply(transcript)) {
      sendConversationNudge(buildAffirmativeProceedNudge(transcript), {
        recovery: true,
        bypassCooldown: true,
      });
      return;
    }

    if (looksLikeMultipleQuestions(transcript)) {
      sendConversationNudge(buildMultiQuestionNudge(transcript), {
        recovery: true,
        bypassCooldown: true,
      });
      return;
    }

    if (looksLikeVisitorQuestion(transcript)) {
      sendConversationNudge(buildMustAnswerQuestionNudge(transcript), {
        recovery: true,
        bypassCooldown: true,
      });
      return;
    }

    if (isLikelyUnclearReply(transcript)) {
      sendConversationNudge(buildUnclearSpeechNudge(transcript), {
        recovery: true,
        bypassCooldown: true,
      });
    }
  };

  const scheduleTurnEndHandling = (transcript: string) => {
    clearPendingTurnHandling();
    const seq = turnSeqRef.current;

    pendingTurnTimerRef.current = setTimeout(() => {
      pendingTurnTimerRef.current = null;
      if (seq !== turnSeqRef.current || !isConnectedRef.current) return;
      handleTurnEndNudges(transcript);
    }, LIVE_AGENT_POST_TURN_DELAY_MS);
  };

  const startSessionKeepalive = () => {
    clearKeepalive();
    keepaliveIntervalRef.current = setInterval(() => {
      if (!isConnectedRef.current) return;
      ensureAudioContextsActive();

      const staleFor = Date.now() - lastServerActivityRef.current;
      if (lastServerActivityRef.current > 0 && staleFor > 90_000) {
        needsReconnectRef.current = true;
      }
    }, 15_000);
  };

  const scheduleUserSilenceNudge = () => {
    if (userSilenceTimerRef.current) {
      clearTimeout(userSilenceTimerRef.current);
    }

    userSilenceTimerRef.current = setTimeout(() => {
      userSilenceTimerRef.current = null;
      const quietFor = Date.now() - lastUserActivityRef.current;
      if (quietFor < LIVE_AGENT_USER_SILENCE_MS - 800) return;
      if (isSpeakingRef.current || isMutedRef.current) return;
      if (silenceNudgeCountRef.current >= LIVE_AGENT_MAX_SILENCE_NUDGES) return;
      silenceNudgeCountRef.current += 1;
      sendConversationNudge(buildUserSilenceNudge());
    }, LIVE_AGENT_USER_SILENCE_MS);
  };

  const scheduleAgentSilenceRecovery = () => {
    if (agentSilenceTimerRef.current) {
      clearTimeout(agentSilenceTimerRef.current);
    }

    agentSilenceTimerRef.current = setTimeout(() => {
      agentSilenceTimerRef.current = null;
      syncSpeakingState();
      if (isSpeakingRef.current) return;
      const sinceUser = Date.now() - lastUserActivityRef.current;
      if (sinceUser > LIVE_AGENT_AGENT_SILENCE_MS + 12_000) return;
      if (speechMsRef.current < LIVE_AGENT_MIN_SPEECH_MS) return;
      sendConversationNudge(buildAgentSilenceRecoveryNudge(), {
        recovery: true,
        bypassCooldown: true,
      });
    }, LIVE_AGENT_AGENT_SILENCE_MS);
  };

  const noteUserSpeech = () => {
    clearPendingTurnHandling();
    const now = Date.now();
    const turnStartedAt = now;

    ensureAudioContextsActive();
    syncSpeakingState();
    lastUserActivityRef.current = now;
    silenceNudgeCountRef.current = 0;
    userTurnStartedAtRef.current = turnStartedAt;

    if (userSilenceTimerRef.current) {
      clearTimeout(userSilenceTimerRef.current);
      userSilenceTimerRef.current = null;
    }

    if (!isSpeakingRef.current && !isMutedRef.current) {
      scheduleAgentSilenceRecovery();
    }

    startResponseWatchdog(turnStartedAt);
  };

  useEffect(() => {
    const unlockAudio = () => {
      ensureAudioContextsActive();
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible' && isConnectedRef.current) {
        ensureAudioContextsActive();
      }
    };

    document.addEventListener('click', unlockAudio, { once: true, passive: true });
    document.addEventListener('touchstart', unlockAudio, { once: true, passive: true });
    document.addEventListener('keydown', unlockAudio, { once: true, passive: true });
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      document.removeEventListener('click', unlockAudio);
      document.removeEventListener('touchstart', unlockAudio);
      document.removeEventListener('keydown', unlockAudio);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    if (!autoConnect) return;

    let cancelled = false;
    scheduleAfterSiteLoad(() => {
      void (async () => {
        if (cancelled) return;
        // Speakers with no mic (or a browser with no audio input) used to reject
        // getUserMedia and log "Requested device not found" on every page load.
        const micPresent = await hasAudioInputDevice();
        if (cancelled || micPresent === false) return;

        setIsOpen(true);
        // Safari/iOS may still require a tap before getUserMedia succeeds.
        await startConnection({ auto: true });
      })();
    });

    return () => {
      cancelled = true;
    };
  }, [autoConnect]);

  useEffect(() => {
    const onPageHide = () => disconnect();
    window.addEventListener('pagehide', onPageHide);

    return () => {
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  // Close live agent when site navigation opens (mobile drawer) so nav items are accessible
  useEffect(() => {
    const onNavOpen = () => {
      try {
        setIsOpen(false);
        window.dispatchEvent(new CustomEvent('live-agent:minimize'));
      } catch (e) {}
    };

    const onNavClose = () => {
      try {
        window.dispatchEvent(new CustomEvent('live-agent:nav-closed'));
      } catch (e) {}
    };

    const onRestore = () => {
      try {
        setIsOpen(true);
      } catch (e) {}
    };

    window.addEventListener('site:nav-open', onNavOpen as EventListener);
    window.addEventListener('site:nav-close', onNavClose as EventListener);
    window.addEventListener('live-agent:restore', onRestore as EventListener);
    return () => {
      window.removeEventListener('site:nav-open', onNavOpen as EventListener);
      window.removeEventListener('site:nav-close', onNavClose as EventListener);
      window.removeEventListener('live-agent:restore', onRestore as EventListener);
    };
  }, []);

  const initAudioOutput = () => {
    if (!pcmContextRef.current) {
      pcmContextRef.current = new AudioContext({ sampleRate: 24000, latencyHint: 'interactive' });
      nextStartTimeRef.current = pcmContextRef.current.currentTime;
    }
  };

  const playChunk = (audioBuffer: AudioBuffer) => {
    const pcmContext = pcmContextRef.current;
    if (!pcmContext) return;

    if (agentSilenceTimerRef.current) {
      clearTimeout(agentSilenceTimerRef.current);
      agentSilenceTimerRef.current = null;
    }

    if (pcmContext.state === 'suspended') void pcmContext.resume();
    const source = pcmContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(pcmContext.destination);

    source.onended = () => {
      scheduledSourcesRef.current = scheduledSourcesRef.current.filter((s) => s !== source);
    };
    scheduledSourcesRef.current.push(source);

    if (nextStartTimeRef.current < pcmContext.currentTime) {
      // Small cushion at the start of a reply so a late packet does not cause a gap.
      nextStartTimeRef.current = pcmContext.currentTime + 0.08;
    }
    source.start(nextStartTimeRef.current);
    nextStartTimeRef.current += audioBuffer.duration;
    // Replies arrive faster than they play, so count everything still queued, not just this chunk.
    const queuedMs = (nextStartTimeRef.current - pcmContext.currentTime) * 1000;
    const endMs = Date.now() + Math.ceil(queuedMs) + 280;
    _lastAudioTime.current = endMs;
    lastAgentResponseAtRef.current = Date.now();
    speechMsRef.current = 0;
    clearResponseWatchdog();
  };

  const monitorSpeaking = () => {
    const isCurrentlySpeaking = Date.now() < _lastAudioTime.current;
    // Read the ref: this loop keeps the `isSpeaking` value from when it started.
    if (isCurrentlySpeaking !== isSpeakingRef.current) {
      isSpeakingRef.current = isCurrentlySpeaking;
      setIsSpeaking(isCurrentlySpeaking);
      if (!isCurrentlySpeaking && isConnectedRef.current) {
        scheduleUserSilenceNudge();
      }
    }
    checkSpeakingRef.current = window.setTimeout(
      monitorSpeaking,
      isCurrentlySpeaking ? 48 : 180,
    );
  };

  const disconnect = () => {
    if (isDisconnectingRef.current && !isConnectedRef.current && !sessionRef.current) {
      return;
    }
    isDisconnectingRef.current = true;
    isConnectedRef.current = false;
    isConnectingRef.current = false;
    connectionGenRef.current += 1;

    clearSilenceTimers();
    clearResponseWatchdog();
    clearPendingTurnHandling();
    clearKeepalive();

    // Stop mic capture BEFORE closing the session so ScriptProcessor cannot
    // keep calling sendRealtimeInput on a CLOSING/CLOSED WebSocket.
    try {
      if (processorRef.current) {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
        processorRef.current = null;
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }
      if (audioContextRef.current) {
        void audioContextRef.current.close();
        audioContextRef.current = null;
      }

      const session = sessionRef.current;
      sessionRef.current = null;
      if (session) {
        try {
          session.close();
        } catch {
          // already closed by the server / SDK
        }
      }

      if (pcmContextRef.current) {
        void pcmContextRef.current.close();
        pcmContextRef.current = null;
      }
      if (checkSpeakingRef.current) {
        clearTimeout(checkSpeakingRef.current);
        checkSpeakingRef.current = 0;
      }
    } catch (e) {
      console.warn('Disconnect error', e);
    }

    setIsConnected(false);
    setIsConnecting(false);
    setIsSpeaking(false);
    aiRef.current = null;
    isDisconnectingRef.current = false;
  };

  const startConnection = async (options?: { auto?: boolean }) => {
    if (isConnectedRef.current || isConnectingRef.current) return;

    isConnectingRef.current = true;
    setIsConnecting(true);
    setError(null);
    initAudioOutput();

    try {
      const [runtime, sessionAuth] = await Promise.all([loadLiveAgentRuntime(), resolveLiveAgentSession()]);
      voiceRef.current = sessionAuth.voice;
      modelRef.current = sessionAuth.model;
      const ai = new runtime.GoogleGenAI({ apiKey: sessionAuth.token });
      aiRef.current = ai;

      const stream = await acquireLiveAgentMicrophone();
      mediaStreamRef.current = stream;

      const audioContext = new AudioContext({ latencyHint: 'interactive' });
      audioContextRef.current = audioContext;
      await audioContext.resume();

      await pcmContextRef.current?.resume();

      const connectionGen = connectionGenRef.current;
      isDisconnectingRef.current = false;

      const sessionPromise = ai.live.connect({
        model: modelRef.current,
        config: {
          responseModalities: [runtime.Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceRef.current } },
          },
          realtimeInputConfig: {
            automaticActivityDetection: {
              disabled: false,
              startOfSpeechSensitivity: runtime.StartSensitivity.START_SENSITIVITY_LOW,
              endOfSpeechSensitivity: runtime.EndSensitivity.END_SENSITIVITY_HIGH,
              prefixPaddingMs: LIVE_AGENT_VAD.prefixPaddingMs,
              silenceDurationMs: LIVE_AGENT_VAD.silenceDurationMs,
            },
          },
          systemInstruction: SYSTEM_PROMPT,
          tools: [
            {
              functionDeclarations: [
                {
                  name: 'callUser',
                  description: 'Execute this to call the business owner or user by phone.',
                  parameters: { type: runtime.Type.OBJECT, properties: {} },
                },
                {
                  name: 'emailUser',
                  description: 'Execute this to send an email to the business owner or user.',
                  parameters: { type: runtime.Type.OBJECT, properties: {} },
                },
                {
                  name: 'openVideos',
                  description: 'Execute this to open YouTube intro videos based on a query.',
                  parameters: {
                    type: runtime.Type.OBJECT,
                    properties: {
                      query: { type: runtime.Type.STRING, description: 'Search query for videos' },
                    },
                  },
                },
                {
                  name: 'saveContact',
                  description:
                    "Execute this to save the business owner's contact info (vCard) to the user's device.",
                  parameters: { type: runtime.Type.OBJECT, properties: {} },
                },
                {
                  name: 'openNotepad',
                  description: 'Execute this to open the notepad/guestbook section for leaving notes.',
                  parameters: { type: runtime.Type.OBJECT, properties: {} },
                },
              ],
            },
          ],
        },
        callbacks: {
          onopen: () => {
            if (connectionGen !== connectionGenRef.current) return;

            isConnectedRef.current = true;
            isConnectingRef.current = false;
            setIsConnected(true);
            setIsConnecting(false);
            lastUserActivityRef.current = Date.now();
            lastServerActivityRef.current = Date.now();

            checkSpeakingRef.current = window.setTimeout(monitorSpeaking, 48);
            startSessionKeepalive();

            sessionPromise
              .then((session: any) => {
                if (connectionGen !== connectionGenRef.current) {
                  try {
                    session.close();
                  } catch {
                    /* stale session */
                  }
                  return;
                }
                sessionRef.current = session;
                try {
                  const introPrompt = skipGreetingOnConnectRef.current
                    ? buildIdleWakeNudge()
                    : buildLiveAgentGreetingIntroPrompt();
                  skipGreetingOnConnectRef.current = false;
                  safeSendRealtimeInput({ text: introPrompt });
                } catch (e) {
                  console.warn('Could not send initial prompt:', e);
                }
              })
              .catch((e: any) => console.warn('Could not get session:', e));

            const { processor } = createMicProcessingChain(audioContext, stream);
            processorRef.current = processor;
            const noiseGate = createLiveAgentNoiseGate();

            processor.onaudioprocess = (e) => {
              if (
                connectionGen !== connectionGenRef.current ||
                !isConnectedRef.current ||
                isDisconnectingRef.current
              ) {
                return;
              }
              if (isMutedRef.current) {
                noiseGate.reset();
                return;
              }

              const inputData = e.inputBuffer.getChannelData(0);
              const { isSpeech, frames } = noiseGate.process(inputData, audioContext.sampleRate, {
                agentSpeaking: Date.now() < _lastAudioTime.current,
              });
              if (isSpeech) {
                speechMsRef.current += (inputData.length / audioContext.sampleRate) * 1000;
                noteUserSpeech();
              }

              if (audioContext.state === 'suspended') {
                void audioContext.resume();
              }

              // Never queue sends via sessionPromise — those fire after close and spam
              // "WebSocket is already in CLOSING or CLOSED state".
              if (!sessionRef.current) return;
              for (const frame of frames) {
                safeSendRealtimeInput({ audio: encodeMicChunk(frame, audioContext.sampleRate) });
              }
            };
          },
          onmessage: (e: any) => {
            if (connectionGen !== connectionGenRef.current) return;
            const message = e;
            lastServerActivityRef.current = Date.now();

            if (message.goAway) {
              needsReconnectRef.current = true;
            }

            if (message.toolCall) {
              const functionCalls = message.toolCall.functionCalls;
              if (functionCalls && functionCalls.length > 0) {
                for (const call of functionCalls) {
                  if (call.name === 'callUser') {
                    window.location.href = `tel:+18607709893`;
                  } else if (call.name === 'emailUser') {
                    window.location.href = `mailto:info@vbizme.com`;
                  } else if (call.name === 'openVideos') {
                    const args = call.args as Record<string, string>;
                    window.open(
                      `https://www.youtube.com/results?search_query=${encodeURIComponent(args?.query || 'mc intro videos')}`,
                      '_blank',
                    );
                  } else if (call.name === 'saveContact') {
                    window.dispatchEvent(new CustomEvent('saveContactAction'));
                  } else if (call.name === 'openNotepad') {
                    window.dispatchEvent(new CustomEvent('openNotepadAction'));
                  }

                  if (sessionRef.current) {
                    try {
                      sessionRef.current.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: { result: 'Action executed successfully' },
                          },
                        ],
                      });
                    } catch (err) {
                      console.warn('Could not send tool response', err);
                    }
                  }
                }
              }
            }

            // One event can hold several parts. Playing only the first drops audio mid-sentence.
            for (const part of message.serverContent?.modelTurn?.parts ?? []) {
              const base64Audio = part?.inlineData?.data;
              if (!base64Audio || !pcmContextRef.current) continue;

              const binary = atob(base64Audio);
              const buffer = new ArrayBuffer(binary.length);
              const view = new Uint8Array(buffer);
              for (let i = 0; i < binary.length; i++) {
                view[i] = binary.charCodeAt(i);
              }
              const pcm16 = new Int16Array(buffer);

              const pcmContext = pcmContextRef.current;
              const audioBuffer = pcmContext.createBuffer(1, pcm16.length, 24000);
              const channelData = audioBuffer.getChannelData(0);
              for (let i = 0; i < pcm16.length; i++) {
                channelData[i] = pcm16[i] / 0x7fff;
              }

              playChunk(audioBuffer);
            }

            if (message.serverContent?.interrupted) {
              if (pcmContextRef.current) {
                scheduledSourcesRef.current.forEach((source) => {
                  try {
                    source.stop();
                  } catch (err) {
                    console.warn('Could not stop audio source', err);
                  }
                });
                scheduledSourcesRef.current = [];
                nextStartTimeRef.current = pcmContextRef.current.currentTime;
                _lastAudioTime.current = 0;
              }
            }

            if (message.serverContent?.inputTranscription?.text) {
              lastInputTranscriptRef.current = message.serverContent.inputTranscription.text;
              noteUserSpeech();
            }

            if (message.serverContent?.turnComplete) {
              const transcript = lastInputTranscriptRef.current.trim();
              if (transcript) {
                scheduleTurnEndHandling(transcript);
              }
              lastInputTranscriptRef.current = '';
              scheduleUserSilenceNudge();
            }
          },
          onerror: (err: any) => {
            if (connectionGen !== connectionGenRef.current) return;
            const errDetails = err ? JSON.stringify(err, Object.getOwnPropertyNames(err)) : 'unknown';
            console.warn('Live API Error:', err, 'Details:', errDetails);
            setError(formatLiveAgentError(err?.message || errDetails));
            disconnect();
          },
          onclose: () => {
            if (connectionGen !== connectionGenRef.current) return;
            disconnect();
          },
        },
      });

      sessionRef.current = await sessionPromise;
      if (connectionGen !== connectionGenRef.current) {
        try {
          sessionRef.current?.close();
        } catch {
          /* stale */
        }
        sessionRef.current = null;
      }
    } catch (err: unknown) {
      const missingMic = isMissingMicrophoneError(err);
      const blockedMic = isMicrophonePermissionError(err);
      // Auto-start has no user gesture. A missing mic is expected on some
      // machines; don't surface it as a console failure or an open error panel.
      if (options?.auto && missingMic) {
        setError(null);
        setIsOpen(false);
      } else {
        if (!missingMic && !blockedMic) {
          console.warn('Failed to start Live API', err);
        }
        setError(formatLiveAgentError(err));
      }
      disconnect();
    } finally {
      isConnectingRef.current = false;
    }
  };

  softReconnectRef.current = async () => {
    if (isConnectingRef.current) return;
    skipGreetingOnConnectRef.current = true;
    disconnect();
    await startConnection();
  };

  const toggleConnection = () => {
    if (isConnectedRef.current || isConnectingRef.current) {
      disconnect();
    } else {
      void startConnection();
    }
  };

  return (
    <div className="fixed bottom-4 right-4 md:bottom-6 md:right-6 lg:bottom-10 lg:right-10 z-[100] flex flex-col items-end gap-3 md:gap-4 pointer-events-none">
      {isOpen && (
          <div className="pointer-events-auto bg-zinc-950 backdrop-blur-xl border border-zinc-800 rounded-2xl md:rounded-3xl px-3 py-2.5 md:p-5 shadow-sm w-[184px] md:w-72 md:min-h-[194px] grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 md:flex md:flex-col md:gap-4 relative overflow-hidden">
            {isSpeaking && (
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-800/30 via-transparent to-transparent opacity-50 animate-pulse pointer-events-none" />
            )}

            <div className="col-start-1 row-start-1 flex items-center justify-between z-10 w-full min-w-0">
              <div className="flex items-center gap-2 md:gap-3 min-w-0">
                {/* Phone: the launcher already shows the avatar, so the panel skips it. */}
                <div className="relative hidden md:block w-10 h-10 shrink-0">
                  <Image
                    src={LIVE_AGENT_AVATAR.src}
                    alt={LIVE_AGENT_AVATAR.alt}
                    width={LIVE_AGENT_AVATAR.panel.width}
                    height={LIVE_AGENT_AVATAR.panel.height}
                    sizes={LIVE_AGENT_AVATAR.panel.sizes}
                    className={`w-10 h-10 rounded-full object-cover border ${
                      isConnected ? 'border-zinc-100' : 'border-zinc-700'
                    } ${isSpeaking ? 'ring-2 ring-zinc-100/80 ring-offset-2 ring-offset-zinc-950' : ''}`}
                  />
                  {isSpeaking && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-zinc-950 border border-zinc-700 flex items-center justify-center">
                      <Volume2 size={10} className="text-zinc-100 animate-pulse" />
                    </span>
                  )}
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-bold text-[11px] md:text-sm text-zinc-100 md:tracking-wide truncate">
                    <span className="md:hidden">AI Assistant</span>
                    <span className="hidden md:inline">Live AI Assistant</span>
                  </span>
                  <span className="text-[8px] md:text-[10px] text-zinc-400 uppercase tracking-wider md:tracking-widest truncate md:max-w-[172px]">
                    {isConnecting
                      ? 'Connecting...'
                      : isConnected
                        ? isSpeaking
                          ? 'Speaking...'
                          : isMuted
                            ? 'Mic muted'
                            : 'Listening — ask me anything'
                        : 'Offline'}
                  </span>
                </div>
              </div>
            </div>

            {error && (
              <div className="col-span-2 row-start-2 text-red-300 text-[10px] md:text-base flex items-center gap-1 md:gap-1.5 px-1.5 py-1 md:p-2 bg-red-950/50 rounded-md md:rounded-xl z-10 border border-red-500/30 md:min-h-9">
                <AlertCircle size={14} className="shrink-0 size-2.5 md:size-3.5" />
                <span className="line-clamp-2 leading-tight md:leading-snug">{error}</span>
              </div>
            )}

            <div className="col-start-2 row-start-1 flex items-center justify-center gap-1.5 md:gap-3 md:mt-2 z-10">
              {isConnected ? (
                <>
                  <button
                    onClick={() => setIsMuted(!isMuted)}
                    className={`w-8 h-8 md:w-12 md:h-12 rounded-full flex items-center justify-center border transition-all ${isMuted ? 'bg-red-500/10 border-red-500/30 text-red-400' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'}`}
                  >
                    {isMuted ? <MicOff size={18} className="size-3 md:size-[18px]" /> : <Mic size={18} className="size-3 md:size-[18px]" />}
                  </button>
                  <button
                    onClick={toggleConnection}
                    aria-label="End live AI assistant conversation"
                    className="w-9 h-9 md:w-16 md:h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center text-white transition-all active:scale-95 border border-red-400"
                  >
                    <Square size={20} fill="currentColor" className="size-3 md:size-5" />
                  </button>
                </>
              ) : (
                <button
                  onClick={toggleConnection}
                  disabled={isConnecting}
                  aria-label={
                    isConnecting
                      ? 'Connecting to live AI assistant'
                      : 'Start live AI assistant conversation'
                  }
                  className="w-9 h-9 md:w-16 md:h-16 rounded-full bg-zinc-100 hover:bg-white disabled:opacity-50 flex items-center justify-center text-zinc-950 transition-all ml-auto hover:scale-105 active:scale-95 shadow-sm"
                >
                  {isConnecting ? (
                    <Loader2 size={24} className="animate-spin text-zinc-400 size-3.5 md:size-6" />
                  ) : (
                    <Mic size={24} strokeWidth={2.5} className="size-3.5 md:size-6" />
                  )}
                </button>
              )}
            </div>
          </div>
      )}
      {/* Minimized indicator: appears when agent is minimized due to nav open */}
      <AnimateMinimized />

      <button
        onClick={() => setIsOpen(!isOpen)}
        className={`pointer-events-auto w-10 h-10 md:w-14 md:h-14 rounded-full flex items-center justify-center transition-transform duration-300 relative overflow-hidden shadow-sm ${
          isOpen
            ? 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            : 'bg-zinc-100 text-zinc-950 hover:scale-105 active:scale-95'
        }`}
        aria-label={isOpen ? 'Close live AI assistant' : 'Open live AI assistant'}
      >
        <Image
          src={LIVE_AGENT_AVATAR.src}
          alt={LIVE_AGENT_AVATAR.alt}
          width={LIVE_AGENT_AVATAR.fab.width}
          height={LIVE_AGENT_AVATAR.fab.height}
          sizes={LIVE_AGENT_AVATAR.fab.sizes}
          loading="eager"
          className="w-full h-full object-cover"
        />
        {isConnected && !isOpen && (
          <span className="absolute top-0 right-0 w-3 h-3 bg-zinc-400 rounded-full border-2 border-zinc-900 animate-ping" />
        )}
        {isConnected && !isOpen && (
          <span className="absolute top-0 right-0 w-3 h-3 bg-zinc-400 rounded-full border-2 border-zinc-900" />
        )}
      </button>
    </div>
  );
}

function AnimateMinimized() {
  // shows a small clickable bar when LiveAgent is minimized by the nav
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onMinimize = () => setVisible(true);
    const onNavClosed = () => setVisible(false);

    window.addEventListener('live-agent:minimize', onMinimize as EventListener);
    window.addEventListener('live-agent:nav-closed', onNavClosed as EventListener);

    return () => {
      window.removeEventListener('live-agent:minimize', onMinimize as EventListener);
      window.removeEventListener('live-agent:nav-closed', onNavClosed as EventListener);
    };
  }, []);

  if (!visible) return null;

  return (
    <button
      onClick={() => {
        setVisible(false);
        window.dispatchEvent(new CustomEvent('live-agent:restore'));
      }}
      className="pointer-events-auto h-auto py-3  px-3 rounded-xl bg-zinc-900 text-white text-[10px] leading-tight flex items-center justify-center shadow-md transition-transform hover:scale-75"
      aria-label="Restore Live AI assistant"
    >
    AI Assistant (minimized)
    </button>
  );
}
