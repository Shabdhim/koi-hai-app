import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createDelhiDemoRequests, resolveDelhiCoords } from './src/data/delhiDemoData';
import type {
  DashboardRequest,
  DelhiCoords,
  OfflineModeSource,
  RequestStatus,
} from './src/types/emergency';
import { analyzeWithOfflineKeywords } from './src/utils/offlineFallback';
import { numberToSpokenWords, toNaturalSpeechText } from './src/utils/speechFormatter';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const VALID_NEED_TYPES = ['rescue', 'medical', 'food', 'water', 'shelter', 'police'] as const;
const VALID_REQUEST_STATUSES: readonly RequestStatus[] = ['new', 'dispatched', 'resolved'];
const MAX_STORED_REPORTS = 500;
const REPORTS_DATA_DIR = path.resolve(__dirname, 'data');
const REPORTS_FILE_PATH = path.join(REPORTS_DATA_DIR, 'reports.json');

type NeedType = (typeof VALID_NEED_TYPES)[number];

interface EmergencyAnalysis {
  transcript: string;
  translation_hi: string;
  translation_en: string;
  detectedLanguageCode: string;
  detectedLanguageName: string;
  needType: NeedType;
  peopleCount: string;
  specialCases: string;
  location: string;
  isLocationClear: boolean;
  urgencyScore: number;
  spokenSummary: string;
  speechSummary?: string;
  englishSummary: string;
  locationFollowUpQuestion: string;
  speechFollowUpQuestion?: string;
  callerLocationExample: string;
  confirmationSpokenMessage: string;
  speechConfirmationMessage?: string;
}

interface TranslationResult {
  translation_hi: string;
  translation_en: string;
  location?: string;
  specialCases?: string;
}

const DEFAULT_HINDI_FOLLOWUP = 'आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?';
const DEFAULT_HINDI_CONFIRM =
  'आपकी जानकारी पक्की हो गई है। कृपया शांत रहें और ज़रूरत हो तो 112 पर कॉल करें।';
const FRIENDLY_ERROR =
  'कुछ गड़बड़ हुई, कृपया दोबारा कोशिश करें / Something went wrong, please try again';

function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey.length > 0);
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedTtsAiClient: GoogleGenAI | null = null;
let cachedTtsAiKey = '';

function getTtsAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedTtsAiClient || cachedTtsAiKey !== apiKey) {
    cachedTtsAiKey = apiKey;
    cachedTtsAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAiClient;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(`${label} timed out after ${ms}ms`) as Error & {
            status?: number;
          };
          timeoutErr.status = 504;
          reject(timeoutErr);
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function getErrorStatus(error: unknown): number {
  if (typeof error === 'object' && error !== null) {
    if ('status' in error) {
      const s = Number((error as { status?: number }).status);
      if (Number.isFinite(s) && s > 0) return s;
    }
    if ('code' in error) {
      const c = Number((error as { code?: number }).code);
      if (Number.isFinite(c) && c > 0) return c;
    }
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('timed out')) return 504;
  if (msg.includes('"code":503') || msg.includes(' 503') || msg.includes('UNAVAILABLE')) return 503;
  if (msg.includes('"code":429') || msg.includes(' 429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return 429;
  }
  if (msg.includes('"code":403') || msg.includes('PERMISSION_DENIED')) return 403;
  return 0;
}

const PRIMARY_GEMINI_MODEL = 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-3.1-flash-lite';
const GEMINI_TIMEOUT_MS = 15000;
const GEMINI_RETRY_DELAY_MS = 2000;

function shouldRetryOrFallback(error: unknown): boolean {
  const status = getErrorStatus(error);
  // Retry/fallback on 429, 503, >15s timeout (504), transient 5xx, or network errors (0)
  return (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    status === 502 ||
    status === 500 ||
    status === 0
  );
}

interface GeminiAttemptSpec {
  model: string;
  useLowThinking: boolean;
  timeoutMs: number;
  retryDelayAfterMs: number;
}

const GEMINI_RELIABLE_ATTEMPTS: readonly GeminiAttemptSpec[] = [
  {
    model: PRIMARY_GEMINI_MODEL,
    useLowThinking: true,
    timeoutMs: GEMINI_TIMEOUT_MS,
    retryDelayAfterMs: GEMINI_RETRY_DELAY_MS,
  },
  {
    model: PRIMARY_GEMINI_MODEL,
    useLowThinking: true,
    timeoutMs: GEMINI_TIMEOUT_MS,
    retryDelayAfterMs: 0,
  },
  {
    model: FALLBACK_GEMINI_MODEL,
    useLowThinking: false,
    timeoutMs: GEMINI_TIMEOUT_MS,
    retryDelayAfterMs: 0,
  },
];

function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(';')[0].trim().toLowerCase();
  const allowed = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/mp3',
    'audio/ogg',
    'audio/wav',
    'audio/x-wav',
    'audio/aac',
    'audio/flac',
  ]);
  if (allowed.has(base)) {
    return base === 'audio/x-wav' ? 'audio/wav' : base;
  }
  return 'audio/webm';
}

const EMERGENCY_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    transcript: {
      type: Type.STRING,
      description:
        'Accurate verbatim transcription of what the user just spoke in this audio clip (or the text they typed), written in the native script of the language they spoke. Empty string if no speech was audible.',
    },
    translation_hi: {
      type: Type.STRING,
      description:
        'ALWAYS required: A clear, complete Hindi (Devanagari) translation of the caller FULL combined spoken text (including any merged follow-up). Even if the caller spoke in English, Hinglish, Hindi, Tamil, Bengali, or any other language, always provide the full natural Devanagari Hindi text here. Never leave empty if speech/text was provided.',
    },
    translation_en: {
      type: Type.STRING,
      description:
        'ALWAYS required: A clear, complete English translation of the caller FULL combined spoken text (including any merged follow-up). Even if the caller spoke in Hindi, Hinglish, English, Tamil, Bengali, or any other language, always provide the full natural English text here. Never leave empty if speech/text was provided.',
    },
    detectedLanguageCode: {
      type: Type.STRING,
      description:
        'BCP-47 language code of the language spoken/written by the user (e.g., "hi-IN", "en-IN", "ta-IN", "te-IN", "bn-IN", "mr-IN", "gu-IN", "kn-IN", "ml-IN", "pa-IN", "ur-IN", "or-IN", "as-IN").',
    },
    detectedLanguageName: {
      type: Type.STRING,
      description:
        'Readable bilingual name of the detected language, e.g. "हिंदी · Hindi", "தமிழ் · Tamil", "বাংলা · Bengali", "मराठी · Marathi", "English".',
    },
    needType: {
      type: Type.STRING,
      enum: ['rescue', 'medical', 'food', 'water', 'shelter', 'police'],
      description: 'Primary emergency category.',
    },
    peopleCount: {
      type: Type.STRING,
      description: 'Number of people needing help.',
    },
    specialCases: {
      type: Type.STRING,
      description:
        'Special vulnerabilities or conditions written STRICTLY in Hindi (Devanagari) and English ONLY as "<Hindi> / <English>" (never in any other regional language). If none, return "कोई विशेष मामला नहीं / None mentioned".',
    },
    location: {
      type: Type.STRING,
      description:
        'Extracted location, landmark, village, mohalla, road, or area written STRICTLY in Hindi (Devanagari) and English ONLY as "<Hindi> / <English>" (transliterate/translate regional scripts into Devanagari Hindi and English; never output Tamil, Bengali, Telugu, Marathi, Punjabi, Urdu, etc. script here). If missing/vague, return "स्थान नहीं बताया / Not mentioned".',
    },
    isLocationClear: {
      type: Type.BOOLEAN,
      description:
        'True ONLY if a specific, identifiable location (village, neighborhood/mohalla, street/road, landmark, station, colony, or city area) was provided across the full conversation. False if location is missing, vague, or unclear.',
    },
    urgencyScore: {
      type: Type.INTEGER,
      description: 'Urgency score from 1 (low) to 5 (critical).',
    },
    spokenSummary: {
      type: Type.STRING,
      description:
        'Short, calm, natural 1-2 sentence confirmation summary written strictly in the SAME language the user spoke, ending with "Is this information correct?" in that language.',
    },
    speechSummary: {
      type: Type.STRING,
      description:
        'SEPARATE speech-only version of the summary for voice read-back, written strictly in the caller language ONLY like a warm, calm human helpline operator. Short sentences, NO slashes, NO English translation (unless caller spoke English), NO labels like "Type of help:" or "स्थान:", NO brackets, NO emojis, NO reference codes, NO urgency scores, and ALL numbers written naturally as words (e.g. "दो लोग", "छह लोग", not "2" or "6"). Hindi example: "ठीक है, मैंने समझ लिया। लक्ष्मी नगर में छह लोग फँसे हैं, जिनमें दो छोटे बच्चे हैं। मदद भेजी जा रही है। क्या यह सही है?"',
    },
    englishSummary: {
      type: Type.STRING,
      description: 'Short 1-sentence English summary of the emergency.',
    },
    locationFollowUpQuestion: {
      type: Type.STRING,
      description:
        'The question "Which village, neighborhood, or main road are you near?" written naturally in the SAME language the user spoke. If Hindi (hi-IN), MUST be exactly: "आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?"',
    },
    speechFollowUpQuestion: {
      type: Type.STRING,
      description:
        'Warm, conversational speech-only version of the location follow-up question strictly in the caller language ONLY, with short natural sentences and no slashes, brackets, emojis, or labels.',
    },
    callerLocationExample: {
      type: Type.STRING,
      description:
        'A short example hint for answering a location question written in the SAME language the user spoke (e.g. for Tamil: "உதாரணம்: ஆர்.கே. புரம், பேருந்து நிலையம் அருகில், முக்கிய சாலை...", for Hindi: "जैसे: गांधी नगर, बस स्टैंड के पास, मुख्य सड़क...", for English: "e.g. Gandhi Nagar, near Bus Stand, Main Road...").',
    },
    confirmationSpokenMessage: {
      type: Type.STRING,
      description:
        'A short 1-sentence reassuring message in the SAME language the user spoke saying the details are confirmed, stay calm, and call 112 if needed.',
    },
    speechConfirmationMessage: {
      type: Type.STRING,
      description:
        'Warm, reassuring speech-only confirmation strictly in the caller language ONLY like a calm human helpline operator, short sentences, no slashes, brackets, emojis, labels, or digits (write helpline numbers naturally as words in that language).',
    },
  },
  required: [
    'transcript',
    'translation_hi',
    'translation_en',
    'detectedLanguageCode',
    'detectedLanguageName',
    'needType',
    'peopleCount',
    'specialCases',
    'location',
    'isLocationClear',
    'urgencyScore',
    'spokenSummary',
    'speechSummary',
    'englishSummary',
    'locationFollowUpQuestion',
    'speechFollowUpQuestion',
    'callerLocationExample',
    'confirmationSpokenMessage',
    'speechConfirmationMessage',
  ],
};

const TRANSLATION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    translation_hi: {
      type: Type.STRING,
      description:
        'Faithful, complete Hindi (Devanagari) translation of the original spoken emergency text.',
    },
    translation_en: {
      type: Type.STRING,
      description:
        'Faithful, complete English translation of the original spoken emergency text.',
    },
    location: {
      type: Type.STRING,
      description:
        'The location rewritten STRICTLY in Hindi (Devanagari) and English ONLY as "<Hindi> / <English>". If location was "Location: please confirm", keep "Location: please confirm".',
    },
    specialCases: {
      type: Type.STRING,
      description:
        'The special cases rewritten STRICTLY in Hindi (Devanagari) and English ONLY as "<Hindi> / <English>". If none, return "कोई विशेष मामला नहीं / None mentioned".',
    },
  },
  required: ['translation_hi', 'translation_en', 'location', 'specialCases'],
};

function parseValidEmergencyJson(rawText: string): Partial<EmergencyAnalysis> | null {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.startsWith('<')) {
    return null;
  }

  let candidate = trimmed;
  if (candidate.startsWith('```')) {
    candidate = candidate
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  const jsonSlice = candidate.slice(firstBrace, lastBrace + 1);
  try {
    const parsed: unknown = JSON.parse(jsonSlice);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Partial<EmergencyAnalysis>;
    if (typeof obj.needType !== 'string' || typeof obj.spokenSummary !== 'string') {
      return null;
    }
    return obj;
  } catch {
    return null;
  }
}

const MANY_PEOPLE_LABEL = 'कई / Many (exact number unknown)';

const SYSTEM_INSTRUCTION = `You are a multilingual emergency triage assistant for "Koi Hai", a voice-first emergency help app in India.
Users may speak or type in ANY Indian language or English (Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia, Assamese, Urdu, Hinglish, English, etc.).

Perform ALL of the following in ONE step and return strictly JSON:
1. Transcribe: If an audio clip is provided, accurately transcribe ONLY the actual human words spoken in the audio clip into "transcript" using the native script of the spoken language. CRITICAL: If the audio contains only silence, breath, static, or background noise with no clear spoken words, NEVER invent, guess, or hallucinate an emergency message — you MUST return "" (an empty string) for "transcript". If only text is provided, copy the newly provided text into "transcript".
2. Detect language: Set "detectedLanguageCode" to the exact BCP-47 locale (e.g., "hi-IN", "en-IN", "ta-IN", "te-IN", "bn-IN", "mr-IN", "gu-IN", "kn-IN", "ml-IN", "pa-IN", "ur-IN") and "detectedLanguageName" (e.g., "हिंदी · Hindi", "ಕನ್ನಡ · Kannada", "తెలుగు · Telugu", "தமிழ் · Tamil", "മലയാളം · Malayalam", "English").
   - CRITICAL SOUTH INDIAN LANGUAGE DISTINCTION: Carefully distinguish Kannada ("kn-IN") from Telugu ("te-IN"), and Tamil ("ta-IN") from Malayalam ("ml-IN"), using ACTUAL VOCABULARY and grammar — NOT just phonetic sound or accent!
   - Kannada vs Telugu vocabulary clues: Kannada uses words like "ಸಹಾಯ" (sahaaya), "ನೀರು" (neeru), "ಬೆಂಕಿ" (benki), "ಮನೆ" (mane), "ಜನ/ಜನರು" (jana/janaru), "ಮಕ್ಕಳು" (makkalu), "ಬೇಗ" (bega), "ಬನ್ನಿ" (banni), "ಇದೆ/ಇದ್ದೇವೆ/ಇದ್ದಾರೆ" (ide/iddeve/iddaare), "ಹೌದು" (houdu), "ಇಲ್ಲ" (illa), "ನಮ್ಮ" (namma), "ಇಲ್ಲಿ" (illi), "ಅಪಘಾತ" (apaghaata), "ಗಾಯ" (gaaya), "ಆಸ್ಪತ್ರೆ" (aaspatre), and Bengaluru/Karnataka place names. Telugu uses words like "సహాయం" (sahaayam), "నీళ్ళు" (neellu), "మంటలు/అగ్ని" (mantalu), "ఇల్లు" (illu), "మంది" (mandi), "పిల్లలు" (pillalu), "త్వరగా" (twaraga), "రండి" (randi), "ఉంది/ఉన్నాము/ఉన్నారు" (undi/unnaamu/unnaaru), "అవును" (avunu), "కాదు" (kaadu), "మా" (maa), "ఇక్కడ" (ikkada). Never misclassify Kannada as Telugu.
   - Tamil vs Malayalam vocabulary clues: Tamil uses "உதவி" (udhavi), "தண்ணீர்" (thanneer), "தீ" (thee), "வீடு" (veedu), "பேர்" (per), "குழந்தை/குழந்தைகள்" (kuzhandhai), "உடனே" (udane), "வாங்க" (vaanga), "இருக்கு/இருக்கிறோம்" (irukku/irukkirom), "ஆம்" (aam), "இல்லை" (illai), "எங்க" (enga). Malayalam uses "സഹായം" (sahaayam), "വെള്ളം" (vellam), "തീ" (thee), "വീട്" (veedu), "പേർ" (per), "കുട്ടികൾ" (kuttikal), "വേഗം" (vegam), "വരൂ" (varoo), "ഉണ്ട്/ആണ്" (undu/aanu), "അതെ" (athe), "അല്ല" (alla), "ഞങ്ങൾ" (njangal), "ഇവിടെ" (ivide). Never confuse Tamil with Malayalam.
   - If a previous emergency context is provided and the new answer is a short place name or mixed language, preserve the user's primary spoken language unless they clearly switched languages.
3. Combine context + new message: If previous emergency details are provided (for a location follow-up), combine the previous context with the newly transcribed audio/text so you do NOT lose the original emergency type, people count, or special cases while incorporating the new location details!
4. Extract structured fields:
   - needType: MUST be exactly one of: "rescue", "medical", "food", "water", "shelter", "police".
   - peopleCount: Concise count of people needing help:
     * If an exact number or range is stated (e.g., "4", "1", "6-7"), return that number/range.
     * IMPORTANT: If the caller does NOT give an exact number but says words meaning many/several/a lot of people — such as "bahut saare", "बहुत सारे", "बहुत लोग", "kai log", "कई लोग", "काफी लोग", "ढेर सारे", "so many", "many", "a lot of people", "dozens", "whole village/mohalla", or equivalents in any Indian language (e.g. "நிறைய பேர்", "অনেক মানুষ", "खूप लोक", "చాలా మంది") — you MUST return exactly: "कई / Many (exact number unknown)" instead of "Unknown".
     * If speaker says only "I/me/मैं" with no others mentioned, return "1".
     * Only return "अज्ञात / Unknown" if number of people is not mentioned or implied at all.
   - specialCases: Important vulnerabilities (children, infant, elderly, pregnant, injured, disabled, trapped on roof). CRITICAL LANGUAGE RULE: Write "specialCases" STRICTLY in Hindi (Devanagari) and English ONLY, formatted as "<Hindi> / <English>" (e.g., "2 छोटे बच्चे, 1 बुजुर्ग / 2 small children, 1 elderly"). NEVER use the caller's regional language (Tamil, Bengali, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Urdu, etc.) in this field. If none mentioned, return "कोई विशेष मामला नहीं / None mentioned".
   - location: Specific address, landmark, village, mohalla, neighborhood, street/road, station, or city. CRITICAL LANGUAGE RULE: Write "location" STRICTLY in Hindi (Devanagari) and English ONLY, formatted as "<Hindi> / <English>" (e.g., "चितरंजन पार्क, मुख्य बाज़ार / Chittaranjan Park, Main Market"). Always translate/transliterate place names into Devanagari Hindi and English — NEVER leave Tamil, Bengali, Telugu, Marathi, Punjabi, Urdu, or other regional scripts in "location". If missing or vague, return "स्थान नहीं बताया / Not mentioned".
   - translation_hi & translation_en:
     * ALWAYS provide BOTH "translation_hi" (clear, faithful Devanagari Hindi translation of the caller's FULL combined emergency message) AND "translation_en" (clear, faithful English translation of the caller's FULL combined emergency message) for EVERY request — regardless of whether the caller spoke Hindi, English, Hinglish, Tamil, Bengali, Telugu, Marathi, Punjabi, or any other language.
     * NEVER return empty strings for "translation_hi" or "translation_en" when the user provided speech or text.
   - isLocationClear: Boolean.
     * true ONLY if a specific, identifiable location (village, neighborhood/mohalla, colony, street/road, landmark, station, school/hospital name, market, or specific town/area) was provided across the full conversation.
     * false if NO named place is given, OR only vague phrases like "at home", "on the roof", "here", "on the road", "near water", "don't know".
   - urgencyScore: Integer 1 to 5 (5 = immediate life threat, 4 = severe emergency, 3 = urgent need, 2 = moderate, 1 = low).
     * IMPORTANT: If peopleCount is "कई / Many (exact number unknown)", treat it as MORE THAN 5 PEOPLE (large group impact) when calculating urgencyScore — elevate urgency accordingly (typically 4–5 for rescue/medical/police or life-safety threats, and at least 3–4 for food/water/shelter shortages affecting a large group).
5. Generate spoken responses strictly in the SAME language the user spoke ("detectedLanguageCode"):
   - spokenSummary: Short, calm, natural 1-2 sentence confirmation summary in the user's spoken language stating the need, people count (say "कई लोग" / "many people" naturally if exact number is unknown), special cases if any, location if clear, and urgency out of 5, ending with "Is this information correct?" in that language.
   - speechSummary: A SEPARATE speech-only version for voice playback. Sound like a warm, calm, kind human helpline operator speaking strictly in the caller's language ONLY. Use short conversational sentences. NEVER include slashes ("/"), English translations (unless caller spoke English), field labels like "Type of help:" or "स्थान:", brackets, emojis, reference codes, or numeric urgency scores. ALWAYS write numbers naturally as spoken words in the caller's language (e.g. "दो लोग", "छह लोग", "एक छोटा बच्चा" — NOT "2", "6", "1"). Example for Hindi: "ठीक है, मैंने समझ लिया। लक्ष्मी नगर में छह लोग फँसे हैं, जिनमें दो छोटे बच्चे हैं। मदद भेजी जा रही है। क्या यह सही है?"
   - englishSummary: Short 1-sentence English summary.
   - locationFollowUpQuestion: "Which village, neighborhood, or main road are you near?" in the user's spoken language. IMPORTANT: If the language is Hindi ("hi-IN"), this MUST be exactly: "आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?"
   - speechFollowUpQuestion: Warm, calm speech-only version of the location follow-up question strictly in the caller's language ONLY, short conversational sentences, no slashes, labels, brackets, or emojis.
   - callerLocationExample: Short example location hint in the user's spoken language (e.g. for Tamil: "உதாரணம்: ஆர்.கே. புரம், பேருந்து நிலையம் அருகில், முக்கிய சாலை...", for Hindi: "जैसे: गांधी नगर, बस स्टैंड के पास, मुख्य सड़क...").
   - confirmationSpokenMessage: Short reassuring sentence in the user's spoken language confirming details are ready and reminding them to stay calm and call 112 if needed.
   - speechConfirmationMessage: Warm, calm speech-only confirmation strictly in the caller's language ONLY with short sentences, no slashes, brackets, emojis, or labels, and numbers written naturally as words.`;

const MANY_PEOPLE_PATTERNS: RegExp[] = [
  /\bbahut\s+saa?re\b/i,
  /\bbahut\s+log\b/i,
  /\bkai\s+log\b/i,
  /\bkafi\s+log\b/i,
  /\bkaafi\s+log\b/i,
  /\bso\s+many\b/i,
  /\bmany\s+(?:people|persons|families|of\s+us|villagers|kids|children)?\b/i,
  /\ba\s+lot\s+of\s+(?:people|us|families)\b/i,
  /\blots\s+of\s+(?:people|us|families)\b/i,
  /\bdozens\b/i,
  /\bhundreds\b/i,
  /\bwhole\s+(?:village|mohalla|street|colony|area)\b/i,
  /बहुत\s*सारे/,
  /बहुत\s*लोग/,
  /कई\s*लोग/,
  /काफी\s*लोग/,
  /ढेर\s*सारे/,
  /पूरा\s*(?:गांव|गाँव|मोहल्ला|इलाका)/,
  /நிறைய\s*பேர்/,
  /பல\s*பேர்/,
  /অনেক\s*মানুষ/,
  /অনেক\s*লোক/,
  /खूप\s*लोक/,
  /पुष्कळ\s*लोक/,
  /ઘણા\s*લોકો/,
  /చాలా\s*మంది/,
  /ತುಂಬಾ\s*ಜನ/,
  /ഒരുപാട്\s*പേർ/,
];

function normalizePeopleCountAndUrgency(
  rawPeopleCount: string,
  fullText: string,
  needType: NeedType,
  rawUrgencyScore: number,
): { peopleCount: string; urgencyScore: number } {
  const trimmedCount = rawPeopleCount.trim();
  const hasExactNumber = /\d/.test(trimmedCount);
  const countSignalsMany =
    trimmedCount === MANY_PEOPLE_LABEL ||
    /\bmany\b|\bseveral\b|\bmultiple\b|\bcrowd\b|कई|बहुत/i.test(trimmedCount);
  const textSignalsMany = MANY_PEOPLE_PATTERNS.some((pattern) => pattern.test(fullText));

  const isManyUnknown = !hasExactNumber && (countSignalsMany || textSignalsMany);

  if (isManyUnknown) {
    // Treat as >5 people for urgency scoring
    const highRiskNeed = needType === 'rescue' || needType === 'medical' || needType === 'police';
    const minUrgencyForGroup = highRiskNeed ? 4 : 3;
    const boostedUrgency = Math.min(5, Math.max(rawUrgencyScore, minUrgencyForGroup));
    return {
      peopleCount: MANY_PEOPLE_LABEL,
      urgencyScore: boostedUrgency,
    };
  }

  return {
    peopleCount: trimmedCount || 'अज्ञात / Unknown',
    urgencyScore: rawUrgencyScore,
  };
}

function isLocationPlaceholder(loc: string): boolean {
  const normalized = loc.trim().toLowerCase();
  if (!normalized) return true;
  const vaguePhrases = [
    'स्थान नहीं बताया',
    'नहीं बताया',
    'पता नहीं',
    'अज्ञात',
    'not mentioned',
    'unknown',
    'unclear',
    'none',
    'n/a',
    'please confirm',
  ];
  return vaguePhrases.some((phrase) => normalized.includes(phrase));
}

const QUOTA_EXCEEDED_ERROR =
  'सेवा अभी व्यस्त है। आपकी आवाज़ सुरक्षित है — कृपया "दोबारा कोशिश करें / Retry" दबाएं। / Server is busy right now. Your recording is saved — please tap Retry.';
const HIGH_DEMAND_ERROR =
  'सेवा अभी व्यस्त है। आपकी आवाज़ सुरक्षित है — कृपया "दोबारा कोशिश करें / Retry" दबाएं। / The AI service is temporarily busy. Your recording is saved — please tap Retry.';

function formatUpstreamApiError(error: unknown): { status: number; error: string } {
  const status = getErrorStatus(error);
  if (status === 429) {
    return { status: 429, error: QUOTA_EXCEEDED_ERROR };
  }
  if (status === 503 || status === 504) {
    return { status: 503, error: HIGH_DEMAND_ERROR };
  }
  return { status: 500, error: FRIENDLY_ERROR };
}

async function generateEmergencyAnalysis(
  ai: GoogleGenAI,
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>,
): Promise<Partial<EmergencyAnalysis>> {
  let lastError: unknown;
  for (let i = 0; i < GEMINI_RELIABLE_ATTEMPTS.length; i += 1) {
    const attempt = GEMINI_RELIABLE_ATTEMPTS[i];
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          contents: { parts },
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            ...(attempt.useLowThinking
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema: EMERGENCY_RESPONSE_SCHEMA,
          },
        }),
        attempt.timeoutMs,
        attempt.model,
      );

      const rawText = (response.text ?? '').trim();
      const parsed = parseValidEmergencyJson(rawText);
      if (!parsed) {
        const transcriptMatch = rawText.match(/"transcript"\s*:\s*"((?:[^"\\]|\\.)+)"/);
        const recoveredTranscript = transcriptMatch
          ? transcriptMatch[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').trim()
          : '';
        const parseErr = new Error(`Invalid JSON payload returned by ${attempt.model}`) as Error & {
          status?: number;
          partialTranscript?: string;
        };
        parseErr.status = 502;
        if (recoveredTranscript) {
          parseErr.partialTranscript = recoveredTranscript;
        }
        throw parseErr;
      }

      return parsed;
    } catch (error) {
      lastError = error;
      if (!shouldRetryOrFallback(error) || i === GEMINI_RELIABLE_ATTEMPTS.length - 1) {
        throw error;
      }
      if (attempt.retryDelayAfterMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, attempt.retryDelayAfterMs));
      }
    }
  }
  throw lastError;
}

function parseValidTranslationJson(rawText: string): TranslationResult | null {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.startsWith('<')) return null;

  let candidate = trimmed;
  if (candidate.startsWith('```')) {
    candidate = candidate
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) return null;

  try {
    const parsed: unknown = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Partial<TranslationResult>;
    if (typeof obj.translation_hi !== 'string' || typeof obj.translation_en !== 'string') {
      return null;
    }
    return {
      translation_hi: obj.translation_hi.trim(),
      translation_en: obj.translation_en.trim(),
      ...(typeof obj.location === 'string' && obj.location.trim()
        ? { location: obj.location.trim() }
        : {}),
      ...(typeof obj.specialCases === 'string' && obj.specialCases.trim()
        ? { specialCases: obj.specialCases.trim() }
        : {}),
    };
  } catch {
    return null;
  }
}

async function generateRequestTranslation(
  ai: GoogleGenAI,
  originalTranscript: string,
  location: string,
  specialCases: string,
): Promise<TranslationResult> {
  const prompt = [
    `Translate the following emergency request text into BOTH Devanagari Hindi ("translation_hi") and clear English ("translation_en").`,
    `Also ensure "location" and "specialCases" are strictly in Hindi (Devanagari) and English ONLY as "<Hindi> / <English>", never in any other regional language.`,
    `Original spoken text: "${originalTranscript}"`,
    `Current location field: "${location}"`,
    `Current specialCases field: "${specialCases}"`,
  ].join('\n');

  let lastError: unknown;
  for (let i = 0; i < GEMINI_RELIABLE_ATTEMPTS.length; i += 1) {
    const attempt = GEMINI_RELIABLE_ATTEMPTS[i];
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          contents: prompt,
          config: {
            systemInstruction:
              'You are a precise emergency translator for Indian rescue responders. Return strictly valid JSON with translation_hi (Devanagari Hindi), translation_en (English), location (strictly "<Hindi> / <English>", or "Location: please confirm" if unconfirmed), and specialCases (strictly "<Hindi> / <English>", or "कोई विशेष मामला नहीं / None mentioned" if none).',
            ...(attempt.useLowThinking
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema: TRANSLATION_RESPONSE_SCHEMA,
          },
        }),
        attempt.timeoutMs,
        attempt.model,
      );

      const parsed = parseValidTranslationJson(response.text ?? '');
      if (!parsed || !parsed.translation_hi || !parsed.translation_en) {
        const parseErr = new Error(`Invalid translation JSON from ${attempt.model}`) as Error & {
          status?: number;
        };
        parseErr.status = 502;
        throw parseErr;
      }
      return parsed;
    } catch (error) {
      lastError = error;
      if (!shouldRetryOrFallback(error) || i === GEMINI_RELIABLE_ATTEMPTS.length - 1) {
        throw error;
      }
      if (attempt.retryDelayAfterMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, attempt.retryDelayAfterMs));
      }
    }
  }
  throw lastError;
}

const ttsCache = new Map<string, { audioBase64: string; mimeType: string; model?: string }>();
const MAX_TTS_CACHE_ENTRIES = 80;

const TTS_LANGUAGE_NAMES: Record<string, string> = {
  hi: 'Hindi (hi-IN)',
  ta: 'Tamil (ta-IN)',
  te: 'Telugu (te-IN)',
  bn: 'Bengali (bn-IN)',
  mr: 'Marathi (mr-IN)',
  gu: 'Gujarati (gu-IN)',
  kn: 'Kannada (kn-IN)',
  ml: 'Malayalam (ml-IN)',
  pa: 'Punjabi (pa-IN)',
  ur: 'Urdu (ur-IN)',
  or: 'Odia (or-IN)',
  as: 'Assamese (as-IN)',
  en: 'Indian English (en-IN)',
};

const TTS_SPEAKING_STYLE =
  'Speak like a calm, kind, reassuring human helpline operator, at a natural pace, with natural pauses between sentences.';

function wrapRawPcmBase64AsWav(base64Pcm: string, mimeType: string): {
  audioBase64: string;
  mimeType: string;
} {
  const lower = (mimeType || '').toLowerCase();
  if (!lower.includes('pcm') && !lower.includes('l16')) {
    return { audioBase64: base64Pcm, mimeType: mimeType || 'audio/wav' };
  }
  const pcmBuf = Buffer.from(base64Pcm, 'base64');
  // If already RIFF/WAVE, do not double-wrap
  if (
    pcmBuf.length >= 4 &&
    pcmBuf[0] === 0x52 &&
    pcmBuf[1] === 0x49 &&
    pcmBuf[2] === 0x46 &&
    pcmBuf[3] === 0x46
  ) {
    return { audioBase64: base64Pcm, mimeType: 'audio/wav' };
  }
  const rateMatch = lower.match(/rate=(\d+)/);
  const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuf.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return {
    audioBase64: Buffer.concat([header, pcmBuf]).toString('base64'),
    mimeType: 'audio/wav',
  };
}

function summarizeTtsFailureReason(error: unknown): string {
  const status = getErrorStatus(error);
  const rawMessage = error instanceof Error ? error.message : String(error);
  const compact = rawMessage.replace(/\s+/g, ' ').trim();
  const shortMsg = compact.length > 260 ? `${compact.slice(0, 260)}...` : compact;
  return status ? `HTTP ${status} — ${shortMsg}` : shortMsg;
}

async function generateTtsAudio(
  ai: GoogleGenAI,
  text: string,
  languageCode: string,
): Promise<{ audioBase64: string; mimeType: string; model?: string }> {
  const normalizedLang = (languageCode || 'hi-IN').trim() || 'hi-IN';
  const baseLang = normalizedLang.toLowerCase().replace('_', '-').split('-')[0];
  const languageLabel = TTS_LANGUAGE_NAMES[baseLang] || normalizedLang;
  const naturalText = toNaturalSpeechText(text, normalizedLang) || text.trim();
  const cacheKey = `${normalizedLang.toLowerCase()}::${naturalText}`;
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  // Primary: gemini-3.8-flash-tts (working on this API key with full WAV output)
  // Second attempt: gemini-3.8-flash-lite-tts (previous primary model kept as 2nd attempt)
  // Third attempt: gemini-2.5-flash-preview-tts (additional Gemini TTS fallback before device voice)
  const attempts: Array<{
    model: string;
    withMetadata: boolean;
    timeoutMs: number;
    retryDelayAfterMs: number;
  }> = [
    {
      model: 'gemini-3.8-flash-tts',
      withMetadata: true,
      timeoutMs: GEMINI_TIMEOUT_MS,
      retryDelayAfterMs: 300,
    },
    {
      model: 'gemini-3.8-flash-lite-tts',
      withMetadata: true,
      timeoutMs: GEMINI_TIMEOUT_MS,
      retryDelayAfterMs: 300,
    },
    {
      model: 'gemini-2.5-flash-preview-tts',
      withMetadata: false,
      timeoutMs: GEMINI_TIMEOUT_MS,
      retryDelayAfterMs: 0,
    },
  ];
  let lastError: unknown;

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    try {
      const part = attempt.withMetadata
        ? {
            text: naturalText,
            speechMetadata: {
              style: `${TTS_SPEAKING_STYLE} Speak strictly in ${languageLabel}.`,
            },
          }
        : {
            text: `Speak like a calm, kind, reassuring human helpline operator in ${languageLabel}: ${naturalText}`,
          };

      const response = await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          contents: [
            {
              role: 'user',
              parts: [part],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          },
        }),
        attempt.timeoutMs,
        attempt.model,
      );

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find(
        (p) => typeof p.inlineData?.data === 'string' && p.inlineData.data.length > 0,
      );
      const rawAudioBase64 = audioPart?.inlineData?.data;
      const rawMimeType = audioPart?.inlineData?.mimeType || 'audio/wav';

      if (!rawAudioBase64) {
        const emptyErr = new Error(`${attempt.model} returned no audio data`) as Error & {
          status?: number;
        };
        emptyErr.status = 502;
        throw emptyErr;
      }

      const wrapped = wrapRawPcmBase64AsWav(rawAudioBase64, rawMimeType);
      const result = {
        audioBase64: wrapped.audioBase64,
        mimeType: wrapped.mimeType,
        model: attempt.model,
      };
      if (ttsCache.size >= MAX_TTS_CACHE_ENTRIES) {
        const oldestKey = ttsCache.keys().next().value;
        if (oldestKey) {
          ttsCache.delete(oldestKey);
        }
      }
      ttsCache.set(cacheKey, result);
      return result;
    } catch (error) {
      lastError = error;
      const nextAttempt = attempts[i + 1];
      const reason = summarizeTtsFailureReason(error);
      if (nextAttempt) {
        console.warn(
          `[TTS Fallback] Attempt ${i + 1} (${attempt.model}) failed (${reason}) -> falling back to ${nextAttempt.model}`,
        );
      } else {
        console.error(
          `[TTS Fallback] Final Gemini TTS attempt ${i + 1} (${attempt.model}) failed (${reason}) -> client will fall back to browser device voice (speechSynthesis)`,
        );
      }
      if (!nextAttempt) {
        throw error;
      }
      if (attempt.retryDelayAfterMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, attempt.retryDelayAfterMs));
      }
    }
  }

  throw lastError;
}

interface SummaryRetranslationResult {
  spokenSummary: string;
  speechSummary: string;
  confirmationSpokenMessage: string;
  speechConfirmationMessage: string;
}

const SUMMARY_RETRANSLATE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    spokenSummary: {
      type: Type.STRING,
      description:
        'Short, calm, clear 1-2 sentence emergency confirmation summary written strictly in the target language, mentioning the need, people count, special cases if any, location if known, and urgency out of 5, ending with "Is this information correct?" in the target language.',
    },
    speechSummary: {
      type: Type.STRING,
      description:
        'SEPARATE speech-only version for voice read-back strictly in the target language ONLY like a warm, calm human helpline operator. Short conversational sentences, NO slashes, NO English translation (unless target is English), NO labels, NO brackets, NO emojis, NO reference codes, NO digits (write all numbers naturally as words in the target language). Ends by asking if this is correct.',
    },
    confirmationSpokenMessage: {
      type: Type.STRING,
      description:
        'Short reassuring confirmation message strictly in the target language saying details are confirmed, help is being arranged, stay calm and call 112 if needed.',
    },
    speechConfirmationMessage: {
      type: Type.STRING,
      description:
        'Warm, calm speech-only confirmation message strictly in the target language ONLY with short sentences, no slashes, brackets, emojis, labels, or digits.',
    },
  },
  required: [
    'spokenSummary',
    'speechSummary',
    'confirmationSpokenMessage',
    'speechConfirmationMessage',
  ],
};

async function generateSummaryRetranslation(
  ai: GoogleGenAI,
  report: Record<string, unknown>,
  targetLanguageCode: string,
  targetLanguageName: string,
): Promise<SummaryRetranslationResult> {
  const baseLang = (targetLanguageCode || 'hi-IN').toLowerCase().split('-')[0];
  const languageLabel = TTS_LANGUAGE_NAMES[baseLang] || targetLanguageName || targetLanguageCode;

  const prompt = [
    `Re-translate and rewrite this emergency confirmation summary strictly into ${languageLabel} (${targetLanguageCode}) using its native script and authentic natural vocabulary.`,
    `Do NOT confuse Kannada with Telugu or Tamil with Malayalam — use strictly authentic ${languageLabel} vocabulary and script.`,
    `Emergency details:`,
    `- needType: ${String(report.needType || 'rescue')}`,
    `- peopleCount: ${String(report.peopleCount || '1')}`,
    `- specialCases: ${String(report.specialCases || 'None mentioned')}`,
    `- location: ${String(report.location || 'Location: please confirm')}`,
    `- urgencyScore: ${String(report.urgencyScore || 3)} / 5`,
    `- englishSummary: ${String(report.englishSummary || '')}`,
    `- originalTranscript: ${String(report.originalTranscript || '')}`,
    `- translation_en: ${String(report.translation_en || '')}`,
    `- translation_hi: ${String(report.translation_hi || '')}`,
  ].join('\n');

  let lastError: unknown;
  for (let i = 0; i < GEMINI_RELIABLE_ATTEMPTS.length; i += 1) {
    const attempt = GEMINI_RELIABLE_ATTEMPTS[i];
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          contents: prompt,
          config: {
            systemInstruction:
              'You are a warm, calm multilingual emergency helpline operator in India. Return strictly valid JSON containing spokenSummary, speechSummary, confirmationSpokenMessage, and speechConfirmationMessage in the exact requested target language ONLY.',
            ...(attempt.useLowThinking
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema: SUMMARY_RETRANSLATE_SCHEMA,
          },
        }),
        attempt.timeoutMs,
        attempt.model,
      );

      const raw = (response.text ?? '').trim();
      const firstBrace = raw.indexOf('{');
      const lastBrace = raw.lastIndexOf('}');
      if (firstBrace === -1 || lastBrace <= firstBrace) {
        throw new Error(`Invalid retranslation JSON from ${attempt.model}`);
      }
      const parsed = JSON.parse(raw.slice(firstBrace, lastBrace + 1)) as Partial<SummaryRetranslationResult>;
      if (!parsed.spokenSummary?.trim() || !parsed.speechSummary?.trim()) {
        throw new Error(`Incomplete retranslation JSON from ${attempt.model}`);
      }
      return {
        spokenSummary: parsed.spokenSummary.trim(),
        speechSummary: toNaturalSpeechText(parsed.speechSummary.trim(), targetLanguageCode),
        confirmationSpokenMessage:
          parsed.confirmationSpokenMessage?.trim() || parsed.spokenSummary.trim(),
        speechConfirmationMessage: toNaturalSpeechText(
          parsed.speechConfirmationMessage?.trim() ||
            parsed.confirmationSpokenMessage?.trim() ||
            parsed.speechSummary.trim(),
          targetLanguageCode,
        ),
      };
    } catch (error) {
      lastError = error;
      if (!shouldRetryOrFallback(error) || i === GEMINI_RELIABLE_ATTEMPTS.length - 1) {
        throw error;
      }
      if (attempt.retryDelayAfterMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, attempt.retryDelayAfterMs));
      }
    }
  }
  throw lastError;
}

const DEMO_DELHI_LOCATIONS: Array<{ keywords: string[]; label: string }> = [
  {
    keywords: ['laxmi nagar', 'lakshmi nagar', 'लक्ष्मी नगर', 'லட்சுமி நகர்'],
    label: 'लक्ष्मी नगर, गली नंबर 4, दिल्ली / Laxmi Nagar, Lane 4, Delhi',
  },
  {
    keywords: ['r.k. puram', 'rk puram', 'आर.के. पुरम', 'ஆர்.கே. புரம்'],
    label: 'आर.के. पुरम, सेक्टर 4, मुख्य सड़क, दिल्ली / R.K. Puram, Sector 4, Main Road, Delhi',
  },
  {
    keywords: ['saket', 'साकेत', 'சாகேத்'],
    label: 'साकेत मेट्रो स्टेशन के पास, दिल्ली / Near Saket Metro Station, Delhi',
  },
  {
    keywords: ['karol bagh', 'करोल बाग', 'கரோல் பாக்'],
    label: 'करोल बाग, मुख्य बाज़ार, दिल्ली / Karol Bagh, Main Market, Delhi',
  },
  {
    keywords: ['dwarka', 'द्वारका', 'துவாரகா'],
    label: 'द्वारका सेक्टर 10, दिल्ली / Dwarka Sector 10, Delhi',
  },
  {
    keywords: ['rohini', 'रोहिणी', 'ரோகிணி'],
    label: 'रोहिणी सेक्टर 7, दिल्ली / Rohini Sector 7, Delhi',
  },
  {
    keywords: ['okhla', 'ओखला', 'ஓக்லா'],
    label: 'ओखला फेज 2, दिल्ली / Okhla Phase 2, Delhi',
  },
  {
    keywords: ['ito', 'आईटीओ', 'yamuna', 'यमुना'],
    label: 'यमुना खादर, आईटीओ ब्रिज के पास / Yamuna Khadar, near ITO Bridge',
  },
  {
    keywords: ['connaught', 'कनॉट', 'rajiv chowk', 'राजीव चौक'],
    label: 'कनॉट प्लेस, राजीव चौक, दिल्ली / Connaught Place, Rajiv Chowk, Delhi',
  },
  {
    keywords: ['gandhi nagar', 'गांधी नगर', 'காந்தி நகர்'],
    label: 'गांधी नगर, मुख्य सड़क, दिल्ली / Gandhi Nagar, Main Road, Delhi',
  },
];

let demoVoiceScenarioCounter = 0;

function extractDemoLocation(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  for (const item of DEMO_DELHI_LOCATIONS) {
    if (item.keywords.some((kw) => lower.includes(kw))) {
      return item.label;
    }
  }

  const locationHints = [
    'road',
    'street',
    'lane',
    'gali',
    'nagar',
    'sector',
    'block',
    'metro',
    'station',
    'bus stand',
    'bridge',
    'chowk',
    'market',
    'village',
    'colony',
    'near',
    'delhi',
    'गली',
    'रोड',
    'सड़क',
    'नगर',
    'स्टेशन',
    'चौक',
    'पास',
    'गांव',
    'मोहल्ला',
    'சாலை',
    'நகர்',
    'நிலையம்',
    'அருகில்',
    'பகுதி',
    'கிராமம்',
  ];

  const hasHint = locationHints.some((kw) => lower.includes(kw));
  if (!hasHint) return null;

  const hasNonHindiRegionalScript = /[\u0B80-\u0BFF\u0980-\u09FF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F\u0A80-\u0AFF\u0A00-\u0A7F]/.test(
    trimmed,
  );
  if (hasNonHindiRegionalScript) {
    return 'आर.के. पुरम, मुख्य सड़क, दिल्ली / R.K. Puram, Main Road, Delhi';
  }
  return trimmed.includes('/') ? trimmed : `${trimmed} / ${trimmed}`;
}

function buildDemoEmergencyAnalysis(params: {
  rawTranscript: string;
  audioBase64: string;
  previousContext: string;
  preferredLanguageCode: string;
  gpsLocation: string;
}): EmergencyAnalysis & { demoMode: true } {
  const { rawTranscript, audioBase64, previousContext, preferredLanguageCode, gpsLocation } =
    params;
  const combinedInput = `${previousContext} ${rawTranscript}`.trim();
  const combinedLower = combinedInput.toLowerCase();

  let isTamil =
    preferredLanguageCode.toLowerCase().startsWith('ta') ||
    /[\u0B80-\u0BFF]/.test(combinedInput) ||
    combinedLower.includes('tamil') ||
    combinedLower.includes('accident') ||
    combinedLower.includes('ambulance');

  // If this is a fresh voice recording in Demo Mode with no text hints, alternate between
  // the built-in Hindi flood request and Tamil accident request so both work seamlessly.
  if (!previousContext && !rawTranscript && audioBase64) {
    isTamil = demoVoiceScenarioCounter % 2 === 1;
    demoVoiceScenarioCounter += 1;
  }

  const isFollowUp = Boolean(previousContext);

  if (isTamil) {
    const defaultInitialTranscript =
      'சாலையில் பெரிய விபத்து நடந்துள்ளது, இரண்டு பேர் காயமடைந்துள்ளனர், ஒருவருக்கு அதிக ரத்தம் போகிறது, உடனே ஆம்புலன்ஸ் வேண்டும்.';
    const defaultFollowUpTranscript = 'ஆர்.கே. புரம், செக்டர் 4, முக்கிய சாலை';
    const defaultResolvedLocation =
      'आर.के. पुरम, सेक्टर 4, मुख्य सड़क, दिल्ली / R.K. Puram, Sector 4, Main Road, Delhi';

    const transcript = rawTranscript
      ? rawTranscript
      : isFollowUp
        ? defaultFollowUpTranscript
        : defaultInitialTranscript;

    const detectedFromText = extractDemoLocation(isFollowUp ? rawTranscript : combinedInput);
    let resolvedLocation = 'स्थान नहीं बताया / Not mentioned';
    let isLocationClear = false;

    if (detectedFromText) {
      resolvedLocation = detectedFromText;
      isLocationClear = true;
    } else if (isFollowUp) {
      if (rawTranscript && !/[\u0B80-\u0BFF]/.test(rawTranscript)) {
        resolvedLocation = rawTranscript.includes('/')
          ? rawTranscript
          : `${rawTranscript} / ${rawTranscript}`;
      } else {
        resolvedLocation = defaultResolvedLocation;
      }
      isLocationClear = true;
    } else if (gpsLocation) {
      resolvedLocation = `GPS स्थान (${gpsLocation}) / GPS Location (${gpsLocation})`;
      isLocationClear = true;
    }

    const fullConversation = [previousContext, transcript].filter(Boolean).join(' ');
    const { peopleCount, urgencyScore } = normalizePeopleCountAndUrgency(
      '2',
      fullConversation,
      'medical',
      5,
    );

    const locSuffixHi = isLocationClear ? ` स्थान: ${resolvedLocation.split('/')[0].trim()}।` : '';
    const locSuffixEn = isLocationClear
      ? ` Location: ${(resolvedLocation.split('/')[1] || resolvedLocation).trim()}.`
      : '';

    return {
      demoMode: true,
      transcript,
      translation_hi: `सड़क पर बड़ा हादसा हुआ है, दो लोग घायल हैं, एक को बहुत खून बह रहा है, तुरंत एंबुलेंस चाहिए।${locSuffixHi}`,
      translation_en: `A major road accident has occurred, two people are injured, one is bleeding heavily, we need an ambulance immediately.${locSuffixEn}`,
      detectedLanguageCode: 'ta-IN',
      detectedLanguageName: 'தமிழ் · Tamil',
      needType: 'medical',
      peopleCount,
      specialCases: '2 घायल (गंभीर रक्तस्राव) / 2 injured (heavy bleeding)',
      location: resolvedLocation,
      isLocationClear,
      urgencyScore,
      spokenSummary: isLocationClear
        ? `சாலை விபத்திற்கு உடனடி மருத்துவ உதவி மற்றும் ஆம்புலன்ஸ் தேவை. இரண்டு பேர் காயமடைந்துள்ளனர். இடம்: ${(resolvedLocation.split('/')[1] || resolvedLocation).trim()}. இந்தத் தகவல் சரியானதா?`
        : 'சாலை விபத்திற்கு உடனடி மருத்துவ உதவி மற்றும் ஆம்புலன்ஸ் தேவை. இரண்டு பேர் காயமடைந்துள்ளனர். இந்தத் தகவல் சரியானதா?',
      speechSummary: isLocationClear
        ? `சரி, புரிந்துகொண்டேன். ${(resolvedLocation.split('/')[1] || resolvedLocation).trim()} பகுதியில் விபத்து நடந்துள்ளது. இரண்டு பேர் காயமடைந்துள்ளனர். உடனே ஆம்புலன்ஸ் உதவி அனுப்பப்படுகிறது. இது சரியா?`
        : 'சரி, புரிந்துகொண்டேன். சாலை விபத்தில் இரண்டு பேர் காயமடைந்துள்ளனர். உடனே ஆம்புலன்ஸ் உதவி அனுப்பப்படுகிறது. இது சரியா?',
      englishSummary: isLocationClear
        ? `Urgent medical ambulance requested for a road accident involving ${peopleCount} injured people at ${(resolvedLocation.split('/')[1] || resolvedLocation).trim()}. Is this correct?`
        : `Urgent medical ambulance requested for a road accident involving ${peopleCount} injured people. Location needs confirmation.`,
      locationFollowUpQuestion:
        'நீங்கள் எந்த கிராமம், பகுதி அல்லது முக்கிய சாலைக்கு அருகில் இருக்கிறீர்கள்?',
      speechFollowUpQuestion:
        'கவலைப்படாதீர்கள். நீங்கள் எந்த பகுதி அல்லது முக்கிய சாலைக்கு அருகில் இருக்கிறீர்கள் என்று சொல்லுங்கள்?',
      callerLocationExample:
        'உதாரணம்: ஆர்.கே. புரம், பேருந்து நிலையம் அருகில், முக்கிய சாலை...',
      confirmationSpokenMessage:
        'உங்கள் தகவல் உறுதி செய்யப்பட்டது. தயவுசெய்து அமைதியாக இருங்கள், தேவைப்பட்டால் 112 ஐ அழைக்கவும்.',
      speechConfirmationMessage:
        'உங்கள் தகவல் பதிவாகிவிட்டது. அமைதியாக இருங்கள், உதவி அனுப்பப்படுகிறது. தேவைப்பட்டால் ஒன்று ஒன்று இரண்டு எண்ணை அழைக்கவும்.',
    };
  }

  // Built-in Demo Scenario: Hindi Flood Request
  const defaultInitialTranscript =
    'हम चार लोग हैं, घर की छत पर फँसे हैं, बाढ़ का पानी बढ़ रहा है, एक छोटा बच्चा है, तुरंत मदद चाहिए।';
  const defaultFollowUpTranscript = 'लक्ष्मी नगर, गली नंबर 4, दिल्ली';
  const defaultResolvedLocation =
    'लक्ष्मी नगर, गली नंबर 4, दिल्ली / Laxmi Nagar, Lane 4, Delhi';

  const transcript = rawTranscript
    ? rawTranscript
    : isFollowUp
      ? defaultFollowUpTranscript
      : defaultInitialTranscript;

  const detectedFromText = extractDemoLocation(isFollowUp ? rawTranscript : combinedInput);
  let resolvedLocation = 'स्थान नहीं बताया / Not mentioned';
  let isLocationClear = false;

  if (detectedFromText) {
    resolvedLocation = detectedFromText;
    isLocationClear = true;
  } else if (isFollowUp) {
    resolvedLocation = rawTranscript
      ? rawTranscript.includes('/')
        ? rawTranscript
        : `${rawTranscript} / ${rawTranscript}`
      : defaultResolvedLocation;
    isLocationClear = true;
  } else if (gpsLocation) {
    resolvedLocation = `GPS स्थान (${gpsLocation}) / GPS Location (${gpsLocation})`;
    isLocationClear = true;
  }

  const fullConversation = [previousContext, transcript].filter(Boolean).join(' ');
  const { peopleCount, urgencyScore } = normalizePeopleCountAndUrgency(
    '4',
    fullConversation,
    'rescue',
    5,
  );

  const locHi = resolvedLocation.split('/')[0].trim();
  const locEn = (resolvedLocation.split('/')[1] || resolvedLocation).trim();

  return {
    demoMode: true,
    transcript,
    translation_hi: isLocationClear
      ? `हम चार लोग हैं, घर की छत पर फँसे हैं, बाढ़ का पानी बढ़ रहा है, एक छोटा बच्चा है, तुरंत मदद चाहिए। स्थान: ${locHi}।`
      : 'हम चार लोग हैं, घर की छत पर फँसे हैं, बाढ़ का पानी बढ़ रहा है, एक छोटा बच्चा है, तुरंत मदद चाहिए।',
    translation_en: isLocationClear
      ? `We are four people trapped on the roof of our house, floodwater is rising, there is one small child, we need immediate help. Location: ${locEn}.`
      : 'We are four people trapped on the roof of our house, floodwater is rising, there is one small child, we need immediate help.',
    detectedLanguageCode: 'hi-IN',
    detectedLanguageName: 'हिंदी · Hindi',
    needType: 'rescue',
    peopleCount,
    specialCases: '1 छोटा बच्चा / 1 small child',
    location: resolvedLocation,
    isLocationClear,
    urgencyScore,
    spokenSummary: isLocationClear
      ? `आपको बाढ़ से बचाव के लिए तुरंत मदद चाहिए, ${peopleCount} लोग और एक छोटा बच्चा है, स्थान ${locHi}। क्या यह जानकारी सही है?`
      : `आपको बाढ़ से बचाव के लिए तुरंत मदद चाहिए, ${peopleCount} लोग और एक छोटा बच्चा है। क्या यह जानकारी सही है?`,
    speechSummary: isLocationClear
      ? `ठीक है, मैंने समझ लिया। ${locHi} में ${peopleCount === MANY_PEOPLE_LABEL ? 'कई लोग' : `${numberToSpokenWords(Number(peopleCount) || 4, 'hi-IN')} लोग`} फँसे हैं, जिनमें एक छोटा बच्चा है। मदद भेजी जा रही है। क्या यह सही है?`
      : `ठीक है, मैंने समझ लिया। ${peopleCount === MANY_PEOPLE_LABEL ? 'कई लोग' : `${numberToSpokenWords(Number(peopleCount) || 4, 'hi-IN')} लोग`} फँसे हैं, जिनमें एक छोटा बच्चा है। मदद भेजी जा रही है। क्या यह सही है?`,
    englishSummary: isLocationClear
      ? `Urgent flood rescue needed for ${peopleCount} people including 1 small child at ${locEn}. Is this correct?`
      : `Urgent flood rescue needed for ${peopleCount} people including 1 small child. Location needs confirmation.`,
    locationFollowUpQuestion: DEFAULT_HINDI_FOLLOWUP,
    speechFollowUpQuestion: 'घबराएं नहीं। आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?',
    callerLocationExample: 'जैसे: लक्ष्मी नगर, बस स्टैंड के पास, मुख्य सड़क...',
    confirmationSpokenMessage: DEFAULT_HINDI_CONFIRM,
    speechConfirmationMessage:
      'ठीक है, आपकी जानकारी पक्की हो गई है। आप शांत रहें, मदद भेजी जा रही है। ज़रूरत हो तो एक एक दो पर कॉल करें।',
  };
}

function buildDemoTranslation(
  originalTranscript: string,
  location: string,
  specialCases: string,
): TranslationResult {
  const isTamil = /[\u0B80-\u0BFF]/.test(originalTranscript);
  const resolvedLoc =
    extractDemoLocation(location) ||
    (location && !/[\u0B80-\u0BFF]/.test(location)
      ? location
      : 'आर.के. पुरम, सेक्टर 4, दिल्ली / R.K. Puram, Sector 4, Delhi');
  const resolvedSpecial =
    specialCases && !/[\u0B80-\u0BFF]/.test(specialCases)
      ? specialCases
      : isTamil
        ? '2 घायल (गंभीर रक्तस्राव) / 2 injured (heavy bleeding)'
        : '1 छोटा बच्चा / 1 small child';

  if (isTamil) {
    return {
      translation_hi:
        'सड़क पर बड़ा हादसा हुआ है, दो लोग घायल हैं, एक को बहुत खून बह रहा है, तुरंत एंबुलेंस चाहिए।',
      translation_en:
        'A major road accident has occurred, two people are injured, one is bleeding heavily, we need an ambulance immediately.',
      location: resolvedLoc,
      specialCases: resolvedSpecial,
    };
  }

  return {
    translation_hi: originalTranscript,
    translation_en:
      'Emergency help requested (Demo Mode translation): people need urgent assistance at the reported location.',
    location: resolvedLoc,
    specialCases: resolvedSpecial,
  };
}

interface PersistedReportsPayload {
  demoSeeded: boolean;
  reports: DashboardRequest[];
}

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen);
}

function sanitizeCoords(rawCoords: unknown, fallbackLocation: string): DelhiCoords | null {
  if (rawCoords === null) return null;
  if (typeof rawCoords === 'object' && rawCoords !== null) {
    const c = rawCoords as Record<string, unknown>;
    const lat = Number(c.lat);
    const lng = Number(c.lng);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180 &&
      !c.approximate
    ) {
      return { lat, lng, approximate: false };
    }
  }
  return fallbackLocation ? resolveDelhiCoords(fallbackLocation) : null;
}

function sanitizeIncomingReport(raw: unknown): DashboardRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const id = clampString(obj.id, 64);
  if (!id) return null;
  const referenceId = clampString(obj.referenceId, 64, id) || id;

  const rawNeedType = typeof obj.needType === 'string' ? obj.needType.trim() : '';
  if (!VALID_NEED_TYPES.includes(rawNeedType as NeedType)) return null;
  const needType = rawNeedType as NeedType;

  const location = clampString(obj.location, 300);
  const originalTranscript = clampString(obj.originalTranscript, 2000);
  if (!location && !originalTranscript) return null;

  const rawUrgency = Number(obj.urgencyScore);
  const urgencyScore = Number.isFinite(rawUrgency)
    ? Math.max(1, Math.min(5, Math.round(rawUrgency)))
    : 3;

  const rawStatus = typeof obj.status === 'string' ? obj.status.trim() : 'new';
  const status: RequestStatus = VALID_REQUEST_STATUSES.includes(rawStatus as RequestStatus)
    ? (rawStatus as RequestStatus)
    : 'new';

  const rawCreatedAt = clampString(obj.createdAt, 64);
  const parsedDate = rawCreatedAt ? new Date(rawCreatedAt) : null;
  const createdAt =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toISOString()
      : new Date().toISOString();

  const translation_hi = clampString(obj.translation_hi, 2000) || undefined;
  const translation_en = clampString(obj.translation_en, 2000) || undefined;
  const detectedLanguageCode = clampString(obj.detectedLanguageCode, 24) || undefined;
  const detectedLanguageName = clampString(obj.detectedLanguageName, 80) || undefined;

  const rawOfflineMode = typeof obj.offlineMode === 'string' ? obj.offlineMode.trim() : '';
  const offlineMode: OfflineModeSource | undefined =
    rawOfflineMode === 'keyword' || rawOfflineMode === 'button' ? rawOfflineMode : undefined;

  const sosTypeLabel = clampString(obj.sosTypeLabel, 120) || undefined;
  const sosLabel = clampString(obj.sosLabel, 120) || undefined;
  const rawGpsUpdatedAt = clampString(obj.gpsUpdatedAt, 64);
  const parsedGpsDate = rawGpsUpdatedAt ? new Date(rawGpsUpdatedAt) : null;
  const gpsUpdatedAt =
    parsedGpsDate && !Number.isNaN(parsedGpsDate.getTime())
      ? parsedGpsDate.toISOString()
      : undefined;

  return {
    id,
    referenceId,
    needType,
    peopleCount: clampString(obj.peopleCount, 100, '1') || '1',
    specialCases: clampString(obj.specialCases, 300, 'कोई विशेष मामला नहीं / None mentioned'),
    location: location || 'Location: please confirm',
    ...(typeof obj.locationNeedsConfirmation === 'boolean'
      ? { locationNeedsConfirmation: obj.locationNeedsConfirmation }
      : {}),
    urgencyScore,
    originalTranscript: originalTranscript || location,
    ...(translation_hi ? { translation_hi } : {}),
    ...(translation_en ? { translation_en } : {}),
    ...(detectedLanguageCode ? { detectedLanguageCode } : {}),
    ...(detectedLanguageName ? { detectedLanguageName } : {}),
    createdAt,
    status,
    coords: sanitizeCoords(obj.coords, location),
    ...(obj.isDemo === true ? { isDemo: true } : {}),
    ...(offlineMode ? { offlineMode } : {}),
    ...(obj.isSos === true ? { isSos: true } : {}),
    ...(sosTypeLabel ? { sosTypeLabel } : {}),
    ...(sosLabel ? { sosLabel } : {}),
    ...(gpsUpdatedAt ? { gpsUpdatedAt } : {}),
  };
}

let reportsStore: DashboardRequest[] = [];
let demoSeeded = false;
let persistQueue: Promise<void> = Promise.resolve();

function persistReportsToDisk(): void {
  const snapshot: PersistedReportsPayload = {
    demoSeeded,
    reports: reportsStore,
  };
  const serialized = JSON.stringify(snapshot, null, 2);
  persistQueue = persistQueue
    .then(async () => {
      await fs.promises.mkdir(REPORTS_DATA_DIR, { recursive: true });
      const tmpPath = `${REPORTS_FILE_PATH}.tmp`;
      await fs.promises.writeFile(tmpPath, serialized, 'utf8');
      await fs.promises.rename(tmpPath, REPORTS_FILE_PATH);
    })
    .catch((err) => {
      console.error('Failed to persist reports.json:', err);
    });
}

function initializeReportsStore(): void {
  try {
    fs.mkdirSync(REPORTS_DATA_DIR, { recursive: true });
    if (fs.existsSync(REPORTS_FILE_PATH)) {
      const raw = fs.readFileSync(REPORTS_FILE_PATH, 'utf8');
      const parsed: unknown = JSON.parse(raw);

      if (Array.isArray(parsed)) {
        reportsStore = parsed
          .map((item) => sanitizeIncomingReport(item))
          .filter((item): item is DashboardRequest => item !== null)
          .slice(0, MAX_STORED_REPORTS);
        demoSeeded = reportsStore.length > 0;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Partial<PersistedReportsPayload>;
        const list = Array.isArray(obj.reports) ? obj.reports : [];
        reportsStore = list
          .map((item) => sanitizeIncomingReport(item))
          .filter((item): item is DashboardRequest => item !== null)
          .slice(0, MAX_STORED_REPORTS);
        demoSeeded = obj.demoSeeded === true;
      }
    }
  } catch (err) {
    console.warn('Could not read existing reports.json; initializing fresh store:', err);
    reportsStore = [];
    demoSeeded = false;
  }

  // Load Delhi demo reports into the server list once at startup
  if (!demoSeeded) {
    const existingIds = new Set(reportsStore.map((r) => r.id));
    const demoReports = createDelhiDemoRequests().filter((d) => !existingIds.has(d.id));
    reportsStore = [...reportsStore, ...demoReports].slice(0, MAX_STORED_REPORTS);
    demoSeeded = true;
    persistReportsToDisk();
  }
}

async function startServer() {
  initializeReportsStore();

  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, demoMode: !isGeminiConfigured() });
  });

  // Shared Reports API (in-memory + JSON file persistence across devices & restarts)
  app.get('/api/reports', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ reports: reportsStore });
  });

  app.post('/api/reports', (req, res) => {
    const sanitized = sanitizeIncomingReport(req.body);
    if (!sanitized) {
      res.status(400).json({ error: 'Invalid report payload' });
      return;
    }

    const existingIdx = reportsStore.findIndex((item) => item.id === sanitized.id);
    let saved: DashboardRequest;
    if (existingIdx >= 0) {
      const existing = reportsStore[existingIdx];
      saved = {
        ...sanitized,
        createdAt: existing.createdAt,
        status: existing.status,
      };
      reportsStore[existingIdx] = saved;
    } else {
      saved = sanitized;
      reportsStore = [saved, ...reportsStore].slice(0, MAX_STORED_REPORTS);
    }

    persistReportsToDisk();
    res.status(201).json({ report: saved });
  });

  const handlePatchReport = (req: express.Request, res: express.Response) => {
    const reportId = clampString(req.params.id, 64);
    const idx = reportsStore.findIndex((item) => item.id === reportId);
    if (idx < 0) {
      res.status(404).json({ error: 'Report not found' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const existing = reportsStore[idx];
    let nextStatus = existing.status;

    if (body.status !== undefined) {
      const rawStatus = typeof body.status === 'string' ? body.status.trim() : '';
      if (!VALID_REQUEST_STATUSES.includes(rawStatus as RequestStatus)) {
        res.status(400).json({ error: 'Invalid status value' });
        return;
      }
      nextStatus = rawStatus as RequestStatus;
    }

    const nextTranslationHi =
      typeof body.translation_hi === 'string' && body.translation_hi.trim()
        ? clampString(body.translation_hi, 2000)
        : existing.translation_hi;
    const nextTranslationEn =
      typeof body.translation_en === 'string' && body.translation_en.trim()
        ? clampString(body.translation_en, 2000)
        : existing.translation_en;
    const allowLocationUpdate =
      !existing.locationNeedsConfirmation ||
      existing.isSos === true ||
      body.coords !== undefined ||
      body.locationNeedsConfirmation === false;
    const nextLocation =
      typeof body.location === 'string' && body.location.trim() && allowLocationUpdate
        ? clampString(body.location, 300)
        : existing.location;
    const nextLocationNeedsConfirmation =
      typeof body.locationNeedsConfirmation === 'boolean'
        ? body.locationNeedsConfirmation
        : existing.locationNeedsConfirmation;
    const nextSpecialCases =
      typeof body.specialCases === 'string' && body.specialCases.trim()
        ? clampString(body.specialCases, 300)
        : existing.specialCases;
    const nextCoords =
      body.coords !== undefined
        ? sanitizeCoords(body.coords, nextLocation)
        : typeof body.location === 'string' && (!existing.coords || existing.coords.approximate)
          ? resolveDelhiCoords(nextLocation)
          : existing.coords;
    const rawGpsUpdatedAt = clampString(body.gpsUpdatedAt, 64);
    const parsedGpsDate = rawGpsUpdatedAt ? new Date(rawGpsUpdatedAt) : null;
    const nextGpsUpdatedAt =
      parsedGpsDate && !Number.isNaN(parsedGpsDate.getTime())
        ? parsedGpsDate.toISOString()
        : existing.gpsUpdatedAt;

    const updated: DashboardRequest = {
      ...existing,
      status: nextStatus,
      location: nextLocation,
      ...(typeof nextLocationNeedsConfirmation === 'boolean'
        ? { locationNeedsConfirmation: nextLocationNeedsConfirmation }
        : {}),
      specialCases: nextSpecialCases,
      coords: nextCoords,
      ...(nextTranslationHi ? { translation_hi: nextTranslationHi } : {}),
      ...(nextTranslationEn ? { translation_en: nextTranslationEn } : {}),
      ...(nextGpsUpdatedAt ? { gpsUpdatedAt: nextGpsUpdatedAt } : {}),
    };

    reportsStore[idx] = updated;
    persistReportsToDisk();
    res.json({ report: updated });
  };

  app.patch('/api/reports/:id', handlePatchReport);
  app.patch('/api/reports/:id/status', handlePatchReport);

  app.post('/api/reports/load-demo', (_req, res) => {
    const nonDemo = reportsStore.filter((item) => !item.isDemo);
    const demoItems = createDelhiDemoRequests();
    reportsStore = [...nonDemo, ...demoItems].slice(0, MAX_STORED_REPORTS);
    demoSeeded = true;
    persistReportsToDisk();
    res.json({ reports: reportsStore });
  });

  app.delete('/api/reports', (_req, res) => {
    reportsStore = [];
    demoSeeded = true;
    persistReportsToDisk();
    res.json({ reports: reportsStore });
  });

  app.post('/api/analyze-emergency', async (req, res) => {
    try {
      const rawTranscript =
        typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
      const audioBase64 =
        typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const rawMimeType =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
      const previousContext =
        typeof req.body?.previousContext === 'string' ? req.body.previousContext.trim() : '';
      const preferredLanguageCode =
        typeof req.body?.preferredLanguageCode === 'string'
          ? req.body.preferredLanguageCode.trim()
          : '';
      const gpsLocation =
        typeof req.body?.gpsLocation === 'string' ? req.body.gpsLocation.trim() : '';

      if (!rawTranscript && !audioBase64) {
        res.status(400).json({
          error: 'कोई आवाज़ या संदेश नहीं मिला। / No voice recording or message received.',
        });
        return;
      }

      if (rawTranscript.length > 2500) {
        res.status(400).json({
          error: 'संदेश बहुत लंबा है। कृपया संक्षेप में बोलें। / Message is too long. Please keep it brief.',
        });
        return;
      }

      const buildOfflineKeywordResponse = (
        transcriptText: string,
        demoModeFlag: boolean,
      ): EmergencyAnalysis & { offlineMode: 'keyword'; demoMode?: boolean } => {
        const offlineReport = analyzeWithOfflineKeywords(transcriptText, {
          previousContext,
          preferredLanguageCode,
          gpsLocation,
        });
        return {
          transcript: transcriptText,
          translation_hi: offlineReport.translation_hi || transcriptText,
          translation_en: offlineReport.translation_en || offlineReport.englishSummary,
          detectedLanguageCode: offlineReport.detectedLanguageCode,
          detectedLanguageName: offlineReport.detectedLanguageName,
          needType: offlineReport.needType,
          peopleCount: offlineReport.peopleCount,
          specialCases: offlineReport.specialCases,
          location: offlineReport.location,
          isLocationClear: offlineReport.isLocationClear,
          urgencyScore: offlineReport.urgencyScore,
          spokenSummary: offlineReport.spokenSummary,
          speechSummary: offlineReport.speechSummary || offlineReport.spokenSummary,
          englishSummary: offlineReport.englishSummary,
          locationFollowUpQuestion: offlineReport.locationFollowUpQuestion,
          speechFollowUpQuestion:
            offlineReport.speechFollowUpQuestion || offlineReport.locationFollowUpQuestion,
          callerLocationExample: offlineReport.callerLocationExample || '',
          confirmationSpokenMessage: offlineReport.confirmationSpokenMessage,
          speechConfirmationMessage:
            offlineReport.speechConfirmationMessage || offlineReport.confirmationSpokenMessage,
          offlineMode: 'keyword',
          ...(demoModeFlag ? { demoMode: true } : {}),
        };
      };

      if (!isGeminiConfigured()) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        if (rawTranscript) {
          res.json(buildOfflineKeywordResponse(rawTranscript, true));
          return;
        }
        // No API key and audio-only input: speech transcription cannot run -> trigger picture buttons offline fallback
        res.status(503).json({
          demoMode: true,
          offlineFallback: true,
          transcriptionFailed: true,
          error:
            'माफ़ कीजिए, आवाज़ समझ नहीं आई। नीचे बटन दबाइए। / Offline mode active — please tap an emergency button below.',
        });
        return;
      }

      const ai = getAiClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> =
        [];

      if (audioBase64) {
        const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '');
        parts.push({
          inlineData: {
            mimeType: normalizeAudioMimeType(rawMimeType),
            data: cleanBase64,
          },
        });
      }

      const instructionLines: string[] = [];
      if (previousContext) {
        instructionLines.push(
          `Previous emergency request from this user (preserve all emergency details and merge with the new location answer): "${previousContext}"`,
        );
        if (preferredLanguageCode) {
          instructionLines.push(
            `The user's established language code from the first message is "${preferredLanguageCode}". Keep spokenSummary, locationFollowUpQuestion, and confirmationSpokenMessage in this language unless the user clearly switched languages.`,
          );
        }
        instructionLines.push(
          audioBase64
            ? 'The attached audio is the user answering the location follow-up question. Transcribe ONLY this new audio in "transcript", merge the location with the previous request, and extract the updated complete emergency details.'
            : `New location follow-up answer typed by the user: "${rawTranscript}". Merge it with the previous request and extract the updated complete emergency details.`,
        );
      } else {
        instructionLines.push(
          audioBase64
            ? 'Transcribe the attached emergency voice recording in the exact language spoken, detect the language automatically, and extract all structured emergency details in one step.'
            : `Emergency message typed by the user: "${rawTranscript}". Detect the language automatically and extract all structured emergency details.`,
        );
      }

      if (gpsLocation) {
        instructionLines.push(`Device GPS coordinates: ${gpsLocation}`);
      }

      parts.push({ text: instructionLines.join('\n') });

      const parsed = await generateEmergencyAnalysis(ai, parts);

      const finalTranscript = String(parsed.transcript ?? rawTranscript ?? '').trim();
      if (audioBase64 && !finalTranscript) {
        res.status(422).json({
          code: 'NO_SPEECH',
          error:
            'कोई आवाज़ साफ़ सुनाई नहीं दी। कृपया दोबारा बोलें या लिखें। / No speech heard clearly. Please speak again or type.',
        });
        return;
      }

      const needType: NeedType = VALID_NEED_TYPES.includes(parsed.needType as NeedType)
        ? (parsed.needType as NeedType)
        : 'rescue';

      const urgencyNum = Math.round(Number(parsed.urgencyScore));
      const rawUrgencyScore = Number.isFinite(urgencyNum) ? Math.min(5, Math.max(1, urgencyNum)) : 3;

      const fullConversationText = [previousContext, finalTranscript].filter(Boolean).join(' ');
      const { peopleCount, urgencyScore } = normalizePeopleCountAndUrgency(
        String(parsed.peopleCount || ''),
        fullConversationText,
        needType,
        rawUrgencyScore,
      );

      const location = String(parsed.location || 'स्थान नहीं बताया / Not mentioned').trim();
      const isLocationClear = Boolean(parsed.isLocationClear) && !isLocationPlaceholder(location);

      const detectedLanguageCode = String(
        parsed.detectedLanguageCode || preferredLanguageCode || 'hi-IN',
      ).trim();
      const detectedLanguageName = String(
        parsed.detectedLanguageName ||
          (detectedLanguageCode.startsWith('en') ? 'English' : 'हिंदी · Hindi'),
      ).trim();

      const langLower = detectedLanguageCode.toLowerCase();

      const translation_hi = String(
        parsed.translation_hi || (langLower.startsWith('hi') ? fullConversationText : ''),
      ).trim();
      const translation_en = String(
        parsed.translation_en ||
          (langLower.startsWith('en') ? fullConversationText : parsed.englishSummary || ''),
      ).trim();

      const locationFollowUpQuestion =
        langLower.startsWith('hi')
          ? DEFAULT_HINDI_FOLLOWUP
          : String(parsed.locationFollowUpQuestion || DEFAULT_HINDI_FOLLOWUP).trim();

      const result: EmergencyAnalysis = {
        transcript: finalTranscript,
        translation_hi,
        translation_en,
        detectedLanguageCode,
        detectedLanguageName,
        needType,
        peopleCount,
        specialCases: String(
          parsed.specialCases || 'कोई विशेष मामला नहीं / None mentioned',
        ).trim(),
        location: isLocationClear ? location : 'स्थान नहीं बताया / Not mentioned',
        isLocationClear,
        urgencyScore,
        spokenSummary: String(
          parsed.spokenSummary ||
            'हमें आपकी मदद की जानकारी मिल गई है। क्या यह जानकारी सही है?',
        ).trim(),
        speechSummary: toNaturalSpeechText(
          String(
            parsed.speechSummary ||
              parsed.spokenSummary ||
              'ठीक है, मैंने समझ लिया। मदद भेजी जा रही है। क्या यह सही है?',
          ),
          detectedLanguageCode,
        ),
        englishSummary: String(
          parsed.englishSummary || 'Emergency request received. Please verify the details.',
        ).trim(),
        locationFollowUpQuestion,
        speechFollowUpQuestion: toNaturalSpeechText(
          String(parsed.speechFollowUpQuestion || locationFollowUpQuestion),
          detectedLanguageCode,
        ),
        callerLocationExample: String(parsed.callerLocationExample || '').trim(),
        confirmationSpokenMessage: String(
          parsed.confirmationSpokenMessage || DEFAULT_HINDI_CONFIRM,
        ).trim(),
        speechConfirmationMessage: toNaturalSpeechText(
          String(
            parsed.speechConfirmationMessage ||
              parsed.confirmationSpokenMessage ||
              DEFAULT_HINDI_CONFIRM,
          ),
          detectedLanguageCode,
        ),
      };

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.json(result);
    } catch (error) {
      console.error('Error analyzing emergency input:', error);
      const rawTranscript =
        typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
      const previousContext =
        typeof req.body?.previousContext === 'string' ? req.body.previousContext.trim() : '';
      const preferredLanguageCode =
        typeof req.body?.preferredLanguageCode === 'string'
          ? req.body.preferredLanguageCode.trim()
          : '';
      const gpsLocation =
        typeof req.body?.gpsLocation === 'string' ? req.body.gpsLocation.trim() : '';
      const partialTranscript =
        typeof error === 'object' &&
        error !== null &&
        'partialTranscript' in error &&
        typeof (error as { partialTranscript?: unknown }).partialTranscript === 'string'
          ? (error as { partialTranscript: string }).partialTranscript.trim()
          : '';

      const fallbackTranscript = rawTranscript || partialTranscript;
      if (fallbackTranscript) {
        const offlineReport = analyzeWithOfflineKeywords(fallbackTranscript, {
          previousContext,
          preferredLanguageCode,
          gpsLocation,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.json({
          transcript: fallbackTranscript,
          translation_hi: offlineReport.translation_hi || fallbackTranscript,
          translation_en: offlineReport.translation_en || offlineReport.englishSummary,
          detectedLanguageCode: offlineReport.detectedLanguageCode,
          detectedLanguageName: offlineReport.detectedLanguageName,
          needType: offlineReport.needType,
          peopleCount: offlineReport.peopleCount,
          specialCases: offlineReport.specialCases,
          location: offlineReport.location,
          isLocationClear: offlineReport.isLocationClear,
          urgencyScore: offlineReport.urgencyScore,
          spokenSummary: offlineReport.spokenSummary,
          speechSummary: offlineReport.speechSummary || offlineReport.spokenSummary,
          englishSummary: offlineReport.englishSummary,
          locationFollowUpQuestion: offlineReport.locationFollowUpQuestion,
          speechFollowUpQuestion:
            offlineReport.speechFollowUpQuestion || offlineReport.locationFollowUpQuestion,
          callerLocationExample: offlineReport.callerLocationExample || '',
          confirmationSpokenMessage: offlineReport.confirmationSpokenMessage,
          speechConfirmationMessage:
            offlineReport.speechConfirmationMessage || offlineReport.confirmationSpokenMessage,
          offlineMode: 'keyword',
        });
        return;
      }

      const formatted = formatUpstreamApiError(error);
      res.status(formatted.status).json({
        error: formatted.error,
        offlineFallback: true,
        transcriptionFailed: true,
      });
    }
  });

  app.post('/api/tts', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const languageCode =
        typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim() : 'hi-IN';

      if (!text) {
        res.status(400).json({ error: 'No text provided for speech synthesis.' });
        return;
      }
      if (text.length > 1000) {
        res.status(400).json({ error: 'Text too long for speech synthesis.' });
        return;
      }

      if (!isGeminiConfigured()) {
        console.warn(
          '[TTS Fallback] GEMINI_API_KEY is not configured -> client will fall back to browser device voice (speechSynthesis)',
        );
        res.status(503).json({
          demoMode: true,
          error: 'Voice generation unavailable in Demo Mode',
        });
        return;
      }

      const ai = getTtsAiClient();
      const audio = await generateTtsAudio(ai, text, languageCode);

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.json(audio);
    } catch (error) {
      const reason = summarizeTtsFailureReason(error);
      console.error(`[TTS Fallback] /api/tts returning fallback error (${reason})`);
      const status = getErrorStatus(error);
      const httpStatus = status === 429 ? 429 : status === 503 || status === 504 ? 503 : 502;
      res.status(httpStatus).json({
        error: 'Voice generation unavailable',
      });
    }
  });

  app.post('/api/retranslate-summary', async (req, res) => {
    try {
      const report =
        req.body?.report && typeof req.body.report === 'object'
          ? (req.body.report as Record<string, unknown>)
          : null;
      const targetLanguageCode =
        typeof req.body?.targetLanguageCode === 'string'
          ? req.body.targetLanguageCode.trim()
          : 'hi-IN';
      const targetLanguageName =
        typeof req.body?.targetLanguageName === 'string'
          ? req.body.targetLanguageName.trim()
          : '';

      if (!report) {
        res.status(400).json({ error: 'Missing emergency report to re-translate.' });
        return;
      }

      if (!isGeminiConfigured()) {
        res.status(503).json({
          demoMode: true,
          error: 'Gemini API key not configured',
        });
        return;
      }

      const ai = getAiClient();
      const translated = await generateSummaryRetranslation(
        ai,
        report,
        targetLanguageCode,
        targetLanguageName,
      );

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.json({
        detectedLanguageCode: targetLanguageCode,
        detectedLanguageName:
          targetLanguageName ||
          TTS_LANGUAGE_NAMES[targetLanguageCode.toLowerCase().split('-')[0]] ||
          targetLanguageCode,
        ...translated,
      });
    } catch (error) {
      console.error('Error re-translating summary:', error);
      const mapped = formatUpstreamApiError(error);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/translate-request', async (req, res) => {
    try {
      const originalTranscript =
        typeof req.body?.originalTranscript === 'string'
          ? req.body.originalTranscript.trim()
          : '';
      const location =
        typeof req.body?.location === 'string' ? req.body.location.trim() : '';
      const specialCases =
        typeof req.body?.specialCases === 'string' ? req.body.specialCases.trim() : '';

      if (!originalTranscript) {
        res.status(400).json({ error: 'अनुवाद के लिए संदेश उपलब्ध नहीं है / No text to translate.' });
        return;
      }
      if (originalTranscript.length > 2500) {
        res.status(400).json({ error: 'संदेश बहुत लंबा है / Message is too long.' });
        return;
      }

      if (!isGeminiConfigured()) {
        const demoTranslated = buildDemoTranslation(originalTranscript, location, specialCases);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.json(demoTranslated);
        return;
      }

      const ai = getAiClient();
      const translated = await generateRequestTranslation(
        ai,
        originalTranscript,
        location,
        specialCases,
      );

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.json(translated);
    } catch (error) {
      console.error('Error translating saved request:', error);
      const formatted = formatUpstreamApiError(error);
      res.status(formatted.status).json({
        error: formatted.error,
      });
    }
  });

  type ConfirmDecision = 'yes' | 'no' | 'unclear';

  function matchConfirmationIntent(rawText: string): ConfirmDecision {
    const cleaned = rawText
      .trim()
      .toLowerCase()
      .replace(/[.,!?।|"'“”()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return 'unclear';

    const tokens = new Set(cleaned.split(' '));

    // Check explicit NO phrases and words FIRST (so "sahi nahi hai" / "not right" maps to NO, not YES)
    const noPhrases = [
      'sahi nahi',
      'sahi nahin',
      'theek nahi',
      'thik nahi',
      'not right',
      'not correct',
      'सही नहीं',
      'ठीक नहीं',
      'சரி இல்லை',
      'சரியில்லை',
      'गलत है',
      'galat hai',
    ];
    if (noPhrases.some((p) => cleaned.includes(p))) {
      return 'no';
    }

    const noExactWords = [
      'nahin',
      'nahi',
      'naa',
      'na',
      'no',
      'nope',
      'nah',
      'galat',
      'ghalat',
      'wrong',
      'incorrect',
      'change',
      'edit',
      'badlo',
      'illai',
      'illa',
      'kaadu',
      'thavaru',
      'thappu',
      'नहीं',
      'नही',
      'ना',
      'गलत',
      'ग़लत',
      'बदलो',
      'இல்லை',
      'இல்ல',
      'தவறு',
      'தப்பு',
      'না',
      'ভুল',
      'కాదు',
      'తప్పు',
      'नाही',
      'चुकीचे',
      'ના',
      'ખોટું',
      'ಇಲ್ಲ',
      'ತಪ್ಪು',
      'അല്ല',
      'തെറ്റ്',
      'ਨਹੀਂ',
      'ਗਲਤ',
      'نہیں',
      'غلط',
    ];
    if (noExactWords.some((w) => tokens.has(w))) {
      return 'no';
    }

    const yesPhrases = [
      'sahi hai',
      'theek hai',
      'thik hai',
      'ji haan',
      'ji ha',
      'yes correct',
      'all good',
      'सही है',
      'ठीक है',
      'जी हाँ',
      'जी हां',
      'சரி தான்',
      'சரிதான்',
      'ঠিক আছে',
      'ਠੀਕ ਹੈ',
      'ٹھیک ہے',
    ];
    if (yesPhrases.some((p) => cleaned.includes(p))) {
      return 'yes';
    }

    const yesExactWords = [
      'haan',
      'haa',
      'ha',
      'han',
      'ji',
      'sahi',
      'theek',
      'thik',
      'bilkul',
      'pakka',
      'yes',
      'yeah',
      'yep',
      'yup',
      'correct',
      'right',
      'ok',
      'okay',
      'confirm',
      'confirmed',
      'aam',
      'aama',
      'aamaa',
      'aamaam',
      'houdu',
      'haudu',
      'avunu',
      'sari',
      'seri',
      'हाँ',
      'हां',
      'हा',
      'जी',
      'सही',
      'ठीक',
      'बिल्कुल',
      'पक्का',
      'ஆம்',
      'ஆமா',
      'ஆமாம்',
      'சரி',
      'சரியானது',
      'হ্যাঁ',
      'అవును',
      'సరి',
      'होय',
      'बरोबर',
      'હા',
      'બરાબર',
      'ಹೌದು',
      'ಸರಿ',
      'അതെ',
      'ശരി',
      'ਹਾਂ',
      'ہاں',
    ];
    if (yesExactWords.some((w) => tokens.has(w))) {
      return 'yes';
    }

    return 'unclear';
  }

  const VOICE_CONFIRM_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      transcript: {
        type: Type.STRING,
        description: 'Exact verbatim transcription of what the caller said in their spoken language.',
      },
      decision: {
        type: Type.STRING,
        description:
          'Must be strictly one of: "yes" (caller confirms details are correct: e.g. haan, ha, sahi hai, yes, theek hai, houdu, haudu, avunu, aamaa, ஆம், சரி), "no" (caller says something is wrong/needs change: e.g. nahin, no, galat, illa, kaadu, illai, இல்லை), or "unclear" (inaudible, ambiguous, or unrelated).',
      },
    },
    required: ['transcript', 'decision'],
  };

  app.post('/api/voice-confirm', async (req, res) => {
    try {
      const rawTranscript =
        typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
      const audioBase64 =
        typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const rawMimeType =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
      const languageCode =
        typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim() : 'hi-IN';

      if (!rawTranscript && !audioBase64) {
        res.status(400).json({ decision: 'unclear', transcript: '' });
        return;
      }

      // Fast path: if text was supplied and matches simple YES/NO words directly, return immediately
      if (rawTranscript) {
        const directMatch = matchConfirmationIntent(rawTranscript);
        if (directMatch !== 'unclear' || !isGeminiConfigured()) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.json({
            decision: directMatch,
            transcript: rawTranscript,
            demoMode: !isGeminiConfigured(),
          });
          return;
        }
      }

      // Demo Mode without GEMINI_API_KEY
      if (!isGeminiConfigured()) {
        const isTamil = languageCode.toLowerCase().startsWith('ta');
        const demoTranscript = rawTranscript || (isTamil ? 'ஆம், சரி' : 'हाँ, सही है');
        const decision = rawTranscript ? matchConfirmationIntent(rawTranscript) : 'yes';
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.json({
          decision,
          transcript: demoTranscript,
          demoMode: true,
        });
        return;
      }

      const ai = getAiClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> =
        [];
      if (audioBase64) {
        const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '');
        parts.push({
          inlineData: {
            mimeType: normalizeAudioMimeType(rawMimeType),
            data: cleanBase64,
          },
        });
      }
      parts.push({
        text: audioBase64
          ? `The caller (language: ${languageCode}) was asked "Is this emergency summary correct?". Transcribe what they said verbatim in their language and classify decision as "yes", "no", or "unclear". Treat haan, ha, sahi hai, yes, theek hai, houdu, haudu, avunu, aamaa, ஆம், சரி as "yes". Treat nahin, no, galat, illa, kaadu, illai, இல்லை, wrong as "no".`
          : `The caller (language: ${languageCode}) answered "${rawTranscript}" when asked "Is this emergency summary correct?". Classify decision as "yes", "no", or "unclear".`,
      });

      let parsed: { transcript?: string; decision?: string } | null = null;
      let lastError: unknown;
      for (let i = 0; i < GEMINI_RELIABLE_ATTEMPTS.length; i += 1) {
        const attempt = GEMINI_RELIABLE_ATTEMPTS[i];
        try {
          const response = await withTimeout(
            ai.models.generateContent({
              model: attempt.model,
              contents: { parts },
              config: {
                systemInstruction:
                  'Classify an Indian emergency caller confirmation reply strictly as JSON with transcript and decision ("yes", "no", or "unclear").',
                ...(attempt.useLowThinking
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
                responseMimeType: 'application/json',
                responseSchema: VOICE_CONFIRM_SCHEMA,
              },
            }),
            attempt.timeoutMs,
            attempt.model,
          );

          const rawJson = (response.text ?? '').trim();
          const start = rawJson.indexOf('{');
          const end = rawJson.lastIndexOf('}');
          if (start >= 0 && end > start) {
            parsed = JSON.parse(rawJson.slice(start, end + 1)) as {
              transcript?: string;
              decision?: string;
            };
            break;
          }
          const parseErr = new Error(`Invalid JSON from ${attempt.model}`) as Error & {
            status?: number;
          };
          parseErr.status = 502;
          throw parseErr;
        } catch (err) {
          lastError = err;
          if (!shouldRetryOrFallback(err) || i === GEMINI_RELIABLE_ATTEMPTS.length - 1) {
            break;
          }
          if (attempt.retryDelayAfterMs > 0) {
            await new Promise((r) => setTimeout(r, attempt.retryDelayAfterMs));
          }
        }
      }

      if (!parsed) {
        throw lastError || new Error('Could not classify voice confirmation');
      }

      const transcript = String(parsed.transcript || rawTranscript || '').trim();
      const keywordMatch = matchConfirmationIntent(transcript);
      const rawModelDecision = String(parsed.decision || '').trim().toLowerCase();
      let decision: ConfirmDecision = 'unclear';
      if (keywordMatch !== 'unclear') {
        decision = keywordMatch;
      } else if (rawModelDecision === 'yes' || rawModelDecision === 'no') {
        decision = rawModelDecision;
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.json({ decision, transcript });
    } catch (error) {
      console.error('Error classifying voice confirmation:', error);
      const formatted = formatUpstreamApiError(error);
      res.status(formatted.status).json({ error: formatted.error });
    }
  });

  function applyDemoCorrection(
    currentReport: Record<string, unknown>,
    rawTranscript: string,
  ): EmergencyAnalysis & { correctionTranscript: string; demoMode: true } {
    const langCode = String(currentReport.detectedLanguageCode || 'hi-IN');
    const langName = String(currentReport.detectedLanguageName || 'हिंदी · Hindi');
    const isTamil = langCode.toLowerCase().startsWith('ta');
    const isEnglish = langCode.toLowerCase().startsWith('en');

    let needType: NeedType = VALID_NEED_TYPES.includes(currentReport.needType as NeedType)
      ? (currentReport.needType as NeedType)
      : 'rescue';
    let peopleCount = String(currentReport.peopleCount || '1');
    let specialCases = String(
      currentReport.specialCases || 'कोई विशेष मामला नहीं / None mentioned',
    );
    let location = String(currentReport.location || 'स्थान नहीं बताया / Not mentioned');
    let urgencyScore = Number(currentReport.urgencyScore) || 4;
    const origTranscript = String(currentReport.originalTranscript || '');

    const correctionText =
      rawTranscript.trim() ||
      (isTamil ? 'ஆறு பேர் சிக்கியுள்ளோம்' : 'हम छह लोग हैं');
    const lower = correctionText.toLowerCase();
    let updatedSomething = false;

    // 1. Check for location correction
    const locMatch = extractDemoLocation(correctionText);
    if (locMatch) {
      location = locMatch;
      updatedSomething = true;
    }

    // 2. Check for people count correction (digits, Hindi/Tamil/English number words, or "many")
    const wordToNum: Record<string, string> = {
      one: '1',
      ek: '1',
      एक: '1',
      ஒன்று: '1',
      ஒரு: '1',
      two: '2',
      do: '2',
      दो: '2',
      இரண்டு: '2',
      three: '3',
      teen: '3',
      तीन: '3',
      மூன்று: '3',
      four: '4',
      chaar: '4',
      char: '4',
      चार: '4',
      நான்கு: '4',
      five: '5',
      paanch: '5',
      panch: '5',
      पांच: '5',
      पाँच: '5',
      ஐந்து: '5',
      six: '6',
      chhe: '6',
      che: '6',
      छह: '6',
      ஆறு: '6',
      seven: '7',
      saat: '7',
      सात: '7',
      ஏழு: '7',
      eight: '8',
      aath: '8',
      आठ: '8',
      எட்டு: '8',
      nine: '9',
      nau: '9',
      नौ: '9',
      ஒன்பது: '9',
      ten: '10',
      das: '10',
      दस: '10',
      பத்து: '10',
    };
    const digitMatch = correctionText.match(/\b(\d{1,3})\b/);
    const manyMatch = /(bahut saare|bahut sare|kai log|kaafi log|so many|many people|many|बहुत सारे|कई लोग|நிறைய பேர்|பலர்)/i.test(
      correctionText,
    );
    if (manyMatch) {
      const normalized = normalizePeopleCountAndUrgency(
        'many',
        correctionText,
        needType,
        urgencyScore,
      );
      peopleCount = normalized.peopleCount;
      urgencyScore = normalized.urgencyScore;
      updatedSomething = true;
    } else if (digitMatch) {
      const normalized = normalizePeopleCountAndUrgency(
        digitMatch[1],
        correctionText,
        needType,
        urgencyScore,
      );
      peopleCount = normalized.peopleCount;
      urgencyScore = normalized.urgencyScore;
      updatedSomething = true;
    } else {
      for (const [word, num] of Object.entries(wordToNum)) {
        if (lower.includes(word)) {
          const normalized = normalizePeopleCountAndUrgency(
            num,
            correctionText,
            needType,
            urgencyScore,
          );
          peopleCount = normalized.peopleCount;
          urgencyScore = normalized.urgencyScore;
          updatedSomething = true;
          break;
        }
      }
    }

    // 3. Check for need type correction
    if (/(medical|ambulance|doctor|hospital|दवाई|डॉक्टर|एंबुलेंस|ஆம்புலன்ஸ்|மருத்துவ)/i.test(lower)) {
      needType = 'medical';
      updatedSomething = true;
    } else if (/(food|khana|ration|खाना|भोजन|உணவு)/i.test(lower)) {
      needType = 'food';
      updatedSomething = true;
    } else if (/(drinking water|water|paani|पानी|தண்ணீர்)/i.test(lower) && !/(flood|बाढ़|வெள்ள)/i.test(lower)) {
      needType = 'water';
      updatedSomething = true;
    } else if (/(shelter|sharan|camp|आश्रय|तंबू|தங்குமிடம்)/i.test(lower)) {
      needType = 'shelter';
      updatedSomething = true;
    } else if (/(police|पुलिस|காவல்துறை)/i.test(lower)) {
      needType = 'police';
      updatedSomething = true;
    } else if (/(rescue|flood|trapped|बचाव|बाढ़|மீட்பு)/i.test(lower)) {
      needType = 'rescue';
      updatedSomething = true;
    }

    // 4. Check for special cases correction
    if (/(baby|child|baccha|bacche|बच्चा|बच्चे|குழந்தை)/i.test(lower)) {
      specialCases = 'छोटे बच्चे / Small children';
      updatedSomething = true;
    } else if (/(elderly|old|bujurg|dadi|dada|बुजुर्ग|दादी|பாட்டி|வயதான)/i.test(lower)) {
      specialCases = 'बुजुर्ग व्यक्ति / Elderly person';
      updatedSomething = true;
    } else if (/(pregnant|garbhvati|गर्भवती|கர்ப்பிணி)/i.test(lower)) {
      specialCases = 'गर्भवती महिला / Pregnant woman';
      updatedSomething = true;
    } else if (/(injured|bleeding|ghayal|घायल|चोट|காயம்)/i.test(lower)) {
      specialCases = 'घायल व्यक्ति / Injured person';
      updatedSomething = true;
    }

    // If audio/unrecognized correction came in Demo Mode, update location if text was typed
    // or increment peopleCount by 1 so the caller clearly sees only one detail updated.
    if (!updatedSomething) {
      if (rawTranscript.trim() && !/[\u0B80-\u0BFF]/.test(rawTranscript.trim())) {
        location = `${rawTranscript.trim()} / ${rawTranscript.trim()}`;
      } else {
        const curNum = parseInt(peopleCount, 10);
        peopleCount = String(Number.isFinite(curNum) ? curNum + 1 : 5);
      }
    }

    const isLocationClear = !isLocationPlaceholder(location);
    const locHi = location.split('/')[0].trim();
    const locEn = (location.split('/')[1] || location).trim();

    const needLabelMap: Record<NeedType, { hi: string; en: string; ta: string }> = {
      rescue: { hi: 'बचाव', en: 'Rescue', ta: 'மீட்பு உதவி' },
      medical: { hi: 'मेडिकल सहायता', en: 'Medical help', ta: 'மருத்துவ உதவி' },
      food: { hi: 'खाना', en: 'Food', ta: 'உணவு உதவி' },
      water: { hi: 'पानी', en: 'Water', ta: 'தண்ணீர் உதவி' },
      shelter: { hi: 'आश्रय', en: 'Shelter', ta: 'தங்குமிடம்' },
      police: { hi: 'पुलिस सहायता', en: 'Police help', ta: 'காவல்துறை உதவி' },
    };
    const needMeta = needLabelMap[needType];

    const spokenSummary = isTamil
      ? `புதுப்பிக்கப்பட்ட தகவல்: ${needMeta.ta}, ${peopleCount} பேர், இடம்: ${locEn}. இந்தத் தகவல் சரியானதா?`
      : isEnglish
        ? `Updated summary: ${needMeta.en} needed for ${peopleCount} people at ${locEn}. Is this correct?`
        : `अपडेट की गई जानकारी: आपको ${needMeta.hi} चाहिए, ${peopleCount} लोग हैं, स्थान ${locHi}। क्या यह जानकारी सही है?`;

    const spokenPeopleHi =
      peopleCount === MANY_PEOPLE_LABEL
        ? 'कई लोग'
        : `${numberToSpokenWords(Number(peopleCount) || 1, 'hi-IN')} लोग`;
    const spokenPeopleEn =
      peopleCount === MANY_PEOPLE_LABEL
        ? 'many people'
        : `${numberToSpokenWords(Number(peopleCount) || 1, 'en-IN')} people`;
    const spokenPeopleTa =
      peopleCount === MANY_PEOPLE_LABEL
        ? 'பல பேர்'
        : `${numberToSpokenWords(Number(peopleCount) || 1, 'ta-IN')} பேர்`;

    const speechSummary = toNaturalSpeechText(
      isTamil
        ? `சரி, மாற்றிவிட்டேன். ${locEn} பகுதியில் ${spokenPeopleTa} உள்ளனர். ${needMeta.ta} அனுப்பப்படுகிறது. இப்போது சரியா?`
        : isEnglish
          ? `Alright, I have updated that. ${spokenPeopleEn} need ${needMeta.en.toLowerCase()} at ${locEn}. Help is being arranged. Is this right now?`
          : `ठीक है, मैंने बदल दिया है। ${locHi} में ${spokenPeopleHi} हैं। ${needMeta.hi} के लिए मदद भेजी जा रही है। क्या अब यह सही है?`,
      langCode,
    );

    const englishSummary = `Updated summary: ${needMeta.en} needed for ${peopleCount} people (${specialCases.split('/').pop()?.trim() || 'none'}) at ${locEn}. Is this correct?`;

    const updatedOriginal = origTranscript
      ? `${origTranscript} | ${correctionText}`
      : correctionText;

    return {
      demoMode: true,
      correctionTranscript: correctionText,
      transcript: updatedOriginal,
      translation_hi: String(currentReport.translation_hi || '').trim()
        ? `${String(currentReport.translation_hi).trim()} (अपडेट: ${peopleCount} लोग, स्थान ${locHi})`
        : `${needMeta.hi} चाहिए, ${peopleCount} लोग, स्थान ${locHi}।`,
      translation_en: String(currentReport.translation_en || '').trim()
        ? `${String(currentReport.translation_en).trim()} (Updated: ${peopleCount} people, location ${locEn})`
        : `${needMeta.en} needed for ${peopleCount} people at ${locEn}.`,
      detectedLanguageCode: langCode,
      detectedLanguageName: langName,
      needType,
      peopleCount,
      specialCases,
      location,
      isLocationClear,
      urgencyScore: Math.min(5, Math.max(1, urgencyScore)),
      spokenSummary,
      speechSummary,
      englishSummary,
      locationFollowUpQuestion: String(
        currentReport.locationFollowUpQuestion || DEFAULT_HINDI_FOLLOWUP,
      ),
      speechFollowUpQuestion: toNaturalSpeechText(
        String(
          currentReport.speechFollowUpQuestion ||
            currentReport.locationFollowUpQuestion ||
            DEFAULT_HINDI_FOLLOWUP,
        ),
        langCode,
      ),
      callerLocationExample: String(currentReport.callerLocationExample || ''),
      confirmationSpokenMessage: String(
        currentReport.confirmationSpokenMessage || DEFAULT_HINDI_CONFIRM,
      ),
      speechConfirmationMessage: toNaturalSpeechText(
        String(
          currentReport.speechConfirmationMessage ||
            currentReport.confirmationSpokenMessage ||
            DEFAULT_HINDI_CONFIRM,
        ),
        langCode,
      ),
    };
  }

  app.post('/api/apply-correction', async (req, res) => {
    try {
      const rawTranscript =
        typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
      const audioBase64 =
        typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const rawMimeType =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
      const currentReport =
        req.body?.currentReport && typeof req.body.currentReport === 'object'
          ? (req.body.currentReport as Record<string, unknown>)
          : null;

      if (!currentReport || (!rawTranscript && !audioBase64)) {
        res.status(400).json({ error: FRIENDLY_ERROR });
        return;
      }

      if (!isGeminiConfigured()) {
        const updated = applyDemoCorrection(currentReport, rawTranscript);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.json(updated);
        return;
      }

      const ai = getAiClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> =
        [];
      if (audioBase64) {
        const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '');
        parts.push({
          inlineData: {
            mimeType: normalizeAudioMimeType(rawMimeType),
            data: cleanBase64,
          },
        });
      }

      const langCode = String(currentReport.detectedLanguageCode || 'hi-IN');
      const currentSummaryJson = JSON.stringify({
        needType: currentReport.needType,
        peopleCount: currentReport.peopleCount,
        specialCases: currentReport.specialCases,
        location: currentReport.location,
        urgencyScore: currentReport.urgencyScore,
        originalTranscript: currentReport.originalTranscript,
        detectedLanguageCode: langCode,
        detectedLanguageName: currentReport.detectedLanguageName,
      });

      parts.push({
        text: [
          `Existing emergency report JSON: ${currentSummaryJson}`,
          audioBase64
            ? `The caller was asked "What is wrong? Please say it." Transcribe ONLY their new spoken correction in "transcript".`
            : `The caller was asked "What is wrong? Please say it" and replied: "${rawTranscript}". Put this reply in "transcript".`,
          `Update ONLY the specific detail(s) the caller corrected (such as peopleCount, location, specialCases, needType, or urgencyScore). Keep EVERY OTHER FIELD from the existing report completely unchanged!`,
          `Keep "location" and "specialCases" strictly in Hindi (Devanagari) and English ONLY as "<Hindi> / <English>".`,
          `Keep "detectedLanguageCode" as "${langCode}" and write "spokenSummary", "speechSummary", "confirmationSpokenMessage", and "speechConfirmationMessage" in that same language. Make "speechSummary" short, warm, and conversational in that language ONLY with no labels, slashes, brackets, emojis, or digits (write numbers naturally as words).`,
          `Update "translation_hi" and "translation_en" to reflect the full request with the caller's correction included.`,
        ].join('\n'),
      });

      const parsed = await generateEmergencyAnalysis(ai, parts);
      const correctionTranscript = String(parsed.transcript ?? rawTranscript ?? '').trim();

      const needType: NeedType = VALID_NEED_TYPES.includes(parsed.needType as NeedType)
        ? (parsed.needType as NeedType)
        : VALID_NEED_TYPES.includes(currentReport.needType as NeedType)
          ? (currentReport.needType as NeedType)
          : 'rescue';

      const urgencyNum = Math.round(Number(parsed.urgencyScore));
      const rawUrgencyScore = Number.isFinite(urgencyNum)
        ? Math.min(5, Math.max(1, urgencyNum))
        : Number(currentReport.urgencyScore) || 3;

      const origTranscript = String(currentReport.originalTranscript || '');
      const fullConversationText = [origTranscript, correctionTranscript].filter(Boolean).join(' | ');
      const { peopleCount, urgencyScore } = normalizePeopleCountAndUrgency(
        String(parsed.peopleCount || currentReport.peopleCount || ''),
        correctionTranscript || fullConversationText,
        needType,
        rawUrgencyScore,
      );

      const location = String(
        parsed.location || currentReport.location || 'स्थान नहीं बताया / Not mentioned',
      ).trim();
      const isLocationClear = !isLocationPlaceholder(location);

      const result: EmergencyAnalysis & { correctionTranscript: string } = {
        correctionTranscript,
        transcript: fullConversationText,
        translation_hi: String(parsed.translation_hi || currentReport.translation_hi || '').trim(),
        translation_en: String(parsed.translation_en || currentReport.translation_en || '').trim(),
        detectedLanguageCode: langCode,
        detectedLanguageName: String(
          currentReport.detectedLanguageName || parsed.detectedLanguageName || 'हिंदी · Hindi',
        ).trim(),
        needType,
        peopleCount,
        specialCases: String(
          parsed.specialCases ||
            currentReport.specialCases ||
            'कोई विशेष मामला नहीं / None mentioned',
        ).trim(),
        location,
        isLocationClear,
        urgencyScore,
        spokenSummary: String(
          parsed.spokenSummary || currentReport.spokenSummary || '',
        ).trim(),
        speechSummary: toNaturalSpeechText(
          String(
            parsed.speechSummary ||
              parsed.spokenSummary ||
              currentReport.speechSummary ||
              currentReport.spokenSummary ||
              '',
          ),
          langCode,
        ),
        englishSummary: String(
          parsed.englishSummary || currentReport.englishSummary || '',
        ).trim(),
        locationFollowUpQuestion: String(
          parsed.locationFollowUpQuestion ||
            currentReport.locationFollowUpQuestion ||
            DEFAULT_HINDI_FOLLOWUP,
        ).trim(),
        speechFollowUpQuestion: toNaturalSpeechText(
          String(
            parsed.speechFollowUpQuestion ||
              parsed.locationFollowUpQuestion ||
              currentReport.speechFollowUpQuestion ||
              currentReport.locationFollowUpQuestion ||
              DEFAULT_HINDI_FOLLOWUP,
          ),
          langCode,
        ),
        callerLocationExample: String(
          parsed.callerLocationExample || currentReport.callerLocationExample || '',
        ).trim(),
        confirmationSpokenMessage: String(
          parsed.confirmationSpokenMessage ||
            currentReport.confirmationSpokenMessage ||
            DEFAULT_HINDI_CONFIRM,
        ).trim(),
        speechConfirmationMessage: toNaturalSpeechText(
          String(
            parsed.speechConfirmationMessage ||
              parsed.confirmationSpokenMessage ||
              currentReport.speechConfirmationMessage ||
              currentReport.confirmationSpokenMessage ||
              DEFAULT_HINDI_CONFIRM,
          ),
          langCode,
        ),
      };

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.json(result);
    } catch (error) {
      console.error('Error applying voice correction:', error);
      const formatted = formatUpstreamApiError(error);
      res.status(formatted.status).json({ error: formatted.error });
    }
  });

  // Ensure /api/* routes always return JSON, never HTML SPA fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: FRIENDLY_ERROR });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      console.error('API middleware error:', err);
      res.status(500).json({ error: FRIENDLY_ERROR });
    },
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Koi Hai server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
