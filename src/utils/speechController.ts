import { toNaturalSpeechText } from './speechFormatter';

export type SpeechVoiceSource = 'gemini' | 'device';

export interface SpeechControllerState {
  isSpeaking: boolean;
  isLoadingSpeech: boolean;
  ttsUnavailable: boolean;
  voiceSource: SpeechVoiceSource | null;
}

export interface SpeakMessageOptions {
  onFinished?: () => void;
  hindiFallbackText?: string;
  browserOnly?: boolean;
}

type SpeechStateListener = (state: SpeechControllerState) => void;

const MAX_BROWSER_CHUNK_CHARS = 150;
const FALLBACK_TTS_PAUSE_MS = 300;
const CHROME_KEEPALIVE_INTERVAL_MS = 10000;
const POST_SPEECH_GAP_MS = 300;

const SUPPORTED_SPEECH_LOCALES: Record<string, string> = {
  hi: 'hi-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  bn: 'bn-IN',
  mr: 'mr-IN',
  gu: 'gu-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  pa: 'pa-IN',
  en: 'en-IN',
};

function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function normalizeSpeechLocale(langCode: string): string {
  const cleaned = (langCode || 'hi-IN').trim().replace('_', '-');
  const base = cleaned.toLowerCase().split('-')[0];
  return SUPPORTED_SPEECH_LOCALES[base] || cleaned || 'hi-IN';
}

function findVoiceForLocale(
  voices: SpeechSynthesisVoice[],
  locale: string,
): SpeechSynthesisVoice | undefined {
  const normalized = locale.toLowerCase().replace('_', '-');
  const base = normalized.split('-')[0];
  return (
    voices.find((v) => v.lang.toLowerCase().replace('_', '-') === normalized) ||
    voices.find((v) => v.lang.toLowerCase().replace('_', '-').startsWith(`${base}-`)) ||
    voices.find((v) => v.lang.toLowerCase().replace('_', '-') === base)
  );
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

function hasKnownContainerHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // RIFF (WAV)
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    return true;
  }
  // ID3 or MP3 frame sync
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return true;
  }
  // OggS / fLaC
  if (
    (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) ||
    (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43)
  ) {
    return true;
  }
  return false;
}

function wrapPcm16AsWav(
  pcmBytes: Uint8Array<ArrayBuffer>,
  sampleRate: number,
): Uint8Array<ArrayBuffer> {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBytes.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  new Uint8Array(buffer, 44).set(pcmBytes);
  return new Uint8Array(buffer);
}

function normalizePlayableAudioBytes(
  bytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
): { bytes: Uint8Array<ArrayBuffer>; mimeType: string } {
  const lower = (mimeType || '').toLowerCase();
  const isRawPcm =
    (lower.includes('pcm') || lower.includes('l16')) && !hasKnownContainerHeader(bytes);
  if (isRawPcm) {
    const rateMatch = lower.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
    return {
      bytes: wrapPcm16AsWav(bytes, sampleRate),
      mimeType: 'audio/wav',
    };
  }
  return { bytes, mimeType: mimeType || 'audio/wav' };
}

function splitLongTextByLimit(text: string, maxChars: number): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  // First try splitting at clause punctuation (commas, semicolons, dashes)
  const clauseParts = trimmed
    .split(/(?<=[,،;:—–])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const packed: string[] = [];
  let buffer = '';

  const flushBuffer = () => {
    if (buffer.trim()) {
      packed.push(buffer.trim());
    }
    buffer = '';
  };

  const pushOversizedByWords = (segment: string) => {
    const words = segment.split(/\s+/).filter(Boolean);
    let wordBuf = '';
    for (const word of words) {
      if (!wordBuf) {
        if (word.length <= maxChars) {
          wordBuf = word;
        } else {
          // Single unbroken token longer than maxChars: slice cleanly
          for (let i = 0; i < word.length; i += maxChars) {
            packed.push(word.slice(i, i + maxChars));
          }
        }
      } else if (wordBuf.length + 1 + word.length <= maxChars) {
        wordBuf = `${wordBuf} ${word}`;
      } else {
        packed.push(wordBuf);
        if (word.length <= maxChars) {
          wordBuf = word;
        } else {
          wordBuf = '';
          for (let i = 0; i < word.length; i += maxChars) {
            packed.push(word.slice(i, i + maxChars));
          }
        }
      }
    }
    if (wordBuf) {
      packed.push(wordBuf);
    }
  };

  for (const part of clauseParts) {
    if (part.length > maxChars) {
      flushBuffer();
      pushOversizedByWords(part);
      continue;
    }
    if (!buffer) {
      buffer = part;
    } else if (buffer.length + 1 + part.length <= maxChars) {
      buffer = `${buffer} ${part}`;
    } else {
      flushBuffer();
      buffer = part;
    }
  }
  flushBuffer();

  return packed;
}

function splitIntoSpeechChunks(text: string, maxChars = MAX_BROWSER_CHUNK_CHARS): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences: string[] = [];
  let current = '';

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    current += ch;

    const isStrongBoundary = ch === '।' || ch === '॥' || ch === '!' || ch === '?' || ch === '؟';
    let isDotBoundary = false;

    if (ch === '.') {
      const next = cleaned[i + 1];
      const atEndOrSpace = next === undefined || /\s/.test(next);
      if (atEndOrSpace) {
        const trimmedBeforeDot = current.slice(0, -1).trim();
        const lastToken = trimmedBeforeDot.split(/\s+/).pop() || '';
        const isShortAbbrev =
          /^(?:[A-Za-z]|[A-Za-z]\.[A-Za-z]|Dr|Mr|Mrs|Ms|St|No|e\.g|i\.e|\d+)$/i.test(lastToken);
        if (!isShortAbbrev) {
          isDotBoundary = true;
        }
      }
    }

    if (isStrongBoundary || isDotBoundary) {
      while (
        i + 1 < cleaned.length &&
        (cleaned[i + 1] === '.' ||
          cleaned[i + 1] === '!' ||
          cleaned[i + 1] === '?' ||
          cleaned[i + 1] === '।' ||
          cleaned[i + 1] === '॥')
      ) {
        i += 1;
        current += cleaned[i];
      }
      const chunk = current.trim();
      if (chunk) {
        sentences.push(chunk);
      }
      current = '';
    }
  }

  const tail = current.trim();
  if (tail) {
    sentences.push(tail);
  }

  const rawList = sentences.length > 0 ? sentences : [cleaned];
  const chunks: string[] = [];
  for (const sentence of rawList) {
    chunks.push(...splitLongTextByLimit(sentence, maxChars));
  }
  return chunks.filter(Boolean);
}

// ============================================================================
// Singleton module-level speech state (immune to React re-renders/scroll/focus)
// ============================================================================

let state: SpeechControllerState = {
  isSpeaking: false,
  isLoadingSpeech: false,
  ttsUnavailable: false,
  voiceSource: null,
};

const listeners = new Set<SpeechStateListener>();
let idleWaiters: Array<() => void> = [];

let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesListenerAttached = false;
let playbackCtx: AudioContext | null = null;
let currentBufferSource: AudioBufferSourceNode | null = null;
let currentAudio: HTMLAudioElement | null = null;
let currentAudioUrl: string | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let ttsAbortController: AbortController | null = null;
let speakSeqId = 0;
let pendingFinishedCallback: (() => void) | null = null;
let queueTimerId: number | null = null;
let startTimeoutId: number | null = null;
let finishedTimerId: number | null = null;
let chromeKeepAliveId: number | null = null;
let lastSpeechEndedAt = 0;

function emitState(patch: Partial<SpeechControllerState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener(state);
  }
}

function resolveIdleWaiters() {
  if (idleWaiters.length === 0) return;
  const waiters = idleWaiters;
  idleWaiters = [];
  for (const resolve of waiters) {
    resolve();
  }
}

function ensureVoicesListener() {
  if (voicesListenerAttached || !isSpeechSynthesisSupported()) return;
  voicesListenerAttached = true;
  const refresh = () => {
    try {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) {
        cachedVoices = list;
      }
    } catch {
      // ignore
    }
  };
  refresh();
  window.speechSynthesis.addEventListener?.('voiceschanged', refresh);
}

function clearAllSpeechTimers() {
  if (queueTimerId !== null) {
    window.clearTimeout(queueTimerId);
    queueTimerId = null;
  }
  if (startTimeoutId !== null) {
    window.clearTimeout(startTimeoutId);
    startTimeoutId = null;
  }
  if (finishedTimerId !== null) {
    window.clearTimeout(finishedTimerId);
    finishedTimerId = null;
  }
  if (chromeKeepAliveId !== null) {
    window.clearInterval(chromeKeepAliveId);
    chromeKeepAliveId = null;
  }
}

function clearChromeKeepAlive() {
  if (chromeKeepAliveId !== null) {
    window.clearInterval(chromeKeepAliveId);
    chromeKeepAliveId = null;
  }
}

function cleanupPlaybackNodes() {
  clearAllSpeechTimers();
  activeUtterance = null;

  if (currentBufferSource) {
    currentBufferSource.onended = null;
    try {
      currentBufferSource.stop();
      currentBufferSource.disconnect();
    } catch {
      // ignore if already stopped
    }
    currentBufferSource = null;
  }

  if (currentAudio) {
    currentAudio.onplay = null;
    currentAudio.onplaying = null;
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.oncanplaythrough = null;
    try {
      currentAudio.pause();
      currentAudio.removeAttribute('src');
      currentAudio.load();
    } catch {
      // ignore
    }
    currentAudio = null;
  }

  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
  }
}

/**
 * Internal halt function — ONLY called by speakMessage (when a new message starts)
 * or stopSpeech (when the user presses Stop).
 */
function haltAllPlaybackInternal() {
  if (ttsAbortController) {
    ttsAbortController.abort();
    ttsAbortController = null;
  }
  cleanupPlaybackNodes();
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function finishSpeechSequence(seqId: number, markUnavailable = false) {
  if (speakSeqId !== seqId) return;
  clearChromeKeepAlive();
  activeUtterance = null;
  lastSpeechEndedAt = performance.now();

  emitState({
    isLoadingSpeech: false,
    isSpeaking: false,
    ...(markUnavailable ? { ttsUnavailable: true } : {}),
  });

  resolveIdleWaiters();

  const cb = pendingFinishedCallback;
  pendingFinishedCallback = null;
  if (cb) {
    if (finishedTimerId !== null) {
      window.clearTimeout(finishedTimerId);
    }
    // Wait full 300ms gap after speech finishes before invoking onFinished (e.g. auto-recording)
    finishedTimerId = window.setTimeout(() => {
      finishedTimerId = null;
      if (speakSeqId === seqId) {
        cb();
      }
    }, POST_SPEECH_GAP_MS);
  }
}

async function waitForBrowserVoices(
  seqId: number,
  timeoutMs = 1500,
): Promise<SpeechSynthesisVoice[]> {
  if (!isSpeechSynthesisSupported()) return [];
  ensureVoicesListener();

  const immediate = window.speechSynthesis.getVoices();
  if (immediate.length > 0) {
    cachedVoices = immediate;
    return immediate;
  }
  if (cachedVoices.length > 0) {
    return cachedVoices;
  }

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    let pollId: number | null = null;
    let timeoutId: number | null = null;

    const finish = (voices: SpeechSynthesisVoice[]) => {
      if (settled) return;
      settled = true;
      if (pollId !== null) window.clearInterval(pollId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      window.speechSynthesis.removeEventListener?.('voiceschanged', onVoicesChanged);
      if (voices.length > 0) {
        cachedVoices = voices;
      }
      resolve(voices);
    };

    const check = () => {
      if (speakSeqId !== seqId) {
        finish([]);
        return;
      }
      const loaded = window.speechSynthesis.getVoices();
      if (loaded.length > 0) {
        finish(loaded);
      }
    };

    const onVoicesChanged = () => check();
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoicesChanged);
    pollId = window.setInterval(check, 80);
    timeoutId = window.setTimeout(() => {
      finish(window.speechSynthesis.getVoices());
    }, timeoutMs);
  });
}

async function speakViaBrowserSynthesis(
  text: string,
  langCode: string,
  seqId: number,
  hindiFallbackText?: string,
): Promise<boolean> {
  if (!isSpeechSynthesisSupported() || !text.trim()) return false;

  try {
    // 1. Wait until browser voices are loaded
    const voices = await waitForBrowserVoices(seqId, 1500);
    if (speakSeqId !== seqId) return true;

    const targetLocale = normalizeSpeechLocale(langCode);
    const baseLang = targetLocale.toLowerCase().split('-')[0];

    // Pick device voice matching caller's language; if absent, speak Hindi version with hi-IN
    let selectedVoice = findVoiceForLocale(voices, targetLocale);
    let spokenText = text;
    let spokenLocale = targetLocale;

    if (!selectedVoice) {
      const cleanedHindi = hindiFallbackText?.trim() || '';
      const hindiVoice = findVoiceForLocale(voices, 'hi-IN');
      if (baseLang !== 'hi' && cleanedHindi && hindiVoice) {
        selectedVoice = hindiVoice;
        spokenText = cleanedHindi;
        spokenLocale = 'hi-IN';
      } else {
        return false;
      }
    }

    // 2. Split text into chunks of at most 150 characters
    const chunks = splitIntoSpeechChunks(spokenText, MAX_BROWSER_CHUNK_CHARS);
    if (chunks.length === 0) return false;

    // 3. Clean pause before starting browser queue
    cleanupPlaybackNodes();
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }

    await new Promise<void>((resolve) => {
      queueTimerId = window.setTimeout(() => {
        queueTimerId = null;
        resolve();
      }, FALLBACK_TTS_PAUSE_MS);
    });

    if (speakSeqId !== seqId) return true;

    // 4. Chrome workaround: pause() then resume() every 10s while speaking so Chrome never cuts long speech
    clearChromeKeepAlive();
    chromeKeepAliveId = window.setInterval(() => {
      if (speakSeqId !== seqId) {
        clearChromeKeepAlive();
        return;
      }
      try {
        if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
          window.speechSynthesis.pause();
          window.speechSynthesis.resume();
        }
      } catch {
        // ignore
      }
    }, CHROME_KEEPALIVE_INTERVAL_MS);

    let anyChunkStarted = false;

    const speakChunkAt = (index: number) => {
      if (speakSeqId !== seqId) {
        clearChromeKeepAlive();
        return;
      }

      if (index >= chunks.length) {
        finishSpeechSequence(seqId, false);
        return;
      }

      const chunk = chunks[index];
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = spokenLocale;
      utterance.voice = selectedVoice;
      utterance.rate = 0.94;
      utterance.pitch = 1.0;
      activeUtterance = utterance;

      let thisChunkStarted = false;
      if (startTimeoutId !== null) {
        window.clearTimeout(startTimeoutId);
      }
      startTimeoutId = window.setTimeout(() => {
        startTimeoutId = null;
        if (!thisChunkStarted && speakSeqId === seqId) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // ignore
          }
          finishSpeechSequence(seqId, !anyChunkStarted);
        }
      }, 4000);

      utterance.onstart = () => {
        thisChunkStarted = true;
        anyChunkStarted = true;
        if (startTimeoutId !== null) {
          window.clearTimeout(startTimeoutId);
          startTimeoutId = null;
        }
        if (speakSeqId === seqId) {
          emitState({
            ttsUnavailable: false,
            isLoadingSpeech: false,
            isSpeaking: true,
            voiceSource: 'device',
          });
        }
      };

      utterance.onend = () => {
        if (startTimeoutId !== null) {
          window.clearTimeout(startTimeoutId);
          startTimeoutId = null;
        }
        if (speakSeqId !== seqId) return;
        if (index + 1 < chunks.length) {
          queueTimerId = window.setTimeout(() => {
            queueTimerId = null;
            speakChunkAt(index + 1);
          }, 180);
        } else {
          finishSpeechSequence(seqId, false);
        }
      };

      utterance.onerror = (event) => {
        if (startTimeoutId !== null) {
          window.clearTimeout(startTimeoutId);
          startTimeoutId = null;
        }
        if (speakSeqId !== seqId) return;
        if (event.error === 'canceled' || event.error === 'interrupted') {
          return;
        }
        finishSpeechSequence(seqId, !anyChunkStarted);
      };

      window.speechSynthesis.speak(utterance);
    };

    speakChunkAt(0);
    return true;
  } catch {
    clearChromeKeepAlive();
    return false;
  }
}

async function playGeminiViaWebAudio(
  audioBytes: Uint8Array<ArrayBuffer>,
  seqId: number,
): Promise<boolean> {
  const AudioContextCtor = getAudioContextCtor();
  if (!AudioContextCtor) return false;

  try {
    if (!playbackCtx || playbackCtx.state === 'closed') {
      playbackCtx = new AudioContextCtor();
    }
    if (playbackCtx.state === 'suspended') {
      await playbackCtx.resume();
    }
    if (playbackCtx.state !== 'running') {
      return false;
    }

    // Decode the ENTIRE downloaded audio buffer before starting playback in one piece
    const decoded = await playbackCtx.decodeAudioData(audioBytes.buffer.slice(0));
    if (speakSeqId !== seqId) {
      return true;
    }

    cleanupPlaybackNodes();

    const source = playbackCtx.createBufferSource();
    source.buffer = decoded;
    source.connect(playbackCtx.destination);
    currentBufferSource = source;

    source.onended = () => {
      if (currentBufferSource === source) {
        currentBufferSource = null;
      }
      if (speakSeqId === seqId) {
        finishSpeechSequence(seqId, false);
      }
    };

    emitState({
      isLoadingSpeech: false,
      ttsUnavailable: false,
      isSpeaking: true,
      voiceSource: 'gemini',
    });

    source.start(0);
    return true;
  } catch {
    return false;
  }
}

async function playGeminiViaHtmlAudio(
  audioBytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
  cleaned: string,
  langCode: string,
  seqId: number,
  hindiFallbackText?: string,
): Promise<boolean> {
  try {
    cleanupPlaybackNodes();

    const blob = new Blob([audioBytes], { type: mimeType || 'audio/wav' });
    const url = URL.createObjectURL(blob);
    currentAudioUrl = url;

    const audio = new Audio();
    audio.preload = 'auto';
    audio.src = url;
    currentAudio = audio;

    // Wait until full audio is buffered/decoded and ready to play in one piece
    const readyToPlay = await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(loadTimeout);
        audio.oncanplaythrough = null;
        audio.onerror = null;
        resolve(ok);
      };
      const loadTimeout = window.setTimeout(() => finish(audio.readyState >= 2), 3000);
      audio.oncanplaythrough = () => finish(true);
      audio.onerror = () => finish(false);
      audio.load();
    });

    if (speakSeqId !== seqId) {
      cleanupPlaybackNodes();
      return true;
    }
    if (!readyToPlay) {
      cleanupPlaybackNodes();
      return false;
    }

    const markPlaying = () => {
      if (speakSeqId === seqId) {
        emitState({
          isLoadingSpeech: false,
          ttsUnavailable: false,
          isSpeaking: true,
          voiceSource: 'gemini',
        });
      }
    };

    audio.onplay = markPlaying;
    audio.onplaying = markPlaying;
    audio.onended = () => {
      if (speakSeqId === seqId) {
        cleanupPlaybackNodes();
        finishSpeechSequence(seqId, false);
      }
    };
    audio.onerror = () => {
      if (speakSeqId === seqId) {
        cleanupPlaybackNodes();
        void speakViaBrowserSynthesis(cleaned, langCode, seqId, hindiFallbackText).then(
          (fellBack) => {
            if (!fellBack && speakSeqId === seqId) {
              finishSpeechSequence(seqId, true);
            }
          },
        );
      }
    };

    await audio.play();
    if (speakSeqId === seqId) {
      markPlaying();
    }
    return true;
  } catch {
    cleanupPlaybackNodes();
    return false;
  }
}

// ============================================================================
// Public Central Speech API
// ============================================================================

export function getSpeechState(): SpeechControllerState {
  return state;
}

export function subscribeSpeechState(listener: SpeechStateListener): () => void {
  ensureVoicesListener();
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Unlocks Web Audio on first user gesture without interrupting active playback.
 */
export function unlockSpeechAudio(): void {
  ensureVoicesListener();
  const AudioContextCtor = getAudioContextCtor();
  if (!AudioContextCtor) return;

  try {
    if (!playbackCtx || playbackCtx.state === 'closed') {
      playbackCtx = new AudioContextCtor();
    }
    // Never disturb an already-running AudioContext (especially while speech is playing)
    if (playbackCtx.state === 'running') {
      return;
    }
    if (playbackCtx.state === 'suspended') {
      void playbackCtx.resume().catch(() => {});
    }
    try {
      const silent = playbackCtx.createBuffer(1, 1, 22050);
      const src = playbackCtx.createBufferSource();
      src.buffer = silent;
      src.connect(playbackCtx.destination);
      src.start(0);
    } catch {
      // ignore if context is not ready yet
    }
  } catch {
    // ignore
  }
}

/**
 * Stops speech ONLY when explicitly requested by the user pressing Stop (or leaving a screen).
 */
export function stopSpeech(): void {
  speakSeqId += 1;
  pendingFinishedCallback = null;
  haltAllPlaybackInternal();
  lastSpeechEndedAt = performance.now();
  emitState({
    isLoadingSpeech: false,
    isSpeaking: false,
    ttsUnavailable: false,
  });
  resolveIdleWaiters();
}

/**
 * Waits until any active speech has completely finished, plus at least `gapMs` (default 300ms),
 * so recording never starts before speech finishes or clips the last word.
 */
export async function waitForSpeechFinishedWithGap(gapMs = POST_SPEECH_GAP_MS): Promise<void> {
  if (state.isLoadingSpeech || state.isSpeaking) {
    await new Promise<void>((resolve) => {
      idleWaiters.push(resolve);
    });
  }

  if (lastSpeechEndedAt > 0) {
    const elapsed = performance.now() - lastSpeechEndedAt;
    const remaining = gapMs - elapsed;
    if (remaining > 0) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, remaining);
      });
    }
  }
}

/**
 * THE ONE central speech function for the entire application.
 * Routes every spoken message (Gemini TTS, browser speechSynthesis, offline prompts,
 * error prompts, confirmation prompts) through one single-voice queue.
 */
export async function speakMessage(
  text: string,
  langCode = 'hi-IN',
  options?: SpeakMessageOptions,
): Promise<void> {
  const cleaned = toNaturalSpeechText(text, langCode) || text.trim();
  if (!cleaned) {
    options?.onFinished?.();
    return;
  }

  const rawHindiFallback = options?.hindiFallbackText?.trim();
  const hindiFallbackText = rawHindiFallback
    ? toNaturalSpeechText(rawHindiFallback, 'hi-IN') || rawHindiFallback
    : undefined;

  // Advance sequence ID FIRST and stop any previous message cleanly
  const seqId = speakSeqId + 1;
  speakSeqId = seqId;
  pendingFinishedCallback = options?.onFinished ?? null;

  haltAllPlaybackInternal();

  emitState({
    ttsUnavailable: false,
    isSpeaking: false,
    isLoadingSpeech: true,
    voiceSource: null,
  });

  // 1. Primary path: Gemini TTS (download & decode full audio, then play in one piece)
  if (!options?.browserOnly) {
    const controller = new AbortController();
    ttsAbortController = controller;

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

      if (speakSeqId !== seqId) return;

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
        const rawBytes = base64ToUint8Array(payload.audioBase64);
        const normalized = normalizePlayableAudioBytes(rawBytes, payload.mimeType || 'audio/wav');

        const playedWebAudio = await playGeminiViaWebAudio(normalized.bytes, seqId);
        if (playedWebAudio || speakSeqId !== seqId) {
          return;
        }

        const playedHtmlAudio = await playGeminiViaHtmlAudio(
          normalized.bytes,
          normalized.mimeType,
          cleaned,
          langCode,
          seqId,
          hindiFallbackText,
        );
        if (playedHtmlAudio || speakSeqId !== seqId) {
          return;
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
    } finally {
      if (ttsAbortController === controller) {
        ttsAbortController = null;
      }
    }
  }

  if (speakSeqId !== seqId) return;

  // 2. Fallback path: Browser speechSynthesis (<=150-char queued chunks + Chrome 10s keep-alive)
  const fallbackStarted = await speakViaBrowserSynthesis(
    cleaned,
    langCode,
    seqId,
    hindiFallbackText,
  );
  if (speakSeqId !== seqId) return;

  if (!fallbackStarted) {
    finishSpeechSequence(seqId, true);
  }
}
