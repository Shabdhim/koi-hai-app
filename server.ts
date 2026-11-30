import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const VALID_NEED_TYPES = ['rescue', 'medical', 'food', 'water', 'shelter', 'police'] as const;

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
  englishSummary: string;
  locationFollowUpQuestion: string;
  callerLocationExample: string;
  confirmationSpokenMessage: string;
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

function getTtsAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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
  if (typeof error === 'object' && error !== null && 'status' in error) {
    return Number((error as { status?: number }).status) || 0;
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('"code":503') || msg.includes('UNAVAILABLE')) return 503;
  if (msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('"code":403') || msg.includes('PERMISSION_DENIED')) return 403;
  return 0;
}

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
        'Short, calm, natural 1-2 sentence confirmation summary written strictly in the SAME language the user spoke, suitable for speech synthesis read-back, ending with "Is this information correct?" in that language.',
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
    'englishSummary',
    'locationFollowUpQuestion',
    'callerLocationExample',
    'confirmationSpokenMessage',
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
2. Detect language: Set "detectedLanguageCode" to the exact BCP-47 locale (e.g., "hi-IN", "en-IN", "ta-IN", "te-IN", "bn-IN", "mr-IN", "gu-IN", "kn-IN", "ml-IN", "pa-IN", "ur-IN") and "detectedLanguageName" (e.g., "हिंदी · Hindi", "தமிழ் · Tamil", "English"). If a previous emergency context is provided and the new answer is a short place name or mixed language, preserve the user's primary spoken language unless they clearly switched languages.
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
   - englishSummary: Short 1-sentence English summary.
   - locationFollowUpQuestion: "Which village, neighborhood, or main road are you near?" in the user's spoken language. IMPORTANT: If the language is Hindi ("hi-IN"), this MUST be exactly: "आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?"
   - callerLocationExample: Short example location hint in the user's spoken language (e.g. for Tamil: "உதாரணம்: ஆர்.கே. புரம், பேருந்து நிலையம் அருகில், முக்கிய சாலை...", for Hindi: "जैसे: गांधी नगर, बस स्टैंड के पास, मुख्य सड़क...").
   - confirmationSpokenMessage: Short reassuring sentence in the user's spoken language confirming details are ready and reminding them to stay calm and call 112 if needed.`;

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
  'सेवा की सीमा पूरी हो गई है। कृपया थोड़ी देर बाद कोशिश करें या Settings > Secrets में बिलिंग वाली API कुंजी चुनें। / AI quota limit reached. Please try again shortly or select a billing-enabled API key in Settings > Secrets.';
const HIGH_DEMAND_ERROR =
  'सेवा पर अभी अधिक लोड है। कृपया कुछ सेकंड बाद दोबारा कोशिश करें। / The AI service is temporarily busy due to high demand. Please tap Retry in a few seconds.';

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
  const attempts: Array<{
    model: string;
    useLowThinking: boolean;
    timeoutMs: number;
    backoffMs: number;
  }> = [
    { model: 'gemini-4-hydrogen', useLowThinking: true, timeoutMs: 11000, backoffMs: 300 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 11000, backoffMs: 700 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 11000, backoffMs: 1500 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 12000, backoffMs: 0 },
  ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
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
        const parseErr = new Error(`Invalid JSON payload returned by ${attempt.model}`) as Error & {
          status?: number;
        };
        parseErr.status = 502;
        throw parseErr;
      }

      return parsed;
    } catch (error) {
      lastError = error;
      const status = getErrorStatus(error);
      const isRetryable =
        status === 502 ||
        status === 503 ||
        status === 504 ||
        status === 500 ||
        status === 429 ||
        status === 0;
      if (!isRetryable || i === attempts.length - 1) {
        throw error;
      }
      if (attempt.backoffMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, attempt.backoffMs));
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
  const attempts: Array<{
    model: string;
    useLowThinking: boolean;
    timeoutMs: number;
    backoffMs: number;
  }> = [
    { model: 'gemini-4-hydrogen', useLowThinking: true, timeoutMs: 11000, backoffMs: 300 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 11000, backoffMs: 700 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 11000, backoffMs: 1500 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 12000, backoffMs: 0 },
  ];

  const prompt = [
    `Translate the following emergency request text into BOTH Devanagari Hindi ("translation_hi") and clear English ("translation_en").`,
    `Also ensure "location" and "specialCases" are strictly in Hindi (Devanagari) and English ONLY as "<Hindi> / <English>", never in any other regional language.`,
    `Original spoken text: "${originalTranscript}"`,
    `Current location field: "${location}"`,
    `Current specialCases field: "${specialCases}"`,
  ].join('\n');

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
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
      const status = getErrorStatus(error);
      const isRetryable =
        status === 502 ||
        status === 503 ||
        status === 504 ||
        status === 500 ||
        status === 429 ||
        status === 0;
      if (!isRetryable || i === attempts.length - 1) {
        throw error;
      }
      if (attempt.backoffMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, attempt.backoffMs));
      }
    }
  }
  throw lastError;
}

const ttsCache = new Map<string, { audioBase64: string; mimeType: string }>();
const MAX_TTS_CACHE_ENTRIES = 40;

async function generateTtsAudio(
  ai: GoogleGenAI,
  text: string,
  languageCode: string,
): Promise<{ audioBase64: string; mimeType: string }> {
  const normalizedLang = (languageCode || 'hi-IN').trim() || 'hi-IN';
  const cacheKey = `${normalizedLang.toLowerCase()}::${text}`;
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const attempts: Array<{ model: string; withMetadata: boolean; timeoutMs: number }> = [
    { model: 'gemini-3.8-flash-lite-tts', withMetadata: true, timeoutMs: 18000 },
    { model: 'gemini-3.8-flash-lite-tts', withMetadata: false, timeoutMs: 18000 },
    { model: 'gemini-3.8-flash-tts', withMetadata: false, timeoutMs: 18000 },
  ];
  let lastError: unknown;

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    try {
      const part = attempt.withMetadata
        ? {
            text,
            speechMetadata: {
              style: 'Calm, warm, clearly articulated emergency helpline operator',
            },
          }
        : { text };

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
      const audioBase64 = audioPart?.inlineData?.data;
      const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';

      if (!audioBase64) {
        const emptyErr = new Error(`${attempt.model} returned no audio data`) as Error & {
          status?: number;
        };
        emptyErr.status = 502;
        throw emptyErr;
      }

      const result = { audioBase64, mimeType };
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
      console.error(
        `TTS attempt ${i + 1} (${attempt.model}, meta=${attempt.withMetadata}) failed:`,
        error instanceof Error ? error.message : String(error),
      );
      if (i === attempts.length - 1) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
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
      englishSummary: isLocationClear
        ? `Urgent medical ambulance requested for a road accident involving ${peopleCount} injured people at ${(resolvedLocation.split('/')[1] || resolvedLocation).trim()}. Is this correct?`
        : `Urgent medical ambulance requested for a road accident involving ${peopleCount} injured people. Location needs confirmation.`,
      locationFollowUpQuestion:
        'நீங்கள் எந்த கிராமம், பகுதி அல்லது முக்கிய சாலைக்கு அருகில் இருக்கிறீர்கள்?',
      callerLocationExample:
        'உதாரணம்: ஆர்.கே. புரம், பேருந்து நிலையம் அருகில், முக்கிய சாலை...',
      confirmationSpokenMessage:
        'உங்கள் தகவல் உறுதி செய்யப்பட்டது. தயவுசெய்து அமைதியாக இருங்கள், தேவைப்பட்டால் 112 ஐ அழைக்கவும்.',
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
    englishSummary: isLocationClear
      ? `Urgent flood rescue needed for ${peopleCount} people including 1 small child at ${locEn}. Is this correct?`
      : `Urgent flood rescue needed for ${peopleCount} people including 1 small child. Location needs confirmation.`,
    locationFollowUpQuestion: DEFAULT_HINDI_FOLLOWUP,
    callerLocationExample: 'जैसे: लक्ष्मी नगर, बस स्टैंड के पास, मुख्य सड़क...',
    confirmationSpokenMessage: DEFAULT_HINDI_CONFIRM,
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, demoMode: !isGeminiConfigured() });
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

      if (!isGeminiConfigured()) {
        const demoResult = buildDemoEmergencyAnalysis({
          rawTranscript,
          audioBase64,
          previousContext,
          preferredLanguageCode,
          gpsLocation,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.json(demoResult);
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
        englishSummary: String(
          parsed.englishSummary || 'Emergency request received. Please verify the details.',
        ).trim(),
        locationFollowUpQuestion,
        callerLocationExample: String(parsed.callerLocationExample || '').trim(),
        confirmationSpokenMessage: String(
          parsed.confirmationSpokenMessage || DEFAULT_HINDI_CONFIRM,
        ).trim(),
      };

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.json(result);
    } catch (error) {
      console.error('Error analyzing emergency input:', error);
      const formatted = formatUpstreamApiError(error);
      res.status(formatted.status).json({
        error: formatted.error,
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
      console.error('Error generating Gemini TTS audio:', error);
      const status = getErrorStatus(error);
      res.status(status === 503 || status === 504 ? 503 : 502).json({
        error: 'Voice generation unavailable',
      });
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
      'aamaam',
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
          'Must be strictly one of: "yes" (caller confirms details are correct: e.g. haan, ha, sahi hai, yes, theek hai, ஆம், சரி), "no" (caller says something is wrong/needs change: e.g. nahin, no, galat, இல்லை), or "unclear" (inaudible, ambiguous, or unrelated).',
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
          ? `The caller (language: ${languageCode}) was asked "Is this emergency summary correct?". Transcribe what they said verbatim in their language and classify decision as "yes", "no", or "unclear". Treat haan, ha, sahi hai, yes, theek hai, ஆம், சரி as "yes". Treat nahin, no, galat, இல்லை, wrong as "no".`
          : `The caller (language: ${languageCode}) answered "${rawTranscript}" when asked "Is this emergency summary correct?". Classify decision as "yes", "no", or "unclear".`,
      });

      const attempts = [
        { model: 'gemini-4-hydrogen', useLowThinking: true, timeoutMs: 9000, backoffMs: 250 },
        { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 9000, backoffMs: 600 },
        { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 10000, backoffMs: 0 },
      ];

      let parsed: { transcript?: string; decision?: string } | null = null;
      let lastError: unknown;
      for (let i = 0; i < attempts.length; i += 1) {
        const attempt = attempts[i];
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
        } catch (err) {
          lastError = err;
          if (i < attempts.length - 1 && attempt.backoffMs > 0) {
            await new Promise((r) => setTimeout(r, attempt.backoffMs));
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
      englishSummary,
      locationFollowUpQuestion: String(
        currentReport.locationFollowUpQuestion || DEFAULT_HINDI_FOLLOWUP,
      ),
      callerLocationExample: String(currentReport.callerLocationExample || ''),
      confirmationSpokenMessage: String(
        currentReport.confirmationSpokenMessage || DEFAULT_HINDI_CONFIRM,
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
          `Keep "detectedLanguageCode" as "${langCode}" and write "spokenSummary" and "confirmationSpokenMessage" in that same language.`,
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
        englishSummary: String(
          parsed.englishSummary || currentReport.englishSummary || '',
        ).trim(),
        locationFollowUpQuestion: String(
          parsed.locationFollowUpQuestion ||
            currentReport.locationFollowUpQuestion ||
            DEFAULT_HINDI_FOLLOWUP,
        ).trim(),
        callerLocationExample: String(
          parsed.callerLocationExample || currentReport.callerLocationExample || '',
        ).trim(),
        confirmationSpokenMessage: String(
          parsed.confirmationSpokenMessage ||
            currentReport.confirmationSpokenMessage ||
            DEFAULT_HINDI_CONFIRM,
        ).trim(),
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
