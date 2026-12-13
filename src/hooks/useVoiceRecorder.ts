import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SpeakMessageOptions,
  SpeechControllerState,
  SpeechVoiceSource,
  getSpeechState,
  speakMessage,
  stopSpeech,
  subscribeSpeechState,
  unlockSpeechAudio,
  waitForSpeechFinishedWithGap,
} from '../utils/speechController';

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
  onBlocked?: () => void;
}

export type SpeakTextOptions = SpeakMessageOptions;
export type { SpeechVoiceSource };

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

function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

const HARD_MAX_RECORDING_MS = 20000;
const NOISE_CALIBRATION_MS = 500;
const MIN_RECORDING_DURATION_MS = 400;
const MIN_RECORDING_BYTES = 500;
const POST_SPEECH_RECORD_GAP_MS = 300;

export function useVoiceRecorder({
  onRecordingComplete,
  onNoSpeech,
  silenceDurationMs = 2000,
  maxRecordingMs = HARD_MAX_RECORDING_MS,
}: UseVoiceRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const [speechState, setSpeechState] = useState<SpeechControllerState>(() => getSpeechState());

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
  const recordingStartedAtMsRef = useRef(0);
  const startTokenRef = useRef(0);
  const onCompleteRef = useRef(onRecordingComplete);
  const onNoSpeechRef = useRef(onNoSpeech);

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

  const isSynthesisSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  // Subscribe to the single central speech controller (never cancels speech on re-render/unmount)
  useEffect(() => {
    return subscribeSpeechState(setSpeechState);
  }, []);

  // Automatically unlock audio on the very first user tap or keypress anywhere in the app
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleFirstGesture = () => {
      unlockSpeechAudio();
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, []);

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
    startTokenRef.current += 1;
    canceledRef.current = true;
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    chunksRef.current = [];
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onerror = null;
      recorder.onstop = null;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
    }
    cleanupAudioResources();
    setIsRecording(false);
    canceledRef.current = false;
  }, [cleanupAudioResources]);

  const startRecording = useCallback(
    async (options?: StartRecordingOptions): Promise<boolean> => {
      const myToken = startTokenRef.current + 1;
      startTokenRef.current = myToken;

      const requestedMaxMs = options?.maxDurationMs ?? maxRecordingMs;
      const effectiveMaxMs = Math.min(requestedMaxMs, HARD_MAX_RECORDING_MS);
      const effectiveSilenceMs = options?.silenceDurationMs ?? silenceDurationMs;
      silentNoSpeechRef.current = Boolean(options?.silentNoSpeech);

      setRecorderError(null);
      unlockSpeechAudio();

      if (!isRecorderSupported) {
        if (!silentNoSpeechRef.current) {
          setRecorderError(
            'इस ब्राउज़र में माइक रिकॉर्डिंग उपलब्ध नहीं है। कृपया नीचे लिखकर बताएं। / Voice recording is not supported in this browser. Please type instead.',
          );
        }
        options?.onBlocked?.();
        return false;
      }

      // Never start recording until any playing speech has fully finished, plus a 300ms gap
      await waitForSpeechFinishedWithGap(POST_SPEECH_RECORD_GAP_MS);
      if (startTokenRef.current !== myToken) {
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

        if (startTokenRef.current !== myToken) {
          stream.getTracks().forEach((track) => track.stop());
          return false;
        }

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
          if (onNoSpeechRef.current) {
            onNoSpeechRef.current();
          } else if (!silentNoSpeechRef.current) {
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
          const durationMs = Date.now() - recordingStartedAtMsRef.current;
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
          const isEmptyOrTooShort =
            durationMs < MIN_RECORDING_DURATION_MS ||
            audioBlob.size < MIN_RECORDING_BYTES ||
            (monitorWasActive && !heardSpeech);

          if (isEmptyOrTooShort) {
            if (onNoSpeechRef.current) {
              onNoSpeechRef.current();
            } else if (!isSilentNoSpeech) {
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
            if (onNoSpeechRef.current) {
              onNoSpeechRef.current();
            } else if (!isSilentNoSpeech) {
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
            const calibrationSamples: number[] = [];
            let calibrationDone = false;
            let peakDuringCalibration = 0;
            let adaptiveNoiseFloor = 0.012;
            let speechThreshold = 0.025;
            let silenceThreshold = 0.018;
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
              const now = performance.now();
              const elapsed = now - recordingStartedAt;

              // Phase 1: Measure ambient background noise for the first 0.5 seconds
              if (!calibrationDone) {
                calibrationSamples.push(rms);
                if (rms > peakDuringCalibration) {
                  peakDuringCalibration = rms;
                }
                setAudioLevel(Math.min(1, rms * 6));

                if (elapsed >= NOISE_CALIBRATION_MS) {
                  calibrationDone = true;
                  const sorted = [...calibrationSamples].sort((a, b) => a - b);
                  const floorIdx = Math.min(
                    sorted.length - 1,
                    Math.max(0, Math.floor(sorted.length * 0.4)),
                  );
                  const measuredFloor = sorted.length > 0 ? sorted[floorIdx] : 0.012;
                  adaptiveNoiseFloor = Math.min(0.22, Math.max(0.008, measuredFloor));
                  speechThreshold = Math.max(0.022, adaptiveNoiseFloor * 1.85 + 0.012);
                  silenceThreshold = Math.max(0.016, adaptiveNoiseFloor * 1.4 + 0.008);

                  if (peakDuringCalibration >= speechThreshold) {
                    hasDetectedSpeechRef.current = true;
                  }
                }

                rafIdRef.current = requestAnimationFrame(monitorVolume);
                return;
              }

              const aboveFloor = Math.max(0, rms - adaptiveNoiseFloor * 0.8);
              setAudioLevel(Math.min(1, aboveFloor * 7));

              // Phase 2: Adaptive silence detection relative to measured noise floor
              if (rms >= speechThreshold) {
                hasDetectedSpeechRef.current = true;
                silenceStartAt = null;
              } else if (hasDetectedSpeechRef.current && rms <= silenceThreshold) {
                if (silenceStartAt === null) {
                  silenceStartAt = now;
                } else if (now - silenceStartAt >= effectiveSilenceMs) {
                  stopRecording();
                  return;
                }
              } else if (
                !hasDetectedSpeechRef.current &&
                elapsed >= INITIAL_NO_SPEECH_TIMEOUT_MS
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
        recordingStartedAtMsRef.current = startedMs;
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
        if (startTokenRef.current === myToken) {
          options?.onBlocked?.();
        }
        return false;
      }
    },
    [cleanupAudioResources, isRecorderSupported, maxRecordingMs, silenceDurationMs, stopRecording],
  );

  // Only clean up microphone recording on unmount — NEVER cancel speech playback on re-render/unmount
  useEffect(() => {
    return () => {
      cancelRecording();
    };
  }, [cancelRecording]);

  return {
    isRecording,
    audioLevel,
    recordingSeconds,
    recorderError,
    setRecorderError,
    isSpeaking: speechState.isSpeaking,
    isLoadingSpeech: speechState.isLoadingSpeech,
    ttsUnavailable: speechState.ttsUnavailable,
    voiceSource: speechState.voiceSource,
    isRecorderSupported,
    isSynthesisSupported,
    unlockAudio: unlockSpeechAudio,
    startRecording,
    stopRecording,
    cancelRecording,
    speakText: speakMessage,
    stopSpeaking: stopSpeech,
  };
}
