import { useCallback, useEffect, useRef, useState } from 'react';

export interface RecordedAudioPayload {
  audioBase64: string;
  mimeType: string;
}

interface UseVoiceRecorderOptions {
  onRecordingComplete: (audio: RecordedAudioPayload) => void;
  onNoSpeech?: () => void;
  silenceDurationMs?: number;
  maxRecordingMs?: number;
}

export interface StartRecordingOptions {
  maxDurationMs?: number;
  silenceDurationMs?: number;
  silentNoSpeech?: boolean;
}

export interface SpeakTextOptions {
  onFinished?: () => void;
}

function selectSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio recording'));
    reader.readAsDataURL(blob);
  });
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const buffer = new ArrayBuffer(len);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

export function useVoiceRecorder({
  onRecordingComplete,
  onNoSpeech,
  silenceDurationMs = 2000,
  maxRecordingMs = 45000,
}: UseVoiceRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoadingSpeech, setIsLoadingSpeech] = useState(false);
  const [ttsUnavailable, setTtsUnavailable] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const timerIdRef = useRef<number | null>(null);
  const maxTimerIdRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const canceledRef = useRef(false);
  const hasDetectedSpeechRef = useRef(false);
  const audioMonitorActiveRef = useRef(false);
  const silentNoSpeechRef = useRef(false);
  const onCompleteRef = useRef(onRecordingComplete);
  const onNoSpeechRef = useRef(onNoSpeech);

  // Audio playback refs (pre-unlocked Web Audio API primary + HTMLAudio secondary + speechSynthesis fallback)
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const currentBufferSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const speakSeqRef = useRef(0);
  const speechFinishedCallbackRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    onCompleteRef.current = onRecordingComplete;
  }, [onRecordingComplete]);

  useEffect(() => {
    onNoSpeechRef.current = onNoSpeech;
  }, [onNoSpeech]);

  const isRecorderSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const isSynthesisSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    if (!isSynthesisSupported) return;
    const loadVoices = () => {
      voicesRef.current = window.speechSynthesis.getVoices();
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
      window.speechSynthesis.cancel();
    };
  }, [isSynthesisSupported]);

  // Synchronously unlock/resume a dedicated playback AudioContext during any user gesture
  // so async Gemini TTS responses (e.g. follow-up questions after voice recording + API call)
  // always play aloud without hitting browser autoplay expiry.
  const unlockAudio = useCallback(() => {
    const AudioContextCtor = getAudioContextCtor();
    if (!AudioContextCtor) return;
    try {
      let ctx = playbackCtxRef.current;
      if (!ctx || ctx.state === 'closed') {
        ctx = new AudioContextCtor();
        playbackCtxRef.current = ctx;
      }
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer to satisfy strict Safari/iframe gesture unlock
      try {
        const silent = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        // ignore if context is not ready yet
      }
    } catch {
      // ignore
    }
  }, []);

  // Automatically unlock audio on the very first user tap or keypress anywhere in the app
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleFirstGesture = () => {
      unlockAudio();
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [unlockAudio]);

  const cleanupPlaybackResources = useCallback(() => {
    const src = currentBufferSourceRef.current;
    if (src) {
      src.onended = null;
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore if already stopped
      }
      currentBufferSourceRef.current = null;
    }

    const el = currentAudioRef.current;
    if (el) {
      // Detach ALL event listeners BEFORE pausing or clearing src so cleanup never triggers onerror
      el.onplay = null;
      el.onplaying = null;
      el.onended = null;
      el.onerror = null;
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {
        // ignore
      }
      currentAudioRef.current = null;
    }

    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }, []);

  const notifySpeechFinished = useCallback((seqId: number) => {
    if (speakSeqRef.current !== seqId) return;
    const cb = speechFinishedCallbackRef.current;
    speechFinishedCallbackRef.current = null;
    if (cb) {
      window.setTimeout(() => {
        if (speakSeqRef.current === seqId) {
          cb();
        }
      }, 150);
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    speakSeqRef.current += 1;
    speechFinishedCallbackRef.current = null;
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    cleanupPlaybackResources();
    if (isSynthesisSupported) {
      window.speechSynthesis.cancel();
    }
    setIsLoadingSpeech(false);
    setIsSpeaking(false);
    setTtsUnavailable(false);
  }, [cleanupPlaybackResources, isSynthesisSupported]);

  const speakWithBrowserFallback = useCallback(
    (text: string, langCode: string, seqId: number): boolean => {
      if (!isSynthesisSupported || !text.trim()) return false;
      try {
        const voices = voicesRef.current.length
          ? voicesRef.current
          : window.speechSynthesis.getVoices();

        const normalizedTarget = (langCode || 'hi-IN').toLowerCase();
        const baseLang = normalizedTarget.split('-')[0];

        // Strictly match the caller's language so we never silently fail or speak gibberish
        const matchedVoice =
          voices.find((v) => v.lang.toLowerCase() === normalizedTarget) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(`${baseLang}-`)) ||
          voices.find((v) => v.lang.toLowerCase() === baseLang);

        if (!matchedVoice) {
          return false;
        }

        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = matchedVoice.lang || langCode || 'hi-IN';
        utterance.voice = matchedVoice;
        utterance.rate = 0.94;
        utterance.pitch = 1.0;

        let started = false;
        const startTimeout = window.setTimeout(() => {
          if (!started && speakSeqRef.current === seqId) {
            setIsSpeaking(false);
            setTtsUnavailable(true);
            notifySpeechFinished(seqId);
          }
        }, 2500);

        utterance.onstart = () => {
          started = true;
          window.clearTimeout(startTimeout);
          if (speakSeqRef.current === seqId) {
            setTtsUnavailable(false);
            setIsLoadingSpeech(false);
            setIsSpeaking(true);
          }
        };
        utterance.onend = () => {
          window.clearTimeout(startTimeout);
          if (speakSeqRef.current === seqId) {
            setIsSpeaking(false);
            notifySpeechFinished(seqId);
          }
        };
        utterance.onerror = () => {
          window.clearTimeout(startTimeout);
          if (speakSeqRef.current === seqId) {
            setIsSpeaking(false);
            setTtsUnavailable(true);
            notifySpeechFinished(seqId);
          }
        };

        window.speechSynthesis.speak(utterance);
        return true;
      } catch {
        return false;
      }
    },
    [isSynthesisSupported, notifySpeechFinished],
  );

  const playViaWebAudio = useCallback(
    async (audioBytes: Uint8Array<ArrayBuffer>, seqId: number): Promise<boolean> => {
      const AudioContextCtor = getAudioContextCtor();
      if (!AudioContextCtor) return false;
      try {
        let ctx = playbackCtxRef.current;
        if (!ctx || ctx.state === 'closed') {
          ctx = new AudioContextCtor();
          playbackCtxRef.current = ctx;
        }
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        if (ctx.state !== 'running') {
          return false;
        }

        const decoded = await ctx.decodeAudioData(audioBytes.buffer.slice(0));
        if (speakSeqRef.current !== seqId) {
          return true; // Superseded by a newer speech request, not a failure
        }

        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.connect(ctx.destination);
        currentBufferSourceRef.current = source;

        source.onended = () => {
          if (currentBufferSourceRef.current === source) {
            currentBufferSourceRef.current = null;
          }
          if (speakSeqRef.current === seqId) {
            setIsSpeaking(false);
            notifySpeechFinished(seqId);
          }
        };

        setIsLoadingSpeech(false);
        setTtsUnavailable(false);
        setIsSpeaking(true);
        source.start(0);
        return true;
      } catch {
        return false;
      }
    },
    [notifySpeechFinished],
  );

  const playViaHtmlAudio = useCallback(
    async (
      audioBytes: Uint8Array<ArrayBuffer>,
      mimeType: string,
      cleaned: string,
      langCode: string,
      seqId: number,
    ): Promise<boolean> => {
      try {
        const blob = new Blob([audioBytes], { type: mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;

        const audio = new Audio(url);
        currentAudioRef.current = audio;

        const markPlaying = () => {
          if (speakSeqRef.current === seqId) {
            setIsLoadingSpeech(false);
            setTtsUnavailable(false);
            setIsSpeaking(true);
          }
        };

        audio.onplay = markPlaying;
        audio.onplaying = markPlaying;
        audio.onended = () => {
          if (speakSeqRef.current === seqId) {
            setIsSpeaking(false);
            cleanupPlaybackResources();
            notifySpeechFinished(seqId);
          }
        };
        audio.onerror = () => {
          if (speakSeqRef.current === seqId) {
            setIsLoadingSpeech(false);
            setIsSpeaking(false);
            cleanupPlaybackResources();
            const fellBack = speakWithBrowserFallback(cleaned, langCode, seqId);
            if (!fellBack) {
              setTtsUnavailable(true);
              notifySpeechFinished(seqId);
            }
          }
        };

        await audio.play();
        if (speakSeqRef.current === seqId) {
          markPlaying();
        }
        return true;
      } catch {
        cleanupPlaybackResources();
        return false;
      }
    },
    [cleanupPlaybackResources, notifySpeechFinished, speakWithBrowserFallback],
  );

  const speakText = useCallback(
    async (text: string, langCode = 'hi-IN', options?: SpeakTextOptions) => {
      const cleaned = text.trim();
      if (!cleaned) return;

      // Advance sequence ID FIRST so any teardown from previous playback is ignored
      const seqId = speakSeqRef.current + 1;
      speakSeqRef.current = seqId;
      speechFinishedCallbackRef.current = options?.onFinished ?? null;

      if (ttsAbortRef.current) {
        ttsAbortRef.current.abort();
        ttsAbortRef.current = null;
      }
      cleanupPlaybackResources();
      if (isSynthesisSupported) {
        window.speechSynthesis.cancel();
      }

      setTtsUnavailable(false);
      setIsSpeaking(false);
      setIsLoadingSpeech(true);

      const controller = new AbortController();
      ttsAbortRef.current = controller;

      // 1. Primary path: Server-side Gemini TTS (gemini-3.8-flash-lite-tts)
      try {
        const response = await fetch('/api/tts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ text: cleaned, languageCode: langCode }),
          signal: controller.signal,
        });

        if (speakSeqRef.current !== seqId) return;

        const raw = await response.text();
        let payload: { audioBase64?: string; mimeType?: string } | null = null;
        if (raw.trim().startsWith('{')) {
          try {
            payload = JSON.parse(raw) as { audioBase64?: string; mimeType?: string };
          } catch {
            payload = null;
          }
        }

        if (response.ok && payload?.audioBase64) {
          const audioBytes = base64ToUint8Array(payload.audioBase64);

          // Try pre-unlocked Web Audio API first (never blocked after async fetch/recording)
          const playedWebAudio = await playViaWebAudio(audioBytes, seqId);
          if (playedWebAudio || speakSeqRef.current !== seqId) {
            return;
          }

          // Fallback to HTMLAudioElement if Web Audio decode/resume failed
          const playedHtmlAudio = await playViaHtmlAudio(
            audioBytes,
            payload.mimeType || 'audio/wav',
            cleaned,
            langCode,
            seqId,
          );
          if (playedHtmlAudio || speakSeqRef.current !== seqId) {
            return;
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      } finally {
        if (ttsAbortRef.current === controller) {
          ttsAbortRef.current = null;
        }
      }

      if (speakSeqRef.current !== seqId) return;
      setIsLoadingSpeech(false);

      // 2. Fallback path: Browser speechSynthesis (only if matching voice is installed)
      const fallbackStarted = speakWithBrowserFallback(cleaned, langCode, seqId);
      if (!fallbackStarted) {
        setIsSpeaking(false);
        setTtsUnavailable(true);
        notifySpeechFinished(seqId);
      }
    },
    [
      cleanupPlaybackResources,
      isSynthesisSupported,
      notifySpeechFinished,
      playViaHtmlAudio,
      playViaWebAudio,
      speakWithBrowserFallback,
    ],
  );

  const cleanupAudioResources = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (timerIdRef.current !== null) {
      window.clearInterval(timerIdRef.current);
      timerIdRef.current = null;
    }
    if (maxTimerIdRef.current !== null) {
      window.clearTimeout(maxTimerIdRef.current);
      maxTimerIdRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    audioMonitorActiveRef.current = false;
    setAudioLevel(0);
    setRecordingSeconds(0);
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore if already stopping
      }
    }
  }, []);

  const cancelRecording = useCallback(() => {
    canceledRef.current = true;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    } else {
      cleanupAudioResources();
      setIsRecording(false);
    }
  }, [cleanupAudioResources]);

  const startRecording = useCallback(async (options?: StartRecordingOptions): Promise<boolean> => {
    const effectiveMaxMs = options?.maxDurationMs ?? maxRecordingMs;
    const effectiveSilenceMs = options?.silenceDurationMs ?? silenceDurationMs;
    silentNoSpeechRef.current = Boolean(options?.silentNoSpeech);

    setRecorderError(null);
    unlockAudio();
    stopSpeaking();

    if (!isRecorderSupported) {
      if (!silentNoSpeechRef.current) {
        setRecorderError(
          'इस ब्राउज़र में माइक रिकॉर्डिंग उपलब्ध नहीं है। कृपया नीचे लिखकर बताएं। / Voice recording is not supported in this browser. Please type instead.',
        );
      }
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const selectedMime = selectSupportedMimeType();
      const recorder = selectedMime
        ? new MediaRecorder(stream, { mimeType: selectedMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      canceledRef.current = false;
      hasDetectedSpeechRef.current = false;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        cleanupAudioResources();
        setIsRecording(false);
        if (!silentNoSpeechRef.current) {
          setRecorderError(
            'रिकॉर्डिंग में समस्या आई। कृपया दोबारा बोलें या लिखें। / Recording error occurred. Please try again or type instead.',
          );
        }
      };

      recorder.onstop = async () => {
        const wasCanceled = canceledRef.current;
        const heardSpeech = hasDetectedSpeechRef.current;
        const monitorWasActive = audioMonitorActiveRef.current;
        const isSilentNoSpeech = silentNoSpeechRef.current;
        const mimeType = recorder.mimeType || selectedMime || 'audio/webm';
        const recordedChunks = [...chunksRef.current];
        chunksRef.current = [];
        mediaRecorderRef.current = null;

        cleanupAudioResources();
        setIsRecording(false);

        if (wasCanceled) {
          canceledRef.current = false;
          return;
        }

        const audioBlob = new Blob(recordedChunks, { type: mimeType });
        if (audioBlob.size < 400 || (monitorWasActive && !heardSpeech)) {
          if (isSilentNoSpeech) {
            onNoSpeechRef.current?.();
          } else {
            setRecorderError(
              'कोई आवाज़ सुनाई नहीं दी। कृपया बटन दबाकर स्पष्ट बोलें। / No voice heard. Please tap the mic and speak clearly.',
            );
          }
          return;
        }

        try {
          const audioBase64 = await blobToBase64(audioBlob);
          onCompleteRef.current({ audioBase64, mimeType });
        } catch {
          if (isSilentNoSpeech) {
            onNoSpeechRef.current?.();
          } else {
            setRecorderError(
              'ऑडियो पढ़ने में समस्या आई। कृपया दोबारा बोलें या लिखें। / Could not process recording. Please try again or type.',
            );
          }
        }
      };

      const AudioContextCtor = getAudioContextCtor();

      if (AudioContextCtor) {
        try {
          const audioCtx = new AudioContextCtor();
          audioContextRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 1024;
          source.connect(analyser);
          audioMonitorActiveRef.current = true;

          const dataArray = new Uint8Array(analyser.fftSize);
          let silenceStartAt: number | null = null;
          const recordingStartedAt = performance.now();
          const SPEECH_THRESHOLD = 0.02;
          const SILENCE_THRESHOLD = 0.015;
          const INITIAL_NO_SPEECH_TIMEOUT_MS = Math.min(9000, effectiveMaxMs);

          const monitorVolume = () => {
            if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== 'recording') {
              return;
            }
            analyser.getByteTimeDomainData(dataArray);
            let sumSquares = 0;
            for (let i = 0; i < dataArray.length; i += 1) {
              const normalized = (dataArray[i] - 128) / 128;
              sumSquares += normalized * normalized;
            }
            const rms = Math.sqrt(sumSquares / dataArray.length);
            setAudioLevel(Math.min(1, rms * 6));

            const now = performance.now();

            if (rms >= SPEECH_THRESHOLD) {
              hasDetectedSpeechRef.current = true;
              silenceStartAt = null;
            } else if (hasDetectedSpeechRef.current && rms < SILENCE_THRESHOLD) {
              if (silenceStartAt === null) {
                silenceStartAt = now;
              } else if (now - silenceStartAt >= effectiveSilenceMs) {
                stopRecording();
                return;
              }
            } else if (
              !hasDetectedSpeechRef.current &&
              now - recordingStartedAt >= INITIAL_NO_SPEECH_TIMEOUT_MS
            ) {
              stopRecording();
              return;
            }

            rafIdRef.current = requestAnimationFrame(monitorVolume);
          };

          rafIdRef.current = requestAnimationFrame(monitorVolume);
        } catch {
          audioMonitorActiveRef.current = false;
        }
      }

      const startedMs = Date.now();
      timerIdRef.current = window.setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - startedMs) / 1000));
      }, 250);

      maxTimerIdRef.current = window.setTimeout(() => {
        stopRecording();
      }, effectiveMaxMs);

      recorder.start(250);
      setIsRecording(true);
      return true;
    } catch (err) {
      cleanupAudioResources();
      setIsRecording(false);
      if (!silentNoSpeechRef.current) {
        const errName = err instanceof DOMException ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setRecorderError(
            'माइक्रोफोन की अनुमति नहीं मिली। कृपया अनुमति दें या नीचे लिखें। / Microphone permission denied. Please allow access or type instead.',
          );
        } else if (errName === 'NotFoundError') {
          setRecorderError(
            'माइक्रोफोन नहीं मिला। कृपया नीचे लिखकर बताएं। / No microphone found. Please type instead.',
          );
        } else {
          setRecorderError(
            'माइक्रोफोन शुरू नहीं हो सका। कृपया दोबारा दबाएं या नीचे लिखें। / Could not start microphone. Please try again or type instead.',
          );
        }
      }
      return false;
    }
  }, [
    cleanupAudioResources,
    isRecorderSupported,
    maxRecordingMs,
    silenceDurationMs,
    stopRecording,
    stopSpeaking,
    unlockAudio,
  ]);

  useEffect(() => {
    return () => {
      cancelRecording();
      stopSpeaking();
      if (playbackCtxRef.current && playbackCtxRef.current.state !== 'closed') {
        playbackCtxRef.current.close().catch(() => {});
        playbackCtxRef.current = null;
      }
    };
  }, [cancelRecording, stopSpeaking]);

  return {
    isRecording,
    audioLevel,
    recordingSeconds,
    recorderError,
    setRecorderError,
    isSpeaking,
    isLoadingSpeech,
    ttsUnavailable,
    isRecorderSupported,
    isSynthesisSupported,
    unlockAudio,
    startRecording,
    stopRecording,
    cancelRecording,
    speakText,
    stopSpeaking,
  };
}
