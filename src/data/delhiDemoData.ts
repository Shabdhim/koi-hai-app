import { DashboardRequest, DelhiCoords, MANY_PEOPLE_LABEL } from '../types/emergency';

const DELHI_LANDMARK_COORDS: Array<{ keywords: string[]; lat: number; lng: number }> = [
  // Delhi NCR landmarks
  { keywords: ['laxmi nagar', 'लक्ष्मी नगर', 'shakarpur', 'शकरपुर'], lat: 28.6304, lng: 77.2772 },
  { keywords: ['yamuna', 'यमुना', 'ito', 'आईटीओ'], lat: 28.6289, lng: 77.2414 },
  { keywords: ['saket', 'साकेत', 'malviya nagar', 'मालवीय नगर'], lat: 28.5245, lng: 77.2066 },
  { keywords: ['jahangirpuri', 'जहांगीरपुरी', 'azadpur', 'आजादपुर'], lat: 28.7297, lng: 77.1636 },
  { keywords: ['seelampur', 'सीलमपुर', 'shahdara', 'शाहदरा'], lat: 28.6708, lng: 77.2673 },
  { keywords: ['karol bagh', 'करोल बाग', 'rajendra nagar', 'राजेंद्र नगर'], lat: 28.6519, lng: 77.1909 },
  { keywords: ['okhla', 'ओखला', 'kalkaji', 'कालकाजी', 'nehru place'], lat: 28.5355, lng: 77.2732 },
  { keywords: ['dwarka', 'द्वारका'], lat: 28.5921, lng: 77.046 },
  { keywords: ['rohini', 'रोहिणी', 'pitampura', 'पीतमपुरा'], lat: 28.7383, lng: 77.1185 },
  { keywords: ['mayur vihar', 'मयूर विहार', 'patparganj', 'पटपड़गंज'], lat: 28.6096, lng: 77.2951 },
  { keywords: ['janakpuri', 'जनकपुरी', 'uttam nagar', 'उत्तम नगर'], lat: 28.6219, lng: 77.0878 },
  { keywords: ['civil lines', 'सिविल लाइंस', 'majnu ka tila', 'मजनू का टीला', 'kashmere gate'], lat: 28.6989, lng: 77.2279 },
  { keywords: ['vasant kunj', 'वसंत कुंज', 'mehrauli', 'महरौली'], lat: 28.5205, lng: 77.1573 },
  { keywords: ['najafgarh', 'नजफगढ़'], lat: 28.6092, lng: 76.9798 },
  { keywords: ['connaught place', 'कनॉट प्लेस', 'paharganj', 'पहाड़गंज', 'rajiv chowk', 'राजीव चौक', 'new delhi station'], lat: 28.6369, lng: 77.2167 },
  { keywords: ['lajpat nagar', 'लाजपत नगर', 'south ex', 'aiims', 'एम्स'], lat: 28.5677, lng: 77.2433 },
  { keywords: ['chandni chowk', 'चांदनी चौक', 'old delhi', 'पुरानी दिल्ली', 'lal qila'], lat: 28.6506, lng: 77.2303 },
  { keywords: ['noida', 'नोएडा', 'kalindi kunj', 'कालिंदी कुंज'], lat: 28.545, lng: 77.311 },
  { keywords: ['narela', 'नरेला', 'bawana', 'बवाना'], lat: 28.813, lng: 77.093 },
  { keywords: ['r.k. puram', 'rk puram', 'आर.के. पुरम', 'आर के पुरम', 'munirka', 'मुनीरका'], lat: 28.5633, lng: 77.1767 },
  { keywords: ['cr park', 'chittaranjan park', 'चितरंजन पार्क', 'greater kailash', 'ग्रेटर कैलाश'], lat: 28.5396, lng: 77.2495 },

  // Bengaluru areas (English, Kannada, and Hindi spellings)
  { keywords: ['electronic city', 'electronics city', 'e-city', 'ecity', 'ಎಲೆಕ್ಟ್ರಾನಿಕ್ ಸಿಟಿ', 'ಇಲೆಕ್ಟ್ರಾನಿಕ್ ಸಿಟಿ', 'इलेक्ट्रॉनिक सिटी'], lat: 12.8456, lng: 77.6603 },
  { keywords: ['koramangala', 'kormangala', 'ಕೋರಮಂಗಲ', 'कोरमंगला', 'कोरामंगला'], lat: 12.9352, lng: 77.6245 },
  { keywords: ['hsr layout', 'hsr', 'ಎಚ್‌ಎಸ್‌ಆರ್ ಲೇಔಟ್', 'ಎಚ್.ಎಸ್.ಆರ್', 'एचएसआर लेआउट', 'एच एस आर'], lat: 12.9116, lng: 77.6389 },
  { keywords: ['btm layout', 'btm', 'ಬಿಟಿಎಂ ಲೇಔಟ್', 'ಬಿ.ಟಿ.ಎಂ', 'बीटीएम लेआउट', 'बी टी एम'], lat: 12.9166, lng: 77.6101 },
  { keywords: ['whitefield', 'white field', 'ವೈಟ್‌ಫೀಲ್ಡ್', 'ವೈಟ್ ಫೀಲ್ಡ್', 'व्हाइटफील्ड', 'वाइटफील्ड'], lat: 12.9698, lng: 77.75 },
  { keywords: ['marathahalli', 'marathalli', 'ಮಾರತಹಳ್ಳಿ', 'ಮಾರತ್ತಹಳ್ಳಿ', 'मराठाहल्ली', 'मारतहल्ली'], lat: 12.9591, lng: 77.6974 },
  { keywords: ['indiranagar', 'indira nagar', 'ಇಂದಿರಾನಗರ', 'ಇಂದಿರಾ ನಗರ', 'इंदिरानगर', 'इंदिरा नगर'], lat: 12.9784, lng: 77.6408 },
  { keywords: ['mg road', 'm.g. road', 'mahatma gandhi road', 'ಎಂಜಿ ರೋಡ್', 'ಎಂ.ಜಿ. ರಸ್ತೆ', 'ಎಂಜಿ ರಸ್ತೆ', 'एमजी रोड', 'एम जी रोड', 'महात्मा गांधी रोड'], lat: 12.9756, lng: 77.6066 },
  { keywords: ['majestic', 'kempegowda bus', 'ksr bengaluru', 'ಮೆಜೆಸ್ಟಿಕ್', 'ಕೆಂಪೇಗೌಡ ಬಸ್', 'मैजेस्टिक'], lat: 12.9767, lng: 77.5713 },
  { keywords: ['jayanagar', 'jaya nagar', 'ಜಯನಗರ', 'ಜಯ ನಗರ', 'जयनगर', 'जया नगर'], lat: 12.9308, lng: 77.5838 },
  { keywords: ['jp nagar', 'j.p. nagar', 'jayaprakash nagar', 'ಜೆಪಿ ನಗರ', 'ಜೆ.ಪಿ. ನಗರ', 'जेपी नगर', 'जे पी नगर'], lat: 12.9063, lng: 77.5857 },
  { keywords: ['bannerghatta road', 'bannerghatta', 'bg road', 'ಬನ್ನೇರುಘಟ್ಟ ರಸ್ತೆ', 'ಬನ್ನೇರುಘಟ್ಟ', 'बन्नेरघट्टा रोड', 'बन्नेरघट्टा'], lat: 12.8897, lng: 77.597 },
  { keywords: ['silk board', 'silkboard', 'ಸಿಲ್ಕ್ ಬೋರ್ಡ್', 'सिल्क बोर्ड'], lat: 12.9177, lng: 77.6238 },
  { keywords: ['hebbal', 'ಹೆಬ್ಬಾಳ', 'ಹೆಬ್ಬಾಳ್', 'हेब्बल', 'हेब्बाल'], lat: 13.0358, lng: 77.597 },
  { keywords: ['yelahanka', 'ಯಲಹಂಕ', 'येलहंका', 'यलहंका'], lat: 13.1007, lng: 77.5963 },
  { keywords: ['malleshwaram', 'malleswaram', 'ಮಲ್ಲೇಶ್ವರಂ', 'ಮಲ್ಲೇಶ್ವರ', 'मल्लेश्वरम', 'मल्लेश्वर'], lat: 13.0031, lng: 77.5643 },
  { keywords: ['rajajinagar', 'rajaji nagar', 'ರಾಜಾಜಿನಗರ', 'ರಾಜಾಜಿ ನಗರ', 'राजाजीनगर', 'राजाजी नगर'], lat: 12.9915, lng: 77.5529 },
  { keywords: ['yeshwanthpur', 'yeshwantpur', 'ಯಶವಂತಪುರ', 'यशवंतपुर'], lat: 13.0227, lng: 77.5549 },
  { keywords: ['kr puram', 'k.r. puram', 'krishnarajapuram', 'ಕೆಆರ್ ಪುರಂ', 'ಕೆ.ಆರ್. ಪುರಂ', 'ಕೃಷ್ಣರಾಜಪುರ', 'केआर पुरम', 'के आर पुरम', 'कृष्णराजपुरम'], lat: 13.0068, lng: 77.6952 },
  { keywords: ['bellandur', 'ಬೆಳ್ಳಂದೂರು', 'ಬೆಲ್ಲಂದೂರು', 'बेलंदूर', 'बेल्लंदूर'], lat: 12.9259, lng: 77.6762 },
  { keywords: ['sarjapur road', 'sarjapur', 'sarjapura', 'ಸರ್ಜಾಪುರ ರಸ್ತೆ', 'ಸರ್ಜಾಪುರ', 'सरजापुर रोड', 'सरजापुर'], lat: 12.9102, lng: 77.6845 },
  { keywords: ['banashankari', 'bsk', 'ಬನಶಂಕರಿ', 'बनशंकरी'], lat: 12.9255, lng: 77.5468 },
  { keywords: ['basavanagudi', 'ಬಸವನಗುಡಿ', 'बसवनागुडी', 'बसवनगुडी'], lat: 12.9406, lng: 77.5738 },
  { keywords: ['shivajinagar', 'shivaji nagar', 'ಶಿವಾಜಿನಗರ', 'ಶಿವಾಜಿ ನಗರ', 'शिवाजीनगर', 'शिवाजी नगर'], lat: 12.9857, lng: 77.6057 },
  { keywords: ['hosur road', 'hosur', 'ಹೊಸೂರು ರಸ್ತೆ', 'ಹೊಸೂರು', 'होसुर रोड', 'होसूर रोड'], lat: 12.9052, lng: 77.6248 },
];

function matchesLandmarkKeyword(normalizedLocation: string, keyword: string): boolean {
  // Use word boundaries for short ASCII acronyms (e.g. "hsr", "btm", "ito", "bsk") to avoid substring collisions
  if (/^[a-z]{2,4}$/.test(keyword)) {
    return new RegExp(`\\b${keyword}\\b`, 'i').test(normalizedLocation);
  }
  return normalizedLocation.includes(keyword);
}

export function resolveDelhiCoords(locationText: string): DelhiCoords | null {
  const trimmed = (locationText || '').trim();
  if (!trimmed) return null;

  // Check if explicit GPS coordinates were attached anywhere in India (lat 6..37, lng 68..98)
  const gpsMatch = trimmed.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (gpsMatch) {
    const lat = Number(gpsMatch[1]);
    const lng = Number(gpsMatch[2]);
    if (lat >= 6 && lat <= 37 && lng >= 68 && lng <= 98) {
      return { lat, lng, approximate: false };
    }
  }

  const normalized = trimmed.toLowerCase();
  for (const area of DELHI_LANDMARK_COORDS) {
    if (area.keywords.some((kw) => matchesLandmarkKeyword(normalized, kw))) {
      // Slight deterministic offset based on string length so overlapping reports stay clickable
      const jitterLat = ((trimmed.length % 5) - 2) * 0.004;
      const jitterLng = (((trimmed.length * 3) % 5) - 2) * 0.004;
      return {
        lat: Number((area.lat + jitterLat).toFixed(4)),
        lng: Number((area.lng + jitterLng).toFixed(4)),
        approximate: false,
      };
    }
  }

  // Location not recognised: do NOT place a random pin
  return null;
}

export function createDelhiDemoRequests(): DashboardRequest[] {
  const now = Date.now();
  const minsAgo = (mins: number) => new Date(now - mins * 60_000).toISOString();

  return [
    {
      id: 'DEMO-KH-901',
      referenceId: 'KH-9014',
      needType: 'rescue',
      peopleCount: '6',
      specialCases: '2 छोटे बच्चे, 1 बुजुर्ग / 2 small children, 1 elderly',
      location: 'लक्ष्मी नगर, गली नंबर 4, पूर्वी दिल्ली / Laxmi Nagar, Lane 4',
      urgencyScore: 5,
      originalTranscript:
        'हम छह लोग हैं, लक्ष्मी नगर गली नंबर चार में दूसरी मंजिल पर फँसे हैं, बाढ़ का पानी सीढ़ियों तक आ गया है, दो छोटे बच्चे और एक दादी हैं।',
      translation_hi:
        'हम छह लोग हैं, लक्ष्मी नगर गली नंबर चार में दूसरी मंजिल पर फँसे हैं, बाढ़ का पानी सीढ़ियों तक आ गया है, दो छोटे बच्चे और एक दादी हैं।',
      translation_en:
        'We are six people trapped on the second floor in Laxmi Nagar Lane 4; floodwater has reached the stairs, and we have two small children and a grandmother with us.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'हिंदी · Hindi',
      createdAt: minsAgo(4),
      status: 'new',
      coords: { lat: 28.6304, lng: 77.2772 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-902',
      referenceId: 'KH-9028',
      needType: 'rescue',
      peopleCount: MANY_PEOPLE_LABEL,
      specialCases: 'कई परिवार और बच्चे / Multiple families with children',
      location: 'यमुना खादर, आईटीओ ब्रिज के पास / Yamuna Khadar near ITO Bridge',
      urgencyScore: 5,
      originalTranscript:
        'Bhaiya Yamuna Khadar ITO bridge ke neeche bahut saare log phanse hain, paani tez badh raha hai, jaldi boat bhejo please.',
      translation_hi:
        'भैया, यमुना खादर में आईटीओ ब्रिज के नीचे बहुत सारे लोग फँसे हैं, पानी तेज़ी से बढ़ रहा है, कृपया जल्दी नाव भेजें।',
      translation_en:
        'Many people are trapped near Yamuna Khadar under the ITO Bridge; water is rising fast, please send a rescue boat urgently.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'Hinglish',
      createdAt: minsAgo(7),
      status: 'new',
      coords: { lat: 28.6289, lng: 77.2464 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-903',
      referenceId: 'KH-9032',
      needType: 'medical',
      peopleCount: '1',
      specialCases: 'बुजुर्ग, सीने में तेज़ दर्द / 74-year-old, severe chest pain',
      location: 'साकेत मेट्रो स्टेशन के पास, ब्लॉक J / Block J near Saket Metro',
      urgencyScore: 5,
      originalTranscript:
        'My 74-year-old father is having severe chest pain and sweating heavily in Block J near Saket Metro Station. We urgently need an ambulance.',
      translation_hi:
        'मेरे 74 वर्षीय पिताजी को साकेत मेट्रो स्टेशन के पास ब्लॉक J में सीने में तेज़ दर्द हो रहा है और बहुत पसीना आ रहा है। हमें तुरंत एम्बुलेंस चाहिए।',
      translation_en:
        'My 74-year-old father is having severe chest pain and sweating heavily in Block J near Saket Metro Station. We urgently need an ambulance.',
      detectedLanguageCode: 'en-IN',
      detectedLanguageName: 'English',
      createdAt: minsAgo(9),
      status: 'dispatched',
      coords: { lat: 28.5245, lng: 77.2066 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-904',
      referenceId: 'KH-9045',
      needType: 'rescue',
      peopleCount: '4',
      specialCases: '1 घायल बच्चा / 1 injured child trapped',
      location: 'जहांगीरपुरी ब्लॉक C, उत्तरी दिल्ली / Jahangirpuri Block C',
      urgencyScore: 5,
      originalTranscript:
        'तेज़ बारिश से जहांगीरपुरी सी ब्लॉक में मकान की दीवार गिर गई है, चार लोग अंदर फँसे हैं और एक बच्चे को चोट लगी है।',
      translation_hi:
        'तेज़ बारिश से जहांगीरपुरी सी ब्लॉक में मकान की दीवार गिर गई है, चार लोग अंदर फँसे हैं और एक बच्चे को चोट लगी है।',
      translation_en:
        'A house wall has collapsed in Jahangirpuri C Block due to heavy rain; four people are trapped inside and one child is injured.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'हिंदी · Hindi',
      createdAt: minsAgo(12),
      status: 'new',
      coords: { lat: 28.7297, lng: 77.1636 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-905',
      referenceId: 'KH-9051',
      needType: 'medical',
      peopleCount: '2',
      specialCases: 'गर्भवती महिला / Pregnant woman in labor',
      location: 'सीलमपुर मुख्य बाज़ार, शाहदरा / Seelampur Main Market, Shahdara',
      urgencyScore: 4,
      originalTranscript:
        'Seelampur main market ke paas meri wife ko labor pain start ho gaya hai, road par paani bhara hai, koi gaadi nahi mil rahi.',
      translation_hi:
        'सीलमपुर मुख्य बाज़ार के पास मेरी पत्नी को प्रसव पीड़ा शुरू हो गई है, सड़क पर पानी भरा है और कोई गाड़ी नहीं मिल रही है।',
      translation_en:
        'Near Seelampur Main Market my wife has gone into labor; the road is flooded and no vehicle is available.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'Hinglish',
      createdAt: minsAgo(16),
      status: 'dispatched',
      coords: { lat: 28.6708, lng: 77.2673 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-906',
      referenceId: 'KH-9067',
      needType: 'police',
      peopleCount: '3',
      specialCases: 'बुजुर्ग दंपति / Elderly couple at home',
      location: 'करोल बाग, अजमल खान रोड / Ajmal Khan Road, Karol Bagh',
      urgencyScore: 4,
      originalTranscript:
        'Power is out near Ajmal Khan Road Karol Bagh and two unknown men are trying to force open our ground-floor gate. Elderly parents are inside, please send police.',
      translation_hi:
        'करोल बाग में अजमल खान रोड के पास बिजली गुल है और दो अज्ञात लोग हमारे ग्राउंड-फ्लोर का गेट तोड़ने की कोशिश कर रहे हैं। अंदर बुजुर्ग माता-पिता हैं, कृपया पुलिस भेजें।',
      translation_en:
        'Power is out near Ajmal Khan Road Karol Bagh and two unknown men are trying to force open our ground-floor gate. Elderly parents are inside, please send police.',
      detectedLanguageCode: 'en-IN',
      detectedLanguageName: 'English',
      createdAt: minsAgo(19),
      status: 'new',
      coords: { lat: 28.6519, lng: 77.1909 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-907',
      referenceId: 'KH-9073',
      needType: 'medical',
      peopleCount: '1',
      specialCases: 'पैर में गहरा घाव और खून बह रहा / Deep leg wound, heavy bleeding',
      location: 'ओखला फेज़ 2, इंडस्ट्रियल एरिया / Okhla Phase 2 Industrial Area',
      urgencyScore: 4,
      originalTranscript:
        'ओखला फेज़ दो में हमारे एक साथी के पैर में लोहे की चादर से गहरा कट लग गया है, खून नहीं रुक रहा, तुरंत एम्बुलेंस भेज दीजिए।',
      translation_hi:
        'ओखला फेज़ दो में हमारे एक साथी के पैर में लोहे की चादर से गहरा कट लग गया है, खून नहीं रुक रहा, तुरंत एम्बुलेंस भेज दीजिए।',
      translation_en:
        'In Okhla Phase 2, one of our coworkers suffered a deep cut on his leg from a metal sheet and the bleeding will not stop; please send an ambulance immediately.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'हिंदी · Hindi',
      createdAt: minsAgo(24),
      status: 'new',
      coords: { lat: 28.5355, lng: 77.2732 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-908',
      referenceId: 'KH-9089',
      needType: 'police',
      peopleCount: '1',
      specialCases: '6 साल का बच्चा लापता / Missing 6-year-old child',
      location: 'द्वारका सेक्टर 12, सिटी सेंटर पार्क / Dwarka Sector 12 Park',
      urgencyScore: 4,
      originalTranscript:
        'Dwarka Sector 12 park ke paas bheed mein mera 6 saal ka beta kho gaya hai, blue t-shirt pehni hai, please police help chahiye.',
      translation_hi:
        'द्वारका सेक्टर 12 पार्क के पास भीड़ में मेरा 6 साल का बेटा खो गया है, उसने नीली टी-शर्ट पहनी है, कृपया पुलिस सहायता भेजें।',
      translation_en:
        'My 6-year-old son got lost in the crowd near Dwarka Sector 12 park; he is wearing a blue t-shirt, please send police help.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'Hinglish',
      createdAt: minsAgo(28),
      status: 'dispatched',
      coords: { lat: 28.5921, lng: 77.046 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-909',
      referenceId: 'KH-9094',
      needType: 'shelter',
      peopleCount: '8',
      specialCases: '3 बुजुर्ग / 3 elderly family members',
      location: 'रोहिणी सेक्टर 16, सरकारी स्कूल के पास / Rohini Sector 16',
      urgencyScore: 3,
      originalTranscript:
        'रोहिणी सेक्टर सोलह में हमारे घर के निचले हिस्से में पानी भर गया है, आठ लोग हैं जिनमें तीन बुजुर्ग हैं, रात के लिए सुरक्षित आश्रय चाहिए।',
      translation_hi:
        'रोहिणी सेक्टर सोलह में हमारे घर के निचले हिस्से में पानी भर गया है, आठ लोग हैं जिनमें तीन बुजुर्ग हैं, रात के लिए सुरक्षित आश्रय चाहिए।',
      translation_en:
        'The ground floor of our house in Rohini Sector 16 is flooded; there are eight of us including three elderly family members, and we need safe shelter for the night.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'हिंदी · Hindi',
      createdAt: minsAgo(35),
      status: 'new',
      coords: { lat: 28.7383, lng: 77.1185 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-910',
      referenceId: 'KH-9106',
      needType: 'water',
      peopleCount: MANY_PEOPLE_LABEL,
      specialCases: 'शिशु और बच्चे / Infants and young children in camp',
      location: 'मयूर विहार फेज़ 1, रिलीफ कैंप / Mayur Vihar Phase 1 Relief Camp',
      urgencyScore: 3,
      originalTranscript:
        'So many people are staying at the Mayur Vihar Phase 1 relief camp and we have completely run out of clean drinking water, especially for small babies.',
      translation_hi:
        'मयूर विहार फेज़ 1 के राहत शिविर में बहुत सारे लोग ठहरे हुए हैं और हमारे पास साफ पीने का पानी पूरी तरह खत्म हो गया है, खासकर छोटे बच्चों के लिए।',
      translation_en:
        'So many people are staying at the Mayur Vihar Phase 1 relief camp and we have completely run out of clean drinking water, especially for small babies.',
      detectedLanguageCode: 'en-IN',
      detectedLanguageName: 'English',
      createdAt: minsAgo(41),
      status: 'new',
      coords: { lat: 28.6096, lng: 77.2951 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-911',
      referenceId: 'KH-9112',
      needType: 'food',
      peopleCount: '12',
      specialCases: 'छोटे बच्चों के लिए दूध चाहिए / Need baby milk and food packets',
      location: 'जनकपुरी सी-ब्लॉक बस डिपो / Janakpuri C-Block Bus Depot',
      urgencyScore: 3,
      originalTranscript:
        'Janakpuri C block bus depot ke paas 12 mazdoor aur unke bacche subah se ruke hain, khana aur chhote bacchon ke liye doodh chahiye.',
      translation_hi:
        'जनकपुरी सी-ब्लॉक बस डिपो के पास 12 मज़दूर और उनके बच्चे सुबह से रुके हैं, खाना और छोटे बच्चों के लिए दूध चाहिए।',
      translation_en:
        'Twelve workers and their children have been stranded near Janakpuri C-Block bus depot since morning; they need food and milk for small children.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'Hinglish',
      createdAt: minsAgo(48),
      status: 'new',
      coords: { lat: 28.6219, lng: 77.0878 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-912',
      referenceId: 'KH-9125',
      needType: 'shelter',
      peopleCount: '15',
      specialCases: 'महिलाएं और बच्चे / Women and children needing dry blankets',
      location: 'सिविल लाइंस, मजनू का टीला / Majnu ka Tila, Civil Lines',
      urgencyScore: 3,
      originalTranscript:
        'मजनू का टीला सिविल लाइंस के पास पंद्रह लोग सड़क किनारे बैठे हैं, घर भीग गए हैं, तिरपाल, कंबल और रुकने की जगह चाहिए।',
      translation_hi:
        'मजनू का टीला सिविल लाइंस के पास पंद्रह लोग सड़क किनारे बैठे हैं, घर भीग गए हैं, तिरपाल, कंबल और रुकने की जगह चाहिए।',
      translation_en:
        'Fifteen people are sitting by the roadside near Majnu ka Tila, Civil Lines, because their homes are soaked; they need tarpaulins, blankets, and shelter.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'हिंदी · Hindi',
      createdAt: minsAgo(55),
      status: 'dispatched',
      coords: { lat: 28.6989, lng: 77.2279 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-913',
      referenceId: 'KH-9138',
      needType: 'water',
      peopleCount: '5',
      specialCases: 'बुजुर्ग निवासी / Elderly residents on 3rd floor',
      location: 'वसंत कुंज, सेक्टर B पॉकेट 4 / Vasant Kunj Sector B',
      urgencyScore: 2,
      originalTranscript:
        'Five elderly residents in Vasant Kunj Sector B Pocket 4 have had no drinking water supply since yesterday evening due to a broken main pipe.',
      translation_hi:
        'वसंत कुंज सेक्टर B पॉकेट 4 में पाँच बुजुर्ग निवासियों को मुख्य पाइप टूटने के कारण कल शाम से पीने का पानी नहीं मिल रहा है।',
      translation_en:
        'Five elderly residents in Vasant Kunj Sector B Pocket 4 have had no drinking water supply since yesterday evening due to a broken main pipe.',
      detectedLanguageCode: 'en-IN',
      detectedLanguageName: 'English',
      createdAt: minsAgo(64),
      status: 'new',
      coords: { lat: 28.5205, lng: 77.1573 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-914',
      referenceId: 'KH-9141',
      needType: 'food',
      peopleCount: '7',
      specialCases: 'कोई विशेष मामला नहीं / None mentioned',
      location: 'नजफगढ़ मुख्य बाज़ार के पास / Near Najafgarh Main Bazaar',
      urgencyScore: 2,
      originalTranscript:
        'Najafgarh main bazaar ki pichli gali mein paani bharne se dukaanein band hain, saat logon ke liye sukha rashan aur khana chahiye.',
      translation_hi:
        'नजफगढ़ मुख्य बाज़ार की पिछली गली में पानी भरने से दुकानें बंद हैं, सात लोगों के लिए सूखा राशन और खाना चाहिए।',
      translation_en:
        'Shops in the lane behind Najafgarh Main Bazaar are closed due to waterlogging; seven people need dry rations and food.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'Hinglish',
      createdAt: minsAgo(75),
      status: 'new',
      coords: { lat: 28.6092, lng: 76.9798 },
      isDemo: true,
    },
    {
      id: 'DEMO-KH-915',
      referenceId: 'KH-9153',
      needType: 'shelter',
      peopleCount: '3',
      specialCases: 'ट्रेन रद्द होने से फंसे यात्री / Stranded railway passengers',
      location: 'पहाड़गंज, नई दिल्ली रेलवे स्टेशन के पास / Paharganj near New Delhi Station',
      urgencyScore: 1,
      originalTranscript:
        'हम तीन यात्री नई दिल्ली रेलवे स्टेशन पहाड़गंज की तरफ रुके हैं, हमारी ट्रेन रद्द हो गई है, पास में किसी रैन बसेरे की जानकारी चाहिए।',
      translation_hi:
        'हम तीन यात्री नई दिल्ली रेलवे स्टेशन पहाड़गंज की तरफ रुके हैं, हमारी ट्रेन रद्द हो गई है, पास में किसी रैन बसेरे की जानकारी चाहिए।',
      translation_en:
        'Three of us are stranded railway passengers on the Paharganj side of New Delhi Railway Station because our train was cancelled; we need information on a nearby night shelter.',
      detectedLanguageCode: 'hi-IN',
      detectedLanguageName: 'हिंदी · Hindi',
      createdAt: minsAgo(90),
      status: 'resolved',
      coords: { lat: 28.6419, lng: 77.2145 },
      isDemo: true,
    },
  ];
}
