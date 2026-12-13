import { resolveDelhiCoords } from '../data/delhiDemoData';
import {
  CONFIRMATION_MESSAGE_HINDI,
  EmergencyReport,
  LOCATION_FOLLOWUP_HINDI,
  LOCATION_PLEASE_CONFIRM_LABEL,
  MANY_PEOPLE_LABEL,
  NeedType,
  buildEnglishSummaryFromReport,
  buildSpokenSummaryFromReport,
} from '../types/emergency';
import { buildNaturalSpeechSummary } from './speechFormatter';

export type OfflineEmergencyKind =
  | 'fire'
  | 'flood'
  | 'accident'
  | 'medical'
  | 'crime'
  | 'collapse'
  | 'other';

export type OfflineUrgencyBand = 'Critical' | 'High' | 'Medium';

export interface OfflineEmergencyOption {
  kind: OfflineEmergencyKind;
  icon: string;
  hindi: string;
  english: string;
  needType: NeedType;
  defaultUrgency: number;
  urgencyBand: OfflineUrgencyBand;
  specialCaseTag: string;
  buttonBg: string;
}

export const OFFLINE_VOICE_PROMPT_HINDI = 'माफ़ कीजिए, आवाज़ समझ नहीं आई। नीचे बटन दबाइए।';
export const OFFLINE_VOICE_PROMPT_ENGLISH =
  'Sorry, could not understand your voice. Please tap a button below.';

export const OFFLINE_EMERGENCY_OPTIONS: OfflineEmergencyOption[] = [
  {
    kind: 'fire',
    icon: '🔥',
    hindi: 'आग',
    english: 'Fire',
    needType: 'rescue',
    defaultUrgency: 5,
    urgencyBand: 'Critical',
    specialCaseTag: 'आग लगी है / Fire emergency',
    buttonBg: 'bg-[#B91C1C] hover:bg-[#991B1B] text-white',
  },
  {
    kind: 'flood',
    icon: '🌊',
    hindi: 'बाढ़',
    english: 'Flood',
    needType: 'rescue',
    defaultUrgency: 4,
    urgencyBand: 'High',
    specialCaseTag: 'बाढ़ / पानी में फँसे / Flood rescue',
    buttonBg: 'bg-[#0369A1] hover:bg-[#075985] text-white',
  },
  {
    kind: 'accident',
    icon: '🚗',
    hindi: 'दुर्घटना',
    english: 'Accident',
    needType: 'medical',
    defaultUrgency: 4,
    urgencyBand: 'High',
    specialCaseTag: 'सड़क दुर्घटना / Road accident',
    buttonBg: 'bg-[#C2410C] hover:bg-[#9A3412] text-white',
  },
  {
    kind: 'medical',
    icon: '🏥',
    hindi: 'मेडिकल',
    english: 'Medical',
    needType: 'medical',
    defaultUrgency: 4,
    urgencyBand: 'High',
    specialCaseTag: 'चिकित्सा आपातकाल / Medical emergency',
    buttonBg: 'bg-[#991B1B] hover:bg-[#7F1D1D] text-white',
  },
  {
    kind: 'crime',
    icon: '🚨',
    hindi: 'अपराध',
    english: 'Crime',
    needType: 'police',
    defaultUrgency: 4,
    urgencyBand: 'High',
    specialCaseTag: 'अपराध या हिंसा / Crime or violence',
    buttonBg: 'bg-[#111827] hover:bg-[#1F2937] text-white',
  },
  {
    kind: 'collapse',
    icon: '🏚️',
    hindi: 'इमारत गिरी',
    english: 'Collapse',
    needType: 'rescue',
    defaultUrgency: 5,
    urgencyBand: 'Critical',
    specialCaseTag: 'इमारत या मकान गिरा / Building collapse',
    buttonBg: 'bg-[#7C2D12] hover:bg-[#64230D] text-white',
  },
  {
    kind: 'other',
    icon: '❓',
    hindi: 'अन्य',
    english: 'Other',
    needType: 'rescue',
    defaultUrgency: 3,
    urgencyBand: 'Medium',
    specialCaseTag: 'आपातकालीन मदद / General emergency',
    buttonBg: 'bg-[#334155] hover:bg-[#1E293B] text-white',
  },
];

const OPTION_BY_KIND: Record<OfflineEmergencyKind, OfflineEmergencyOption> =
  OFFLINE_EMERGENCY_OPTIONS.reduce(
    (acc, item) => {
      acc[item.kind] = item;
      return acc;
    },
    {} as Record<OfflineEmergencyKind, OfflineEmergencyOption>,
  );

// Local multilingual keyword rules (Hindi, English, Hinglish, Tamil) — zero AI calls
const KEYWORD_RULES: Record<OfflineEmergencyKind, string[]> = {
  fire: [
    'aag',
    'ag lagi',
    'aag lag',
    'fire',
    'burning',
    'burn',
    'smoke',
    'dhua',
    'dhuan',
    'cylinder',
    'blast',
    'dhamaka',
    'flames',
    'short circuit',
    'आग',
    'जल रहा',
    'जल रही',
    'जल गया',
    'जल गए',
    'धुआं',
    'धुआँ',
    'सिलेंडर',
    'धमाका',
    'தீ',
    'நெருப்பு',
    'புகை',
    'எரிகிறது',
    'thee',
    'neruppu',
  ],
  collapse: [
    'building collapse',
    'collapse',
    'collapsed',
    'imaarat',
    'imarat',
    'makaan gir',
    'makan gir',
    'ghar gir',
    'deewar gir',
    'diwar gir',
    'chhat gir',
    'malba',
    'malbe',
    'dabe hue',
    'dab gaye',
    'rubble',
    'debris',
    'इमारत गिर',
    'इमारत गिरी',
    'मकान गिर',
    'घर गिर',
    'दीवार गिर',
    'छत गिर',
    'मलबा',
    'मलबे',
    'दबे हुए',
    'கட்டிடம் இடிந்தது',
    'இடிந்து',
    'சுவர் இடிந்தது',
    'kattidam',
  ],
  flood: [
    'baadh',
    'badh',
    'flood',
    'flooding',
    'floodwater',
    'paani bhar gaya',
    'pani bhar gaya',
    'paani aa gaya',
    'pani aa gaya',
    'paani badh',
    'pani badh',
    'waterlogging',
    'water rising',
    'doob',
    'dub rahe',
    'drowning',
    'chhat par',
    'baaris',
    'baarish',
    'बाढ़',
    'पानी भर गया',
    'पानी आ गया',
    'पानी बढ़ रहा',
    'डूब',
    'छत पर',
    'வெள்ளம்',
    'தண்ணீர் புகுந்து',
    'தண்ணீர்',
    'vellam',
    'thanneer',
  ],
  accident: [
    'accident',
    'takkar',
    'durghatna',
    'hadsa',
    'haadsa',
    'crash',
    'collision',
    'gadi palat',
    'gaadi palat',
    'road accident',
    'car hit',
    'bike hit',
    'truck hit',
    'bus accident',
    'train accident',
    'दुर्घटना',
    'टक्कर',
    'हादसा',
    'एक्सीडेंट',
    'गाड़ी पलट',
    'விபத்து',
    'மோதல்',
    'வாகன விபத்து',
    'vipathu',
  ],
  medical: [
    'medical',
    'hospital',
    'ambulance',
    'doctor',
    'khoon',
    'khun',
    'bleeding',
    'blood',
    'behosh',
    'unconscious',
    'fainted',
    'saans nahi',
    'sans nahi',
    'not breathing',
    'breathing',
    'heart attack',
    'chest pain',
    'seene mein dard',
    'sine me dard',
    'chhati mein dard',
    'stroke',
    'seizure',
    'pregnant',
    'delivery',
    'labour pain',
    'injury',
    'injured',
    'ghayal',
    'chot',
    'poison',
    'zeher',
    'snake bite',
    'सांप',
    'जहर',
    'खून',
    'रक्तस्राव',
    'बेहोश',
    'सांस नहीं',
    'साँस नहीं',
    'दिल का दौरा',
    'हार्ट अटैक',
    'छाती में दर्द',
    'सीने में दर्द',
    'घायल',
    'चोट',
    'एंबुलेंस',
    'एम्बुलेंस',
    'अस्पताल',
    'डॉक्टर',
    'दवाई',
    'மருத்துவம்',
    'ஆம்புலன்ஸ்',
    'ரத்தம்',
    'மயக்கம்',
    'மூச்சு',
    'மாரடைப்பு',
    'காயம்',
    'காயமடைந்து',
    'மருத்துவமனை',
    'raththam',
    'mayakkam',
  ],
  crime: [
    'crime',
    'police',
    'chori',
    'chor',
    'theft',
    'robbery',
    'loot',
    'lut',
    'maar',
    'marpeet',
    'maarpeet',
    'beating',
    'attack',
    'hamla',
    'violence',
    'hinsa',
    'fight',
    'jhagda',
    'chaku',
    'knife',
    'goli',
    'gun',
    'firing',
    'shoot',
    'kidnap',
    'apharan',
    'harassment',
    'chedchad',
    'threat',
    'dhamki',
    'assault',
    'murder',
    'चोरी',
    'चोर',
    'लूट',
    'मारपीट',
    'मार रहा',
    'मार रहे',
    'हमला',
    'हिंसा',
    'चाकू',
    'गोली',
    'पुलिस',
    'झगड़ा',
    'अपहरण',
    'धमकी',
    'குற்றம்',
    'திருட்டு',
    'தாக்குதல்',
    'காவல்துறை',
    'போலீஸ்',
    'கத்தி',
    'அடிதடி',
    'கொலை',
    'thiruddu',
    'kolai',
  ],
  other: [
    'help',
    'bachao',
    'bachaao',
    'madad',
    'emergency',
    'sos',
    'urgent',
    'turant',
    'बचाओ',
    'मदद',
    'सहायता',
    'आपातकाल',
    'तुरंत',
    'உதவி',
    'காப்பாத்துங்க',
    'அவசரம்',
    'udhavi',
    'kaapaathunga',
  ],
};

const CRITICAL_MODIFIERS = [
  'aag',
  'fire',
  'जल रहा',
  'जल रही',
  'blast',
  'cylinder',
  'collapse',
  'collapsed',
  'इमारत गिर',
  'मलबा',
  'behosh',
  'unconscious',
  'बेहोश',
  'saans nahi',
  'sans nahi',
  'not breathing',
  'सांस नहीं',
  'साँस नहीं',
  'heart attack',
  'हार्ट अटैक',
  'दिल का दौरा',
  'chest pain',
  'छाती में दर्द',
  'khoon',
  'bleeding',
  'खून',
  'रक्तस्राव',
  'ரத்தம்',
  'drowning',
  'doob',
  'डूब',
  'trapped',
  'fanse',
  'phanse',
  'फँसे',
  'फंसे',
  'சிக்கியுள்ளோம்',
  'chaku',
  'knife',
  'goli',
  'gun',
  'चाकू',
  'गोली',
  'bachao',
  'बचाओ',
  'காப்பாத்துங்க',
  'baby',
  'child',
  'children',
  'baccha',
  'bacche',
  'बच्चा',
  'बच्चे',
  'pregnant',
  'गर्भवती',
  'மாரடைப்பு',
  'மயக்கம்',
];

const HIGH_MODIFIERS = [
  'urgent',
  'turant',
  'immediately',
  'fast',
  'jaldi',
  'तुरंत',
  'जल्दी',
  'உடனே',
  'injured',
  'ghayal',
  'घायल',
  'காயம்',
  'elderly',
  'buzurg',
  'बुजुर्ग',
  'பாட்டி',
  'baadh',
  'flood',
  'बाढ़',
  'வெள்ளம்',
  'accident',
  'takkar',
  'दुर्घटना',
  'விபத்து',
  'maar',
  'attack',
  'हमला',
  'chori',
  'चोरी',
];

const KNOWN_AREA_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /laxmi\s*nagar|लक्ष्मी\s*नगर/i, label: 'लक्ष्मी नगर, दिल्ली / Laxmi Nagar, Delhi' },
  { pattern: /saket|साकेत/i, label: 'साकेत, दिल्ली / Saket, Delhi' },
  { pattern: /r\.?\s*k\.?\s*puram|आर\.?\s*के\.?\s*पुरम|ஆர்\.?\s*கே\.?\s*புரம்/i, label: 'आर.के. पुरम, दिल्ली / R.K. Puram, Delhi' },
  { pattern: /dwarka|द्वारका/i, label: 'द्वारका, दिल्ली / Dwarka, Delhi' },
  { pattern: /rohini|रोहिणी/i, label: 'रोहिणी, दिल्ली / Rohini, Delhi' },
  { pattern: /karol\s*bagh|करोल\s*बाग/i, label: 'करोल बाग, दिल्ली / Karol Bagh, Delhi' },
  { pattern: /lajpat\s*nagar|लाजपत\s*नगर/i, label: 'लाजपत नगर, दिल्ली / Lajpat Nagar, Delhi' },
  { pattern: /mayur\s*vihar|मयूर\s*विहार/i, label: 'मयूर विहार, दिल्ली / Mayur Vihar, Delhi' },
  { pattern: /connaught\s*place|कनॉट\s*प्लेस|rajiv\s*chowk|राजीव\s*चौक/i, label: 'कनॉट प्लेस, दिल्ली / Connaught Place, Delhi' },
  { pattern: /janakpuri|जनकपुरी/i, label: 'जनकपुरी, दिल्ली / Janakpuri, Delhi' },
  { pattern: /okhla|ओखला/i, label: 'ओखला, दिल्ली / Okhla, Delhi' },
  { pattern: /vasant\s*kunj|वसंत\s*कुंज/i, label: 'वसंत कुंज, दिल्ली / Vasant Kunj, Delhi' },
  { pattern: /shahdara|शाहदरा/i, label: 'शाहदरा, दिल्ली / Shahdara, Delhi' },
  { pattern: /seelampur|सीलमपुर/i, label: 'सीलमपुर, दिल्ली / Seelampur, Delhi' },
  { pattern: /jahangirpuri|जहांगीरपुरी/i, label: 'जहांगीरपुरी, दिल्ली / Jahangirpuri, Delhi' },
  { pattern: /chandni\s*chowk|चांदनी\s*चौक/i, label: 'चांदनी चौक, दिल्ली / Chandni Chowk, Delhi' },
  { pattern: /noida|नोएडा/i, label: 'नोएडा / Noida' },
  { pattern: /electronic\s*city|इलेक्ट्रॉनिक\s*सिटी|ಎಲೆಕ್ಟ್ರಾನಿಕ್\s*ಸಿಟಿ/i, label: 'इलेक्ट्रॉनिक सिटी, बेंगलुरु / Electronic City, Bengaluru' },
  { pattern: /koramangala|कोरमंगला|कोरामंगला|ಕೋರಮಂಗಲ/i, label: 'कोरमंगला, बेंगलुरु / Koramangala, Bengaluru' },
  { pattern: /hsr\s*layout|\bhsr\b|एचएसआर/i, label: 'एचएसआर लेआउट, बेंगलुरु / HSR Layout, Bengaluru' },
  { pattern: /btm\s*layout|\bbtm\b|बीटीएम/i, label: 'बीटीएम लेआउट, बेंगलुरु / BTM Layout, Bengaluru' },
  { pattern: /whitefield|white\s*field|व्हाइटफील्ड|ವೈಟ್‌ಫೀಲ್ಡ್/i, label: 'व्हाइटफील्ड, बेंगलुरु / Whitefield, Bengaluru' },
  { pattern: /marathahalli|marathalli|मराठाहल्ली/i, label: 'मराठाहल्ली, बेंगलुरु / Marathahalli, Bengaluru' },
  { pattern: /indiranagar|indira\s*nagar|इंदिरानगर|ಇಂದಿರಾನಗರ/i, label: 'इंदिरानगर, बेंगलुरु / Indiranagar, Bengaluru' },
  { pattern: /m\.?\s*g\.?\s*road|एमजी\s*रोड|ಎಂಜಿ\s*ರೋಡ್/i, label: 'एमजी रोड, बेंगलुरु / MG Road, Bengaluru' },
  { pattern: /majestic|मैजेस्टिक|ಮೆಜೆಸ್ಟಿಕ್/i, label: 'मैजेस्टिक, बेंगलुरु / Majestic, Bengaluru' },
  { pattern: /jayanagar|जयनगर|ಜಯನಗರ/i, label: 'जयनगर, बेंगलुरु / Jayanagar, Bengaluru' },
  { pattern: /j\.?\s*p\.?\s*nagar|जेपी\s*नगर|ಜೆಪಿ\s*ನಗರ/i, label: 'जेपी नगर, बेंगलुरु / JP Nagar, Bengaluru' },
  { pattern: /bannerghatta|बन्नेरघट्टा/i, label: 'बन्नेरघट्टा रोड, बेंगलुरु / Bannerghatta Road, Bengaluru' },
  { pattern: /silk\s*board|सिल्क\s*बोर्ड/i, label: 'सिल्क बोर्ड, बेंगलुरु / Silk Board, Bengaluru' },
  { pattern: /hebbal|हेब्बल|ಹೆಬ್ಬಾಳ/i, label: 'हेब्बल, बेंगलुरु / Hebbal, Bengaluru' },
  { pattern: /yelahanka|येलहंका|ಯಲಹಂಕ/i, label: 'येलहंका, बेंगलुरु / Yelahanka, Bengaluru' },
  { pattern: /malleshwaram|malleswaram|मल्लेश्वरम/i, label: 'मल्लेश्वरम, बेंगलुरु / Malleshwaram, Bengaluru' },
  { pattern: /rajajinagar|राजाजीनगर/i, label: 'राजाजीनगर, बेंगलुरु / Rajajinagar, Bengaluru' },
  { pattern: /yeshwanthpur|yeshwantpur|यशवंतपुर/i, label: 'यशवंतपुर, बेंगलुरु / Yeshwanthpur, Bengaluru' },
  { pattern: /k\.?\s*r\.?\s*puram|केआर\s*पुरम/i, label: 'केआर पुरम, बेंगलुरु / KR Puram, Bengaluru' },
  { pattern: /bellandur|बेलंदूर|बेल्लंदूर/i, label: 'बेलंदूर, बेंगलुरु / Bellandur, Bengaluru' },
  { pattern: /sarjapur|सरजापुर/i, label: 'सरजापुर रोड, बेंगलुरु / Sarjapur Road, Bengaluru' },
  { pattern: /banashankari|बनशंकरी/i, label: 'बनशंकरी, बेंगलुरु / Banashankari, Bengaluru' },
  { pattern: /basavanagudi|बसवनगुडी/i, label: 'बसवनगुडी, बेंगलुरु / Basavanagudi, Bengaluru' },
  { pattern: /shivajinagar|शिवाजीनगर/i, label: 'शिवाजीनगर, बेंगलुरु / Shivajinagar, Bengaluru' },
  { pattern: /hosur\s*road|होसुर\s*रोड/i, label: 'होसुर रोड, बेंगलुरु / Hosur Road, Bengaluru' },
];

function keywordMatches(normalizedText: string, keyword: string): boolean {
  const kw = keyword.toLowerCase();
  if (/^[a-z]{2,5}$/.test(kw)) {
    return new RegExp(`\\b${kw}\\b`, 'i').test(normalizedText);
  }
  return normalizedText.includes(kw);
}

export interface OfflineKeywordMatchResult {
  kind: OfflineEmergencyKind;
  option: OfflineEmergencyOption;
  urgencyScore: number;
  urgencyBand: OfflineUrgencyBand;
  matchedKeywords: string[];
}

export function matchOfflineEmergencyKeywords(text: string): OfflineKeywordMatchResult {
  const normalized = (text || '').toLowerCase().trim();
  const priorityOrder: OfflineEmergencyKind[] = [
    'fire',
    'collapse',
    'flood',
    'accident',
    'medical',
    'crime',
    'other',
  ];

  let bestKind: OfflineEmergencyKind = 'other';
  let bestScore = 0;
  let bestMatches: string[] = [];

  for (const kind of priorityOrder) {
    const matches = KEYWORD_RULES[kind].filter((kw) => keywordMatches(normalized, kw));
    if (matches.length > 0) {
      // Specific emergency categories outweigh generic "other" help words
      const weightedScore = kind === 'other' ? matches.length : matches.length * 3;
      if (weightedScore > bestScore) {
        bestScore = weightedScore;
        bestKind = kind;
        bestMatches = matches;
      }
    }
  }

  const option = OPTION_BY_KIND[bestKind];
  let urgencyScore = option.defaultUrgency;

  if (CRITICAL_MODIFIERS.some((kw) => keywordMatches(normalized, kw))) {
    urgencyScore = 5;
  } else if (urgencyScore < 4 && HIGH_MODIFIERS.some((kw) => keywordMatches(normalized, kw))) {
    urgencyScore = 4;
  }

  const urgencyBand: OfflineUrgencyBand =
    urgencyScore >= 5 ? 'Critical' : urgencyScore >= 4 ? 'High' : 'Medium';

  return {
    kind: bestKind,
    option,
    urgencyScore,
    urgencyBand,
    matchedKeywords: bestMatches,
  };
}

function detectLanguageLocally(
  text: string,
  preferredLanguageCode?: string,
): { code: string; name: string } {
  if (/[\u0B80-\u0BFF]/.test(text)) {
    return { code: 'ta-IN', name: 'தமிழ் · Tamil' };
  }
  if (/[\u0C80-\u0CFF]/.test(text)) {
    return { code: 'kn-IN', name: 'ಕನ್ನಡ · Kannada' };
  }
  if (/[\u0C00-\u0C7F]/.test(text)) {
    return { code: 'te-IN', name: 'తెలుగు · Telugu' };
  }
  if (/[\u0980-\u09FF]/.test(text)) {
    return { code: 'bn-IN', name: 'বাংলা · Bengali' };
  }
  if (/[\u0900-\u097F]/.test(text)) {
    return { code: 'hi-IN', name: 'हिंदी · Hindi' };
  }
  if (preferredLanguageCode?.toLowerCase().startsWith('ta')) {
    return { code: 'ta-IN', name: 'தமிழ் · Tamil' };
  }
  if (preferredLanguageCode?.toLowerCase().startsWith('en')) {
    return { code: 'en-IN', name: 'English' };
  }
  // Check for Hinglish words -> treat as Hindi so replies stay natural for Indian callers
  if (
    /\b(aag|baadh|paani|pani|khoon|behosh|saans|chori|maar|bachao|madad|takkar|ghar|hum|ham|log|hai|hain|chahiye)\b/i.test(
      text,
    )
  ) {
    return { code: 'hi-IN', name: 'हिंदी · Hindi' };
  }
  if (/[a-zA-Z]{3,}/.test(text)) {
    return { code: 'en-IN', name: 'English' };
  }
  return { code: 'hi-IN', name: 'हिंदी · Hindi' };
}

function extractPeopleCountLocally(text: string): string {
  const lower = text.toLowerCase();
  if (
    /\b(many|several|crowd|dozens|hundreds|bahut log|kai log|kaafi log)\b/i.test(lower) ||
    /बहुत लोग|कई लोग|काफी लोग|நிறைய பேர்/.test(text)
  ) {
    return MANY_PEOPLE_LABEL;
  }

  const digitMatch = text.match(
    /\b(\d{1,3})\s*(?:people|persons|person|log|लोग|injured|trapped|members|பேர்)\b/i,
  );
  if (digitMatch) {
    return digitMatch[1];
  }

  const wordCounts: Array<{ pattern: RegExp; value: string }> = [
    { pattern: /\b(ek|one)\b|एक|ஒரு/i, value: '1' },
    { pattern: /\b(do|two)\b|दो|இரண்டு/i, value: '2' },
    { pattern: /\b(teen|three)\b|तीन|மூன்று/i, value: '3' },
    { pattern: /\b(chaar|char|four)\b|चार|நான்கு/i, value: '4' },
    { pattern: /\b(paanch|panch|five)\b|पांच|पाँच|ஐந்து/i, value: '5' },
    { pattern: /\b(chhe|cheh|six)\b|छह|छे|ஆறு/i, value: '6' },
    { pattern: /\b(saat|seven)\b|सात/i, value: '7' },
    { pattern: /\b(aath|eight)\b|आठ/i, value: '8' },
    { pattern: /\b(das|ten)\b|दस/i, value: '10' },
  ];
  for (const item of wordCounts) {
    if (item.pattern.test(text)) {
      return item.value;
    }
  }
  return '1';
}

function extractLocationLocally(
  latestText: string,
  fullText: string,
  isFollowUp: boolean,
  gpsLocation?: string,
): { location: string; isLocationClear: boolean } {
  const searchTargets = isFollowUp ? [latestText, fullText] : [fullText];
  for (const target of searchTargets) {
    for (const area of KNOWN_AREA_PATTERNS) {
      if (area.pattern.test(target)) {
        return { location: area.label, isLocationClear: true };
      }
    }
    if (resolveDelhiCoords(target)) {
      return { location: target.trim(), isLocationClear: true };
    }
  }

  if (gpsLocation && resolveDelhiCoords(gpsLocation)) {
    return {
      location: `GPS स्थान (${gpsLocation}) / GPS Location (${gpsLocation})`,
      isLocationClear: true,
    };
  }

  if (isFollowUp && latestText.trim()) {
    const cleaned = latestText.trim();
    return {
      location: cleaned.includes('/') ? cleaned : `${cleaned} / ${cleaned}`,
      isLocationClear: true,
    };
  }

  return {
    location: 'स्थान नहीं बताया / Not mentioned',
    isLocationClear: false,
  };
}

function extractSpecialCasesLocally(text: string, option: OfflineEmergencyOption): string {
  const tags: string[] = [option.specialCaseTag];
  const lower = text.toLowerCase();
  if (/\b(child|children|baby|kid|baccha|bacche)\b|बच्चा|बच्चे|குழந்தை/i.test(text)) {
    tags.push('छोटे बच्चे / Children');
  }
  if (/\b(elderly|old|grandmother|grandfather|buzurg|dadi|dada)\b|बुजुर्ग|दादी|दादा|பாட்டி/i.test(text)) {
    tags.push('बुजुर्ग / Elderly');
  }
  if (/\b(injured|bleeding|khoon|ghayal|behosh|unconscious)\b|घायल|खून|बेहोश|காயம்|ரத்தம்/i.test(text)) {
    tags.push('घायल / Injured');
  }
  if (/\b(pregnant|delivery)\b|गर्भवती/i.test(lower)) {
    tags.push('गर्भवती महिला / Pregnant');
  }
  return Array.from(new Set(tags)).join(', ');
}

export function analyzeWithOfflineKeywords(
  rawText: string,
  options?: {
    previousContext?: string;
    preferredLanguageCode?: string;
    gpsLocation?: string;
  },
): EmergencyReport {
  const previousContext = options?.previousContext?.trim() || '';
  const latestText = rawText.trim();
  const fullText = [previousContext, latestText].filter(Boolean).join(' | ');
  const isFollowUp = Boolean(previousContext);

  const match = matchOfflineEmergencyKeywords(fullText);
  const lang = detectLanguageLocally(fullText, options?.preferredLanguageCode);
  const peopleCount = extractPeopleCountLocally(fullText);
  const { location, isLocationClear } = extractLocationLocally(
    latestText,
    fullText,
    isFollowUp,
    options?.gpsLocation,
  );
  const specialCases = extractSpecialCasesLocally(fullText, match.option);

  const isTamil = lang.code.startsWith('ta');
  const isEnglish = lang.code.startsWith('en');

  const baseReport: EmergencyReport = {
    needType: match.option.needType,
    peopleCount,
    specialCases,
    location,
    isLocationClear,
    locationNeedsConfirmation: !isLocationClear || !resolveDelhiCoords(location),
    urgencyScore: match.urgencyScore,
    spokenSummary: '',
    speechSummary: '',
    englishSummary: '',
    originalTranscript: fullText || latestText,
    translation_hi: `${match.option.hindi} आपातकाल (${match.urgencyBand === 'Critical' ? 'अत्यंत गंभीर' : match.urgencyBand === 'High' ? 'अति ज़रूरी' : 'मध्यम'}): ${fullText}`,
    translation_en: `${match.option.english} emergency (${match.urgencyBand}): ${fullText}`,
    detectedLanguageCode: lang.code,
    detectedLanguageName: lang.name,
    locationFollowUpQuestion: isTamil
      ? 'நீங்கள் எந்த கிராமம், பகுதி அல்லது முக்கிய சாலைக்கு அருகில் இருக்கிறீர்கள்?'
      : isEnglish
        ? 'Which village, neighborhood, or main road are you near?'
        : LOCATION_FOLLOWUP_HINDI,
    speechFollowUpQuestion: isTamil
      ? 'கவலைப்படாதீர்கள். நீங்கள் எந்த பகுதி அல்லது முக்கிய சாலைக்கு அருகில் இருக்கிறீர்கள்?'
      : isEnglish
        ? 'Please do not worry. Which area or main road are you near?'
        : 'घबराएं नहीं। आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?',
    callerLocationExample: isTamil
      ? 'உதாரணம்: ஆர்.கே. புரம், பேருந்து நிலையம் அருகில்...'
      : isEnglish
        ? 'e.g. Laxmi Nagar, Koramangala, near Main Road...'
        : 'जैसे: लक्ष्मी नगर, कोरमंगला, बस स्टैंड के पास...',
    confirmationSpokenMessage: isTamil
      ? 'உங்கள் தகவல் உறுதி செய்யப்பட்டது. தயவுசெய்து அமைதியாக இருங்கள், தேவைப்பட்டால் 112 ஐ அழைக்கவும்.'
      : isEnglish
        ? 'Your report is confirmed. Please stay calm and call 112 if needed.'
        : CONFIRMATION_MESSAGE_HINDI,
    speechConfirmationMessage: isTamil
      ? 'உங்கள் தகவல் பதிவாகிவிட்டது. அமைதியாக இருங்கள், உதவி அனுப்பப்படுகிறது.'
      : isEnglish
        ? 'Okay, your report is confirmed. Please stay calm, help is on the way.'
        : 'ठीक है, आपकी जानकारी पक्की हो गई है। आप शांत रहें, मदद भेजी जा रही है।',
    offlineMode: 'keyword',
  };

  baseReport.englishSummary = buildEnglishSummaryFromReport(baseReport);
  baseReport.spokenSummary = isTamil
    ? `${match.option.english} அவசர உதவி தேவை. ${isLocationClear ? `இடம்: ${(location.split('/')[1] || location).trim()}. ` : ''}இந்தத் தகவல் சரியானதா?`
    : buildSpokenSummaryFromReport(baseReport);
  baseReport.speechSummary = isTamil
    ? `சரி, புரிந்துகொண்டேன். அவசர உதவி அனுப்பப்படுகிறது. இது சரியா?`
    : buildNaturalSpeechSummary(baseReport);

  return baseReport;
}

export function buildOfflineButtonReport(
  kind: OfflineEmergencyKind,
  locationInput?: string,
): EmergencyReport {
  const option = OPTION_BY_KIND[kind] || OPTION_BY_KIND.other;
  const cleanedLocation = (locationInput || '').trim();
  const hasLocationText = cleanedLocation.length > 0;
  const matchedCoords = hasLocationText ? resolveDelhiCoords(cleanedLocation) : null;
  const location = hasLocationText ? cleanedLocation : LOCATION_PLEASE_CONFIRM_LABEL;

  const report: EmergencyReport = {
    needType: option.needType,
    peopleCount: 'अज्ञात / Unknown',
    specialCases: option.specialCaseTag,
    location,
    isLocationClear: Boolean(matchedCoords),
    locationNeedsConfirmation: !matchedCoords,
    urgencyScore: option.defaultUrgency,
    spokenSummary: '',
    speechSummary: '',
    englishSummary: '',
    originalTranscript: hasLocationText
      ? `${option.icon} ${option.hindi} / ${option.english} — ${cleanedLocation}`
      : `${option.icon} ${option.hindi} / ${option.english}`,
    translation_hi: `${option.hindi} आपातकाल (ऑफ़लाइन बटन द्वारा चुना गया)${hasLocationText ? `। स्थान: ${cleanedLocation}` : ''}`,
    translation_en: `${option.english} emergency (selected via offline button)${hasLocationText ? `. Location: ${cleanedLocation}` : ''}`,
    detectedLanguageCode: 'hi-IN',
    detectedLanguageName: 'हिंदी · Hindi',
    locationFollowUpQuestion: LOCATION_FOLLOWUP_HINDI,
    speechFollowUpQuestion: 'आप किस इलाके या मुख्य सड़क के पास हैं?',
    callerLocationExample: 'जैसे: लक्ष्मी नगर, कोरमंगला, मुख्य सड़क...',
    confirmationSpokenMessage: CONFIRMATION_MESSAGE_HINDI,
    speechConfirmationMessage:
      'ठीक है, आपकी जानकारी पक्की हो गई है। आप शांत रहें, मदद भेजी जा रही है।',
    offlineMode: 'button',
  };

  report.englishSummary = buildEnglishSummaryFromReport(report);
  report.spokenSummary = buildSpokenSummaryFromReport(report);
  report.speechSummary = buildNaturalSpeechSummary(report);

  return report;
}
