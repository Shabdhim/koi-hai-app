export type NeedType = 'rescue' | 'medical' | 'food' | 'water' | 'shelter' | 'police';
export type OfflineModeSource = 'keyword' | 'button';

export interface EmergencyReport {
  needType: NeedType;
  peopleCount: string;
  specialCases: string;
  location: string;
  isLocationClear: boolean;
  locationNeedsConfirmation?: boolean;
  urgencyScore: number;
  spokenSummary: string;
  speechSummary?: string;
  englishSummary: string;
  originalTranscript: string;
  translation_hi?: string;
  translation_en?: string;
  detectedLanguageCode: string;
  detectedLanguageName: string;
  locationFollowUpQuestion: string;
  speechFollowUpQuestion?: string;
  callerLocationExample?: string;
  confirmationSpokenMessage: string;
  speechConfirmationMessage?: string;
  offlineMode?: OfflineModeSource;
}

export type RequestStatus = 'new' | 'dispatched' | 'resolved';

export interface DelhiCoords {
  lat: number;
  lng: number;
  approximate?: boolean;
}

export interface DashboardRequest {
  id: string;
  referenceId: string;
  needType: NeedType;
  peopleCount: string;
  specialCases: string;
  location: string;
  locationNeedsConfirmation?: boolean;
  urgencyScore: number;
  originalTranscript: string;
  translation_hi?: string;
  translation_en?: string;
  detectedLanguageCode?: string;
  detectedLanguageName?: string;
  createdAt: string;
  status: RequestStatus;
  coords: DelhiCoords | null;
  isDemo?: boolean;
  offlineMode?: OfflineModeSource;
  isSos?: boolean;
  sosTypeLabel?: string;
  sosLabel?: string;
  gpsUpdatedAt?: string;
}

export const LOCATION_FOLLOWUP_HINDI = 'आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?';
export const LOCATION_FOLLOWUP_ENGLISH = 'Which village, neighborhood, or main road are you near?';
export const CONFIRMATION_MESSAGE_HINDI =
  'आपकी जानकारी पक्की हो गई है। कृपया शांत रहें और ज़रूरत हो तो 112 पर कॉल करें।';
export const LOCATION_PLEASE_CONFIRM_LABEL = 'Location: please confirm';
export const MANY_PEOPLE_LABEL = 'कई / Many (exact number unknown)';
export const MAX_LOCATION_FOLLOWUPS = 2;

export interface NeedCategoryMeta {
  id: NeedType;
  hindi: string;
  english: string;
  helplineNumber: string;
  helplineHindi: string;
  helplineEnglish: string;
  accentBg: string;
  accentText: string;
  accentBorder: string;
}

export const NEED_CATEGORIES: Record<NeedType, NeedCategoryMeta> = {
  rescue: {
    id: 'rescue',
    hindi: 'बचाव कार्य',
    english: 'Rescue',
    helplineNumber: '112',
    helplineHindi: 'आपातकालीन बचाव (112)',
    helplineEnglish: 'Emergency Rescue (112)',
    accentBg: 'bg-[#B91C1C]',
    accentText: 'text-white',
    accentBorder: 'border-[#B91C1C]',
  },
  medical: {
    id: 'medical',
    hindi: 'चिकित्सा / एम्बुलेंस',
    english: 'Medical',
    helplineNumber: '108',
    helplineHindi: 'एम्बुलेंस बुलाएं (108)',
    helplineEnglish: 'Call Ambulance (108)',
    accentBg: 'bg-[#991B1B]',
    accentText: 'text-white',
    accentBorder: 'border-[#991B1B]',
  },
  food: {
    id: 'food',
    hindi: 'खाना / राशन',
    english: 'Food',
    helplineNumber: '1070',
    helplineHindi: 'राहत हेल्पलाइन (1070)',
    helplineEnglish: 'Relief Helpline (1070)',
    accentBg: 'bg-[#B45309]',
    accentText: 'text-white',
    accentBorder: 'border-[#B45309]',
  },
  water: {
    id: 'water',
    hindi: 'पीने का पानी',
    english: 'Water',
    helplineNumber: '1070',
    helplineHindi: 'राहत हेल्पलाइन (1070)',
    helplineEnglish: 'Relief Helpline (1070)',
    accentBg: 'bg-[#0369A1]',
    accentText: 'text-white',
    accentBorder: 'border-[#0369A1]',
  },
  shelter: {
    id: 'shelter',
    hindi: 'आश्रय / शरण',
    english: 'Shelter',
    helplineNumber: '1077',
    helplineHindi: 'जिला आपदा नियंत्रण (1077)',
    helplineEnglish: 'District Relief (1077)',
    accentBg: 'bg-[#1E3A8A]',
    accentText: 'text-white',
    accentBorder: 'border-[#1E3A8A]',
  },
  police: {
    id: 'police',
    hindi: 'पुलिस सहायता',
    english: 'Police',
    helplineNumber: '100',
    helplineHindi: 'पुलिस बुलाएं (100)',
    helplineEnglish: 'Call Police (100)',
    accentBg: 'bg-[#111827]',
    accentText: 'text-white',
    accentBorder: 'border-[#111827]',
  },
};

export const NEED_CATEGORY_LIST: NeedCategoryMeta[] = [
  NEED_CATEGORIES.rescue,
  NEED_CATEGORIES.medical,
  NEED_CATEGORIES.food,
  NEED_CATEGORIES.water,
  NEED_CATEGORIES.shelter,
  NEED_CATEGORIES.police,
];

export interface UrgencyMeta {
  score: number;
  hindi: string;
  english: string;
  barColor: string;
  textColor: string;
}

export const URGENCY_LEVELS: Record<number, UrgencyMeta> = {
  1: {
    score: 1,
    hindi: 'सामान्य',
    english: 'Low',
    barColor: 'bg-[#15803D]',
    textColor: 'text-[#14532D]',
  },
  2: {
    score: 2,
    hindi: 'मध्यम',
    english: 'Moderate',
    barColor: 'bg-[#4D7C0F]',
    textColor: 'text-[#365314]',
  },
  3: {
    score: 3,
    hindi: 'ज़रूरी',
    english: 'Urgent',
    barColor: 'bg-[#B45309]',
    textColor: 'text-[#78350F]',
  },
  4: {
    score: 4,
    hindi: 'अति ज़रूरी',
    english: 'High',
    barColor: 'bg-[#C2410C]',
    textColor: 'text-[#7C2D12]',
  },
  5: {
    score: 5,
    hindi: 'अत्यंत गंभीर',
    english: 'Critical',
    barColor: 'bg-[#B91C1C]',
    textColor: 'text-[#991B1B]',
  },
};

export const QUICK_SPECIAL_CASES: Array<{ hindi: string; english: string; value: string }> = [
  { hindi: 'छोटे बच्चे', english: 'Children', value: 'छोटे बच्चे / Children' },
  { hindi: 'बुजुर्ग', english: 'Elderly', value: 'बुजुर्ग / Elderly' },
  { hindi: 'घायल व्यक्ति', english: 'Injured', value: 'घायल व्यक्ति / Injured' },
  { hindi: 'गर्भवती महिला', english: 'Pregnant', value: 'गर्भवती महिला / Pregnant' },
  { hindi: 'दिव्यांग व्यक्ति', english: 'Disabled', value: 'दिव्यांग व्यक्ति / Disabled' },
];

export function buildEnglishSummaryFromReport(
  report: Pick<EmergencyReport, 'needType' | 'peopleCount' | 'specialCases' | 'location' | 'urgencyScore'>,
): string {
  const category = NEED_CATEGORIES[report.needType];
  const urgency = URGENCY_LEVELS[report.urgencyScore] ?? URGENCY_LEVELS[3];
  const isMissingLocation =
    !report.location ||
    report.location === LOCATION_PLEASE_CONFIRM_LABEL ||
    report.location.includes('स्थान नहीं बताया') ||
    report.location.toLowerCase().includes('not mentioned');

  const locationClause = isMissingLocation
    ? 'Location needs confirmation.'
    : `at ${report.location}.`;

  const peoplePhrase =
    report.peopleCount === MANY_PEOPLE_LABEL
      ? 'many people'
      : `${report.peopleCount} people`;

  return `${category.english} needed for ${peoplePhrase} ${locationClause} Urgency ${urgency.score}/5 (${urgency.english}). Is this correct?`;
}

export function buildHindiSummaryFromReport(
  report: Pick<
    EmergencyReport,
    'needType' | 'peopleCount' | 'specialCases' | 'location' | 'urgencyScore'
  >,
): string {
  const category = NEED_CATEGORIES[report.needType];
  const urgency = URGENCY_LEVELS[report.urgencyScore] ?? URGENCY_LEVELS[3];

  const peoplePart =
    report.peopleCount === MANY_PEOPLE_LABEL
      ? 'कई लोगों के लिए '
      : report.peopleCount &&
          !report.peopleCount.includes('अज्ञात') &&
          !report.peopleCount.toLowerCase().includes('unknown')
        ? `${report.peopleCount} लोगों के लिए `
        : '';

  const isMissingLocation =
    !report.location ||
    report.location === LOCATION_PLEASE_CONFIRM_LABEL ||
    report.location.includes('स्थान नहीं बताया') ||
    report.location.toLowerCase().includes('not mentioned');

  const locationPart = isMissingLocation
    ? ''
    : `स्थान ${report.location.split('/')[0].trim()} पर `;

  const confirmLocationNote = isMissingLocation ? 'स्थान की पुष्टि करनी है। ' : '';

  const specialPart =
    report.specialCases &&
    !report.specialCases.includes('कोई विशेष') &&
    !report.specialCases.toLowerCase().includes('none')
      ? `विशेष स्थिति: ${report.specialCases.split('/')[0].trim()}। `
      : '';

  return `${locationPart}${peoplePart}${category.hindi} की मदद चाहिए। ${specialPart}${confirmLocationNote}गंभीरता स्तर 5 में से ${urgency.score} (${urgency.hindi}) है। क्या यह जानकारी सही है?`;
}

export function buildSpokenSummaryFromReport(
  report: Pick<
    EmergencyReport,
    'needType' | 'peopleCount' | 'specialCases' | 'location' | 'urgencyScore' | 'detectedLanguageCode'
  >,
): string {
  if (report.detectedLanguageCode.toLowerCase().startsWith('en')) {
    return buildEnglishSummaryFromReport(report);
  }

  return buildHindiSummaryFromReport(report);
}
