import { DelhiCoords, NeedType } from '../types/emergency';

/**
 * Approximate sample data for demo.
 * Coordinates and facility details are approximate sample locations for Delhi and Bengaluru
 * emergency routing demonstration without external map/routing APIs.
 */
export const FACILITIES_DATA_DISCLAIMER =
  'Approximate sample data for demo / डेमो के लिए अनुमानित नमूना डेटा';

export type FacilityType = 'hospital' | 'police' | 'fire';
export type FacilityCity = 'Delhi' | 'Bengaluru';

export interface EmergencyFacility {
  id: string;
  name: string;
  type: FacilityType;
  city: FacilityCity;
  area: string;
  phone: string;
  lat: number;
  lng: number;
  isApproximateSampleData: true;
}

export interface NearestFacilityResult {
  facility: EmergencyFacility;
  distanceKm: number;
}

export interface NearestHelpRouting {
  hospital: NearestFacilityResult;
  police: NearestFacilityResult;
  fire: NearestFacilityResult;
  primaryType: FacilityType;
  primary: NearestFacilityResult;
}

export const EMERGENCY_FACILITIES: EmergencyFacility[] = [
  // =========================================================================
  // DELHI — 15 major facilities (approximate sample data for demo)
  // =========================================================================
  // Hospitals (6)
  {
    id: 'del-hosp-aiims',
    name: 'AIIMS Delhi',
    type: 'hospital',
    city: 'Delhi',
    area: 'Ansari Nagar, South Delhi',
    phone: '108',
    lat: 28.5672,
    lng: 77.21,
    isApproximateSampleData: true,
  },
  {
    id: 'del-hosp-safdarjung',
    name: 'Safdarjung Hospital',
    type: 'hospital',
    city: 'Delhi',
    area: 'Ring Road, South Delhi',
    phone: '108',
    lat: 28.568,
    lng: 77.2063,
    isApproximateSampleData: true,
  },
  {
    id: 'del-hosp-rml',
    name: 'Dr. RML Hospital',
    type: 'hospital',
    city: 'Delhi',
    area: 'Connaught Place, Central Delhi',
    phone: '108',
    lat: 28.6258,
    lng: 77.2016,
    isApproximateSampleData: true,
  },
  {
    id: 'del-hosp-lnjp',
    name: 'LNJP Hospital',
    type: 'hospital',
    city: 'Delhi',
    area: 'Delhi Gate / ITO, Central Delhi',
    phone: '108',
    lat: 28.6383,
    lng: 77.2386,
    isApproximateSampleData: true,
  },
  {
    id: 'del-hosp-gtb',
    name: 'GTB Hospital',
    type: 'hospital',
    city: 'Delhi',
    area: 'Dilshad Garden, East Delhi',
    phone: '108',
    lat: 28.6841,
    lng: 77.3095,
    isApproximateSampleData: true,
  },
  {
    id: 'del-hosp-ddu',
    name: 'DDU Hospital',
    type: 'hospital',
    city: 'Delhi',
    area: 'Hari Nagar, West Delhi',
    phone: '108',
    lat: 28.6281,
    lng: 77.1122,
    isApproximateSampleData: true,
  },
  // Police Stations (5)
  {
    id: 'del-pol-cp',
    name: 'Connaught Place Police Station',
    type: 'police',
    city: 'Delhi',
    area: 'Connaught Place, Central Delhi',
    phone: '100',
    lat: 28.6315,
    lng: 77.2167,
    isApproximateSampleData: true,
  },
  {
    id: 'del-pol-laxminagar',
    name: 'Laxmi Nagar Police Station',
    type: 'police',
    city: 'Delhi',
    area: 'Laxmi Nagar, East Delhi',
    phone: '100',
    lat: 28.6345,
    lng: 77.2775,
    isApproximateSampleData: true,
  },
  {
    id: 'del-pol-saket',
    name: 'Saket Police Station',
    type: 'police',
    city: 'Delhi',
    area: 'Saket, South Delhi',
    phone: '100',
    lat: 28.5222,
    lng: 77.2102,
    isApproximateSampleData: true,
  },
  {
    id: 'del-pol-dwarka',
    name: 'Dwarka Sector 23 Police Station',
    type: 'police',
    city: 'Delhi',
    area: 'Dwarka, South-West Delhi',
    phone: '100',
    lat: 28.5715,
    lng: 77.054,
    isApproximateSampleData: true,
  },
  {
    id: 'del-pol-rohini',
    name: 'Rohini North Police Station',
    type: 'police',
    city: 'Delhi',
    area: 'Rohini, North-West Delhi',
    phone: '100',
    lat: 28.7165,
    lng: 77.1155,
    isApproximateSampleData: true,
  },
  // Fire Stations (4)
  {
    id: 'del-fire-cp',
    name: 'Connaught Place Fire Station (DFS HQ)',
    type: 'fire',
    city: 'Delhi',
    area: 'Connaught Place, Central Delhi',
    phone: '101',
    lat: 28.6341,
    lng: 77.2219,
    isApproximateSampleData: true,
  },
  {
    id: 'del-fire-geetacolony',
    name: 'Geeta Colony / Laxmi Nagar Fire Station',
    type: 'fire',
    city: 'Delhi',
    area: 'Geeta Colony, East Delhi',
    phone: '101',
    lat: 28.6512,
    lng: 77.2748,
    isApproximateSampleData: true,
  },
  {
    id: 'del-fire-nehruplace',
    name: 'Nehru Place Fire Station',
    type: 'fire',
    city: 'Delhi',
    area: 'Nehru Place, South Delhi',
    phone: '101',
    lat: 28.5495,
    lng: 77.2518,
    isApproximateSampleData: true,
  },
  {
    id: 'del-fire-janakpuri',
    name: 'Janakpuri Fire Station',
    type: 'fire',
    city: 'Delhi',
    area: 'Janakpuri, West Delhi',
    phone: '101',
    lat: 28.6285,
    lng: 77.0825,
    isApproximateSampleData: true,
  },

  // =========================================================================
  // BENGALURU — 15 major facilities (approximate sample data for demo)
  // =========================================================================
  // Hospitals (6)
  {
    id: 'blr-hosp-victoria',
    name: 'Victoria Hospital',
    type: 'hospital',
    city: 'Bengaluru',
    area: 'KR Market, Central Bengaluru',
    phone: '108',
    lat: 12.9636,
    lng: 77.5739,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-hosp-bowring',
    name: 'Bowring & Lady Curzon Hospital',
    type: 'hospital',
    city: 'Bengaluru',
    area: 'Shivajinagar',
    phone: '108',
    lat: 12.9822,
    lng: 77.6042,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-hosp-stjohns',
    name: "St. John's Medical College Hospital",
    type: 'hospital',
    city: 'Bengaluru',
    area: 'Koramangala',
    phone: '108',
    lat: 12.9297,
    lng: 77.6203,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-hosp-nimhans',
    name: 'NIMHANS Hospital',
    type: 'hospital',
    city: 'Bengaluru',
    area: 'Hosur Road / Lakkasandra',
    phone: '108',
    lat: 12.9401,
    lng: 77.5968,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-hosp-narayana',
    name: 'Narayana Health City',
    type: 'hospital',
    city: 'Bengaluru',
    area: 'Electronic City / Bommasandra',
    phone: '108',
    lat: 12.8124,
    lng: 77.6947,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-hosp-manipal-wf',
    name: 'Manipal Hospital Whitefield',
    type: 'hospital',
    city: 'Bengaluru',
    area: 'Whitefield',
    phone: '108',
    lat: 12.9585,
    lng: 77.7286,
    isApproximateSampleData: true,
  },
  // Police Stations (5)
  {
    id: 'blr-pol-koramangala',
    name: 'Koramangala Police Station',
    type: 'police',
    city: 'Bengaluru',
    area: 'Koramangala',
    phone: '100',
    lat: 12.9345,
    lng: 77.6264,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-pol-ecity',
    name: 'Electronic City Police Station',
    type: 'police',
    city: 'Bengaluru',
    area: 'Electronic City',
    phone: '100',
    lat: 12.8452,
    lng: 77.6632,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-pol-indiranagar',
    name: 'Indiranagar Police Station',
    type: 'police',
    city: 'Bengaluru',
    area: 'Indiranagar',
    phone: '100',
    lat: 12.9788,
    lng: 77.6416,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-pol-whitefield',
    name: 'Whitefield Police Station',
    type: 'police',
    city: 'Bengaluru',
    area: 'Whitefield',
    phone: '100',
    lat: 12.9692,
    lng: 77.7495,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-pol-jayanagar',
    name: 'Jayanagar Police Station',
    type: 'police',
    city: 'Bengaluru',
    area: 'Jayanagar',
    phone: '100',
    lat: 12.9296,
    lng: 77.5835,
    isApproximateSampleData: true,
  },
  // Fire Stations (4)
  {
    id: 'blr-fire-highgrounds',
    name: 'High Grounds Fire Station',
    type: 'fire',
    city: 'Bengaluru',
    area: 'Central Bengaluru / MG Road',
    phone: '101',
    lat: 12.9866,
    lng: 77.5877,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-fire-sarjapur',
    name: 'Sarjapur Road / HSR Fire Station',
    type: 'fire',
    city: 'Bengaluru',
    area: 'HSR Layout / Bellandur',
    phone: '101',
    lat: 12.9154,
    lng: 77.665,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-fire-ecity',
    name: 'Electronic City Fire Station',
    type: 'fire',
    city: 'Bengaluru',
    area: 'Electronic City',
    phone: '101',
    lat: 12.8415,
    lng: 77.658,
    isApproximateSampleData: true,
  },
  {
    id: 'blr-fire-jayanagar',
    name: 'Jayanagar / Banashankari Fire Station',
    type: 'fire',
    city: 'Bengaluru',
    area: 'Jayanagar / South Bengaluru',
    phone: '101',
    lat: 12.9235,
    lng: 77.5655,
    isApproximateSampleData: true,
  },
];

/**
 * Straight-line distance in kilometres using the Haversine formula.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const EARTH_RADIUS_KM = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function formatDistanceKm(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return '0';
  if (distanceKm < 100) {
    return distanceKm.toFixed(1);
  }
  return String(Math.round(distanceKm));
}

const FIRE_PATTERNS = [
  /\b(fire|burning|flames?|smoke|blast|cylinder|explosion|short\s*circuit|blaze)\b/i,
  /आग|जल\s*रह|धमाका|सिलेंडर|धुआं|धुआँ|தீ|ಬೆಂಕಿ|আগুন|మంట|అగ్ని/i,
];

const ACCIDENT_MEDICAL_PATTERNS = [
  /\b(accident|crash|collision|hit\s*and\s*run|bleeding|injured|injury|fracture|chest\s*pain|heart\s*attack|unconscious|ambulance|hospital|doctor|pregnant|labor|burn|wound)\b/i,
  /एक्सीडेंट|दुर्घटना|हादसा|टक्कर|घायल|खून|अस्पताल|एम्बुलेंस|चोट|விபத்து|ಅಪಘಾತ|দুর্ঘটনা|ప్రమాదం/i,
];

const CRIME_POLICE_PATTERNS = [
  /\b(crime|robbery|theft|thief|attack|assault|murder|weapon|knife|gun|harass|kidnap|missing|stolen|break-?in|intruder|police|violence|threat)\b/i,
  /चोरी|हमला|मारपीट|अपहरण|लापता|पुलिस|गुंडे|चाकू|लूट|காவல்|ಪೊಲೀಸ್|পুলিশ|పోలీసు/i,
];

export function getPrimaryFacilityType(context: {
  needType: NeedType;
  originalTranscript?: string;
  translation_hi?: string;
  translation_en?: string;
  specialCases?: string;
}): FacilityType {
  const combined = [
    context.originalTranscript ?? '',
    context.translation_en ?? '',
    context.translation_hi ?? '',
    context.specialCases ?? '',
  ].join(' ');

  if (FIRE_PATTERNS.some((rx) => rx.test(combined))) {
    return 'fire';
  }
  if (context.needType === 'medical') {
    return 'hospital';
  }
  if (context.needType === 'police') {
    return 'police';
  }
  if (ACCIDENT_MEDICAL_PATTERNS.some((rx) => rx.test(combined))) {
    return 'hospital';
  }
  if (CRIME_POLICE_PATTERNS.some((rx) => rx.test(combined))) {
    return 'police';
  }
  if (context.needType === 'rescue') {
    return 'fire';
  }
  return 'police';
}

function findClosestByType(coords: DelhiCoords, type: FacilityType): NearestFacilityResult {
  let best: NearestFacilityResult | null = null;
  for (const facility of EMERGENCY_FACILITIES) {
    if (facility.type !== type) continue;
    const distanceKm = haversineDistanceKm(coords.lat, coords.lng, facility.lat, facility.lng);
    if (!best || distanceKm < best.distanceKm) {
      best = { facility, distanceKm };
    }
  }
  // Safe fallback (dataset always contains facilities of every type)
  if (!best) {
    const fallback = EMERGENCY_FACILITIES[0];
    return {
      facility: fallback,
      distanceKm: haversineDistanceKm(coords.lat, coords.lng, fallback.lat, fallback.lng),
    };
  }
  return best;
}

export function findNearestHelp(
  coords: DelhiCoords,
  context: {
    needType: NeedType;
    originalTranscript?: string;
    translation_hi?: string;
    translation_en?: string;
    specialCases?: string;
  },
): NearestHelpRouting {
  const hospital = findClosestByType(coords, 'hospital');
  const police = findClosestByType(coords, 'police');
  const fire = findClosestByType(coords, 'fire');
  const primaryType = getPrimaryFacilityType(context);
  const primary = primaryType === 'hospital' ? hospital : primaryType === 'fire' ? fire : police;

  return {
    hospital,
    police,
    fire,
    primaryType,
    primary,
  };
}

export const FACILITY_TYPE_META: Record<
  FacilityType,
  {
    hindi: string;
    english: string;
    shortBadge: string;
    pinColor: string;
    pinBorder: string;
    pinBgClass: string;
  }
> = {
  hospital: {
    hindi: 'अस्पताल',
    english: 'Hospital',
    shortBadge: 'H',
    pinColor: '#0D9488',
    pinBorder: '#115E59',
    pinBgClass: 'bg-[#0D9488]',
  },
  police: {
    hindi: 'पुलिस थाना',
    english: 'Police',
    shortBadge: 'P',
    pinColor: '#1D4ED8',
    pinBorder: '#1E3A8A',
    pinBgClass: 'bg-[#1D4ED8]',
  },
  fire: {
    hindi: 'अग्निशमन केंद्र',
    english: 'Fire Station',
    shortBadge: 'F',
    pinColor: '#BE185D',
    pinBorder: '#831843',
    pinBgClass: 'bg-[#BE185D]',
  },
};
