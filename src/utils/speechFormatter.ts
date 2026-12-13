import type { EmergencyReport, NeedType } from '../types/emergency';

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

const HINDI_NUMBERS_0_TO_100: string[] = [
  'शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ',
  'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस',
  'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस',
  'चालीस', 'इकतालीस', 'बयालीस', 'तैंतालीस', 'चौवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरेपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ',
  'साठ', 'इकसठ', 'बासठ', 'तिरेसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर',
  'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उनासी',
  'अस्सी', 'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी',
  'नब्बे', 'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे',
  'सौ',
];

const ENGLISH_ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const ENGLISH_TENS = [
  '', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
];

const SMALL_NUMBERS_BY_LANG: Record<string, string[]> = {
  ta: [
    'பூஜ்ஜியம்', 'ஒன்று', 'இரண்டு', 'மூன்று', 'நான்கு', 'ஐந்து', 'ஆறு', 'ஏழு', 'எட்டு', 'ஒன்பது',
    'பத்து', 'பதினொன்று', 'பன்னிரண்டு', 'பதின்மூன்று', 'பதினான்கு', 'பதினைந்து', 'பதினாறு', 'பதினேழு', 'பதினெட்டு', 'பத்தொன்பது', 'இருபது',
  ],
  kn: [
    'ಸೊನ್ನೆ', 'ಒಂದು', 'ಎರಡು', 'ಮೂರು', 'ನಾಲ್ಕು', 'ಐದು', 'ಆರು', 'ಏಳು', 'ಎಂಟು', 'ಒಂಬತ್ತು',
    'ಹತ್ತು', 'ಹನ್ನೊಂದು', 'ಹನ್ನೆರಡು', 'ಹದಿಮೂರು', 'ಹದಿನಾಲ್ಕು', 'ಹದಿನೈದು', 'ಹದಿನಾರು', 'ಹದಿನೇಳು', 'ಹದಿನೆಂಟು', 'ಹತ್ತೊಂಬತ್ತು', 'ಇಪ್ಪತ್ತು',
  ],
  bn: [
    'শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়',
    'দশ', 'এগারো', 'বারো', 'তেরো', 'চৌদ্দ', 'পনেরো', 'ষোলো', 'সতেরো', 'আঠারো', 'উনিশ', 'বিশ',
  ],
  te: [
    'సున్నా', 'ఒకటి', 'రెండు', 'మూడు', 'నాలుగు', 'ఐదు', 'ఆరు', 'ఏడు', 'ఎనిమిది', 'తొమ్మిది',
    'పది', 'పదకొండు', 'పన్నెండు', 'పదమూడు', 'పద్నాలుగు', 'పదిహేను', 'పదహారు', 'పదిహేడు', 'పద్దెనిమిది', 'పందొమ్మిది', 'ఇరవై',
  ],
  mr: [
    'शून्य', 'एक', 'दोन', 'तीन', 'चार', 'पाच', 'सहा', 'सात', 'आठ', 'नऊ',
    'दहा', 'अकरा', 'बारा', 'तेरा', 'चौदा', 'पंधरा', 'सोळा', 'सतरा', 'अठरा', 'एकोणीस', 'वीस',
  ],
  gu: [
    'શૂન્ય', 'એક', 'બે', 'ત્રણ', 'ચાર', 'પાંચ', 'છ', 'સાત', 'આઠ', 'નવ',
    'દસ', 'અગિયાર', 'બાર', 'તેર', 'ચૌદ', 'પંદર', 'સોળ', 'સત્તર', 'અઢાર', 'ઓગણીસ', 'વીસ',
  ],
  ml: [
    'പൂജ്യം', 'ഒന്ന്', 'രണ്ട്', 'മൂന്ന്', 'നാല്', 'അഞ്ച്', 'ആറ്', 'ഏഴ്', 'എട്ട്', 'ഒമ്പത്',
    'പത്ത്', 'പതിനൊന്ന്', 'പന്ത്രണ്ട്', 'പതിമൂന്ന്', 'പതിനാല്', 'പതിനഞ്ച്', 'പതിനാറ്', 'പതിനേഴ്', 'പതിനെട്ട്', 'പത്തൊമ്പത്', 'ഇരുപത്',
  ],
  pa: [
    'ਸਿਫ਼ਰ', 'ਇੱਕ', 'ਦੋ', 'ਤਿੰਨ', 'ਚਾਰ', 'ਪੰਜ', 'ਛੇ', 'ਸੱਤ', 'ਅੱਠ', 'ਨੌਂ',
    'ਦਸ', 'ਗਿਆਰਾਂ', 'ਬਾਰਾਂ', 'ਤੇਰਾਂ', 'ਚੌਦਾਂ', 'ਪੰਦਰਾਂ', 'ਸੋਲਾਂ', 'ਸਤਾਰਾਂ', 'ਅਠਾਰਾਂ', 'ਉੱਨੀ', 'ਵੀਹ',
  ],
  ur: [
    'صفر', 'ایک', 'دو', 'تین', 'چار', 'پانچ', 'چھ', 'سات', 'آٹھ', 'نو',
    'دس', 'گیارہ', 'بارہ', 'تیرہ', 'چودہ', 'پندرہ', 'سولہ', 'سترہ', 'اٹھارہ', 'انیس', 'بیس',
  ],
};

const POINT_WORD_BY_LANG: Record<string, string> = {
  hi: 'दशमलव',
  en: 'point',
  ta: 'புள்ளி',
  kn: 'ದಶಾಂಶ',
  bn: 'দশমিক',
  te: 'పాయింట్',
  mr: 'दशांश',
  gu: 'પોઇન્ટ',
  ml: 'പോയിന്റ്',
  pa: 'ਦਸ਼ਮਲਵ',
  ur: 'اعشاریہ',
};

const KM_WORD_BY_LANG: Record<string, string> = {
  hi: 'किलोमीटर',
  en: 'kilometres',
  ta: 'கிலோமீட்டர்',
  kn: 'ಕಿಲೋಮೀಟರ್',
  bn: 'কিলোমিটার',
  te: 'కిలోమీటర్లు',
  mr: 'किलोमीटर',
  gu: 'કિલોમીટર',
  ml: 'കിലോമീറ്റർ',
  pa: 'ਕਿਲੋਮੀਟਰ',
  ur: 'کلومیٹر',
};

const HELPLINE_SPOKEN: Record<string, Record<string, string>> = {
  hi: { '112': 'एक एक दो', '108': 'एक शून्य आठ', '101': 'एक शून्य एक', '100': 'सौ' },
  en: { '112': 'one one two', '108': 'one zero eight', '101': 'one zero one', '100': 'one hundred' },
  ta: { '112': 'ஒன்று ஒன்று இரண்டு', '108': 'ஒன்று பூஜ்ஜியம் எட்டு', '101': 'ஒன்று பூஜ்ஜியம் ஒன்று', '100': 'நூறு' },
  kn: { '112': 'ಒಂದು ಒಂದು ಎರಡು', '108': 'ಒಂದು ಸೊನ್ನೆ ಎಂಟು', '101': 'ಒಂದು ಸೊನ್ನೆ ಒಂದು', '100': 'ನೂರು' },
  bn: { '112': 'এক এক দুই', '108': 'এক শূন্য আট', '101': 'এক শূন্য এক', '100': 'একশো' },
  te: { '112': 'ఒకటి ఒకటి రెండు', '108': 'ఒకటి సున్నా ఎనిమిది', '101': 'ఒకటి సున్నా ఒకటి', '100': 'వంద' },
  mr: { '112': 'एक एक दोन', '108': 'एक शून्य आठ', '101': 'एक शून्य एक', '100': 'शंभर' },
  gu: { '112': 'એક એક બે', '108': 'એક શૂન્ય આઠ', '101': 'એક શૂન્ય એક', '100': 'સો' },
  ml: { '112': 'ഒന്ന് ഒന്ന് രണ്ട്', '108': 'ഒന്ന് പൂജ്യം എട്ട്', '101': 'ഒന്ന് പൂജ്യം ഒന്ന്', '100': 'നൂറ്' },
  pa: { '112': 'ਇੱਕ ਇੱਕ ਦੋ', '108': 'ਇੱਕ ਸਿਫ਼ਰ ਅੱਠ', '101': 'ਇੱਕ ਸਿਫ਼ਰ ਇੱਕ', '100': 'ਸੌ' },
  ur: { '112': 'ایک ایک دو', '108': 'ایک صفر آٹھ', '101': 'ایک صفر ایک', '100': 'سو' },
};

function getBaseLang(langCode?: string): string {
  return (langCode || 'hi-IN').trim().toLowerCase().replace('_', '-').split('-')[0] || 'hi';
}

function normalizeAsciiDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d);
}

function englishNumberToWords(n: number): string {
  if (n < 20) return ENGLISH_ONES[n] ?? String(n);
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem = n % 10;
    return rem === 0 ? ENGLISH_TENS[tens] : `${ENGLISH_TENS[tens]} ${ENGLISH_ONES[rem]}`;
  }
  if (n === 100) return 'one hundred';
  return String(n);
}

export function numberToSpokenWords(n: number, langCode = 'hi-IN'): string {
  if (!Number.isFinite(n) || n < 0) return '';
  const rounded = Math.round(n);
  const base = getBaseLang(langCode);

  if (base === 'en') {
    return englishNumberToWords(rounded);
  }
  if (base === 'hi') {
    if (rounded <= 100) return HINDI_NUMBERS_0_TO_100[rounded];
    return String(rounded)
      .split('')
      .map((ch) => HINDI_NUMBERS_0_TO_100[Number(ch)] ?? ch)
      .join(' ');
  }

  const small = SMALL_NUMBERS_BY_LANG[base];
  if (small && rounded < small.length) {
    return small[rounded];
  }

  // Spell digits naturally in the caller's language if above table range
  if (small) {
    return String(rounded)
      .split('')
      .map((ch) => small[Number(ch)] ?? ch)
      .join(' ');
  }

  return rounded <= 100 ? HINDI_NUMBERS_0_TO_100[rounded] : String(rounded);
}

export function formatDistanceForSpeech(distanceKm: number, langCode = 'hi-IN'): string {
  const base = getBaseLang(langCode);
  const kmWord = KM_WORD_BY_LANG[base] ?? KM_WORD_BY_LANG.hi;
  const pointWord = POINT_WORD_BY_LANG[base] ?? POINT_WORD_BY_LANG.hi;

  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    return `${numberToSpokenWords(1, langCode)} ${kmWord}`;
  }

  if (distanceKm < 0.95) {
    if (base === 'hi') return 'एक किलोमीटर से कम';
    if (base === 'en') return 'less than one kilometre';
    if (base === 'ta') return 'ஒரு கிலோமீட்டருக்கும் குறைவு';
    if (base === 'kn') return 'ಒಂದು ಕಿಲೋಮೀಟರ್‌ಗಿಂತ ಕಡಿಮೆ';
  }

  const rounded = Math.round(distanceKm * 10) / 10;
  const whole = Math.floor(rounded);
  const frac = Math.round((rounded - whole) * 10);

  if (frac === 0) {
    if (base === 'en' && whole === 1) return 'one kilometre';
    return `${numberToSpokenWords(whole, langCode)} ${kmWord}`;
  }

  return `${numberToSpokenWords(whole, langCode)} ${pointWord} ${numberToSpokenWords(frac, langCode)} ${kmWord}`;
}

export function buildNaturalNearestHelpSpeech(
  facilityName: string,
  distanceKm: number,
  langCode = 'hi-IN',
): string {
  const base = getBaseLang(langCode);
  const cleanName = facilityName
    .replace(/\([^)]*\)/g, '')
    .replace(/\s*\/\s*.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const distText = formatDistanceForSpeech(distanceKm, langCode);

  switch (base) {
    case 'hi':
      return `सबसे नज़दीकी मदद ${cleanName} है, जो करीब ${distText} दूर है।`;
    case 'en':
      return `The nearest help is ${cleanName}, about ${distText} away.`;
    case 'ta':
      return `அருகிலுள்ள உதவி ${cleanName}, சுமார் ${distText} தூரத்தில் உள்ளது.`;
    case 'kn':
      return `ಹತ್ತಿರದ ಸಹಾಯ ${cleanName}, ಸುಮಾರು ${distText} ದೂರದಲ್ಲಿದೆ.`;
    case 'bn':
      return `সবচেয়ে কাছের সাহায্য ${cleanName}, প্রায় ${distText} দূরে।`;
    case 'te':
      return `అతి సమీప సహాయం ${cleanName}, సుమారు ${distText} దూరంలో ఉంది.`;
    case 'mr':
      return `सर्वात जवळची मदत ${cleanName} आहे, साधारण ${distText} दूर आहे.`;
    case 'gu':
      return `સૌથી નજીકની મદદ ${cleanName} છે, લગભગ ${distText} દૂર છે.`;
    case 'ml':
      return `ഏറ്റവും അടുത്ത സഹായം ${cleanName} ആണ്, ഏകദേശം ${distText} അകലെയാണ്.`;
    case 'pa':
      return `ਸਭ ਤੋਂ ਨੇੜਲੀ ਮਦਦ ${cleanName} ਹੈ, ਲਗਭਗ ${distText} ਦੂਰ ਹੈ।`;
    case 'ur':
      return `سب سے قریبی مدد ${cleanName} ہے، تقریباً ${distText} دور ہے۔`;
    default:
      return `सबसे नज़दीकी मदद ${cleanName} है, जो करीब ${distText} दूर है।`;
  }
}

function replaceBilingualSlashes(text: string, langCode: string): string {
  const isEnglish = getBaseLang(langCode) === 'en';
  // Split sentence-by-sentence so a slash only trims the bilingual phrase, not the whole message
  return text
    .split(/(?<=[।.!?])\s+/)
    .map((sentence) => {
      if (!sentence.includes('/')) return sentence;
      // Handle "X / Y" bilingual pairs cleanly
      const parts = sentence
        .split(/\s*\/\s*/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length <= 1) return sentence.replace(/\//g, ' ');
      return isEnglish ? parts[parts.length - 1] : parts[0];
    })
    .join(' ');
}

const ROBOTIC_LABEL_PATTERNS: RegExp[] = [
  /\b(?:type\s+of\s+(?:help|need)|urgency(?:\s+score)?|number\s+of\s+people|special\s+cases?|location|spoken\s+summary|updated\s+summary|reference(?:\s+(?:id|number))?|nearest\s+help|gps)\s*:\s*/gi,
  /(?:मदद\s*का\s*प्रकार|गंभीरता\s*स्तर|कितने\s*लोग|विशेष\s*स्थिति|स्थान|सारांश|संदर्भ\s*संख्या|अपडेट\s*की\s*गई\s*जानकारी)\s*:\s*/g,
  /(?:தேவையான\s*உதவி|அவசர\s*நிலை|எத்தனை\s*பேர்|சிறப்பு\s*நிலை|இடம்|சுருக்கம்|புதுப்பிக்கப்பட்ட\s*தகவல்)\s*:\s*/g,
  /(?:ಸಹಾಯದ\s*ಪ್ರಕಾರ|ತುರ್ತು\s*ಮಟ್ಟ|ಎಷ್ಟು\s*ಜನರು|ವಿಶೇಷ\s*ಪರಿಸ್ಥಿತಿ|ಸ್ಥಳ|ಸಾರಾಂಶ)\s*:\s*/g,
];

/**
 * Converts any message into a clean, natural, human-sounding speech-only string
 * strictly in the caller's language: no slashes, no English translations, no labels,
 * no brackets, no emojis, no reference codes, and numbers spoken naturally as words.
 */
export function toNaturalSpeechText(rawText: string, langCode = 'hi-IN'): string {
  const base = getBaseLang(langCode);
  let text = normalizeAsciiDigits(rawText || '').trim();
  if (!text) return '';

  // 1. Remove emojis and pictographs
  text = text.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '');

  // 2. Remove reference codes (e.g. KH-9014, DEMO-KH-901, SOS — KOI HAI)
  text = text.replace(/\b(?:DEMO-)?KH-\d{2,6}\b/gi, '');
  text = text.replace(/\bSOS\s*[—–-]\s*KOI\s*HAI\b/gi, '');

  // 3. Remove bracketed / parenthetical metadata or translations
  text = text.replace(/\([^)]*\)/g, ' ');
  text = text.replace(/\[[^\]]*\]/g, ' ');
  text = text.replace(/\{[^}]*\}/g, ' ');

  // 4. Remove bilingual slash translations (keep only caller's language side)
  text = replaceBilingualSlashes(text, langCode);

  // 5. Remove robotic labels like "Type of help:", "स्थान:", "Location:"
  for (const rx of ROBOTIC_LABEL_PATTERNS) {
    text = text.replace(rx, '');
  }

  // 6. Remove urgency-out-of-5 fragments if any slipped through (e.g. "5 में से 4", "4 out of 5")
  text = text.replace(/5\s*में\s*से\s*[1-5]/g, '');
  text = text.replace(/\b[1-5]\s*out\s*of\s*5\b/gi, '');

  // 7. Convert distances like "2.4 km" into natural spoken words
  text = text.replace(/(\d+(?:\.\d+)?)\s*km\b/gi, (_match, numStr: string) => {
    const val = Number(numStr);
    return Number.isFinite(val) ? formatDistanceForSpeech(val, langCode) : numStr;
  });

  // 8. Convert helpline numbers (112, 108, 101, 100) into natural spoken helpline phrases
  const helplineMap = HELPLINE_SPOKEN[base] ?? HELPLINE_SPOKEN.hi;
  text = text.replace(/\b(112|108|101|100)\b/g, (code) => helplineMap[code] ?? code);

  // 9. Convert remaining cardinal numbers (e.g. "2 लोग" -> "दो लोग", "6" -> "छह")
  text = text.replace(/\b(\d{1,3})\b/g, (_match, numStr: string) => {
    const val = Number(numStr);
    return Number.isFinite(val) ? numberToSpokenWords(val, langCode) : numStr;
  });

  // 10. Clean stray punctuation (colons, quotes, pipes, bullets, asterisks, slashes)
  text = text
    .replace(/["“”'`*★☎•·|]/g, '')
    .replace(/\s*:\s*/g, ', ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/\//g, ' ')
    .replace(/,\s*,+/g, ', ')
    .replace(/([।.!?])\s*,/g, '$1')
    .replace(/\s+([।.,!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

function extractCallerSide(bilingualValue: string | undefined, isEnglish: boolean): string {
  const raw = (bilingualValue || '').trim();
  if (!raw) return '';
  if (!raw.includes('/')) return raw;
  const parts = raw
    .split(/\s*\/\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  return isEnglish ? parts[parts.length - 1] : parts[0];
}

function isMissingLocationText(location: string): boolean {
  const lower = (location || '').trim().toLowerCase();
  return (
    !lower ||
    lower.includes('please confirm') ||
    lower.includes('not mentioned') ||
    location.includes('स्थान नहीं बताया') ||
    location.includes('स्थान अपुष्ट')
  );
}

function isMissingSpecialCases(specialCases: string): boolean {
  const lower = (specialCases || '').trim().toLowerCase();
  return (
    !lower ||
    lower.includes('none mentioned') ||
    lower === 'none' ||
    specialCases.includes('कोई विशेष')
  );
}

function isManyPeopleValue(peopleCount: string): boolean {
  const lower = (peopleCount || '').toLowerCase();
  return lower.includes('many') || peopleCount.includes('कई');
}

function isUnknownPeopleValue(peopleCount: string): boolean {
  const lower = (peopleCount || '').toLowerCase();
  return !lower || lower.includes('unknown') || peopleCount.includes('अज्ञात');
}

const HINDI_NEED_ACTION: Record<NeedType, string> = {
  rescue: 'बचाव के लिए मदद भेजी जा रही है।',
  medical: 'तुरंत एंबुलेंस और मेडिकल मदद भेजी जा रही है।',
  food: 'खाने की मदद भेजी जा रही है।',
  water: 'पीने के पानी की मदद भेजी जा रही है।',
  shelter: 'सुरक्षित रहने की जगह के लिए मदद भेजी जा रही है।',
  police: 'पुलिस सहायता भेजी जा रही है।',
};

const ENGLISH_NEED_ACTION: Record<NeedType, string> = {
  rescue: 'Rescue help is on the way.',
  medical: 'Medical help and an ambulance are being arranged.',
  food: 'Food relief is being arranged.',
  water: 'Clean drinking water help is being arranged.',
  shelter: 'Safe shelter help is being arranged.',
  police: 'Police help is being arranged.',
};

/**
 * Builds a warm, natural, conversational helpline-operator speech-only summary
 * in Hindi or English (used for manual edits, fallbacks, and browser Hindi fallback).
 */
export function buildNaturalSpeechSummary(
  report: Pick<
    EmergencyReport,
    'needType' | 'peopleCount' | 'specialCases' | 'location' | 'detectedLanguageCode'
  >,
  overrideLangCode?: string,
): string {
  const langCode = overrideLangCode || report.detectedLanguageCode || 'hi-IN';
  const isEnglish = getBaseLang(langCode) === 'en';

  const hasLocation = !isMissingLocationText(report.location);
  const locationClean = hasLocation ? extractCallerSide(report.location, isEnglish) : '';
  const hasSpecial = !isMissingSpecialCases(report.specialCases);
  const specialClean = hasSpecial ? extractCallerSide(report.specialCases, isEnglish) : '';

  if (isEnglish) {
    const peoplePhrase = isManyPeopleValue(report.peopleCount)
      ? 'many people'
      : isUnknownPeopleValue(report.peopleCount)
        ? 'someone'
        : report.peopleCount.trim() === '1'
          ? 'one person'
          : `${report.peopleCount} people`;

    const situation = hasLocation
      ? `${peoplePhrase} need help at ${locationClean}${hasSpecial ? `, including ${specialClean}` : ''}.`
      : `${peoplePhrase} need help${hasSpecial ? `, including ${specialClean}` : ''}. Please make sure we have your location.`;

    const raw = `Alright, I have noted that down. ${situation} ${ENGLISH_NEED_ACTION[report.needType]} Is this right?`;
    return toNaturalSpeechText(raw, 'en-IN');
  }

  // Warm Hindi helpline operator phrasing matching:
  // "ठीक है, मैंने समझ लिया। लक्ष्मी नगर में छह लोग फँसे हैं, जिनमें दो छोटे बच्चे हैं। मदद भेजी जा रही है। क्या यह सही है?"
  const peoplePhrase = isManyPeopleValue(report.peopleCount)
    ? 'कई लोग'
    : isUnknownPeopleValue(report.peopleCount)
      ? 'कुछ लोग'
      : report.peopleCount.trim() === '1'
        ? 'एक व्यक्ति को'
        : `${report.peopleCount} लोग`;

  const verbPhrase =
    report.needType === 'rescue'
      ? report.peopleCount.trim() === '1'
        ? 'मदद की ज़रूरत है'
        : 'फँसे हैं'
      : report.peopleCount.trim() === '1'
        ? 'मदद की ज़रूरत है'
        : 'मदद के लिए इंतज़ार कर रहे हैं';

  const specialClause = hasSpecial ? `, जिनमें ${specialClean} हैं` : '';
  const mainSentence = hasLocation
    ? `${locationClean} में ${peoplePhrase} ${verbPhrase}${specialClause}।`
    : `${peoplePhrase} ${verbPhrase}${specialClause}। कृपया अपनी जगह ज़रूर बता दें।`;

  const raw = `ठीक है, मैंने समझ लिया। ${mainSentence} ${HINDI_NEED_ACTION[report.needType]} क्या यह सही है?`;
  return toNaturalSpeechText(raw, 'hi-IN');
}
