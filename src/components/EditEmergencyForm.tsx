import { FormEvent, useState } from 'react';
import { Check, LocateFixed, Minus, Plus, X } from 'lucide-react';
import {
  EmergencyReport,
  LOCATION_PLEASE_CONFIRM_LABEL,
  NEED_CATEGORY_LIST,
  NeedType,
  QUICK_SPECIAL_CASES,
  URGENCY_LEVELS,
  buildEnglishSummaryFromReport,
  buildSpokenSummaryFromReport,
} from '../types/emergency';
import { formatBilingual, getCallerUiStrings } from '../data/callerTranslations';
import { buildNaturalSpeechSummary } from '../utils/speechFormatter';
import { NeedIcon } from './EmergencyCard';

interface EditEmergencyFormProps {
  report: EmergencyReport;
  onSave: (updated: EmergencyReport) => void;
  onCancel: () => void;
}

export function EditEmergencyForm({ report, onSave, onCancel }: EditEmergencyFormProps) {
  const [needType, setNeedType] = useState<NeedType>(report.needType);
  const [peopleCount, setPeopleCount] = useState(report.peopleCount);
  const [specialCases, setSpecialCases] = useState(report.specialCases);
  const [location, setLocation] = useState(
    report.locationNeedsConfirmation || report.location === LOCATION_PLEASE_CONFIRM_LABEL
      ? ''
      : report.location,
  );
  const [urgencyScore, setUrgencyScore] = useState(report.urgencyScore);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const { local, en, isEnglish } = getCallerUiStrings(report.detectedLanguageCode);
  const localExample =
    report.callerLocationExample && report.callerLocationExample.trim()
      ? report.callerLocationExample.trim()
      : local.locationExample;

  const adjustPeopleCount = (delta: number) => {
    const parsed = parseInt(peopleCount, 10);
    const current = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
    const next = Math.max(1, current + delta);
    setPeopleCount(String(next));
  };

  const toggleSpecialCase = (presetValue: string) => {
    const isDefaultNone =
      specialCases.includes('कोई विशेष') || specialCases.toLowerCase().includes('none');
    if (isDefaultNone || !specialCases.trim()) {
      setSpecialCases(presetValue);
      return;
    }
    if (specialCases.includes(presetValue)) {
      const cleaned = specialCases
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part && part !== presetValue)
        .join(', ');
      setSpecialCases(cleaned || 'कोई विशेष मामला नहीं / None mentioned');
    } else {
      setSpecialCases(`${specialCases}, ${presetValue}`);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS उपलब्ध नहीं है / GPS not available');
      return;
    }
    setGpsStatus('स्थान खोज रहे हैं... / Finding GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = `GPS: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
        setLocation((prev) => {
          const isMissing =
            !prev.trim() ||
            prev.includes('स्थान नहीं बताया') ||
            prev.toLowerCase().includes('not mentioned') ||
            prev === LOCATION_PLEASE_CONFIRM_LABEL;
          return isMissing ? coords : `${prev} (${coords})`;
        });
        setGpsStatus('GPS स्थान जोड़ा गया / GPS added');
      },
      () => {
        setGpsStatus('GPS अनुमति नहीं मिली / Could not access GPS');
      },
      { timeout: 8000 },
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedLocation = location.trim();
    const hasLocation =
      Boolean(trimmedLocation) &&
      trimmedLocation !== LOCATION_PLEASE_CONFIRM_LABEL &&
      !trimmedLocation.includes('स्थान नहीं बताया') &&
      !trimmedLocation.toLowerCase().includes('not mentioned');

    const cleanedReport: EmergencyReport = {
      ...report,
      needType,
      peopleCount: peopleCount.trim() || '1',
      specialCases: specialCases.trim() || 'कोई विशेष मामला नहीं / None mentioned',
      location: hasLocation ? trimmedLocation : LOCATION_PLEASE_CONFIRM_LABEL,
      isLocationClear: hasLocation,
      locationNeedsConfirmation: !hasLocation,
      urgencyScore,
      spokenSummary: '',
      englishSummary: '',
    };
    cleanedReport.spokenSummary = buildSpokenSummaryFromReport(cleanedReport);
    cleanedReport.speechSummary = buildNaturalSpeechSummary(cleanedReport);
    cleanedReport.englishSummary = buildEnglishSummaryFromReport(cleanedReport);
    onSave(cleanedReport);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full bg-white border-2 border-[#0A0A0A] rounded-3xl overflow-hidden shadow-sm"
    >
      <div className="px-5 py-5 sm:px-7 bg-[#0A0A0A] text-white flex items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold">
            जानकारी बदलें / Edit Details
          </h2>
          <p className="text-base text-neutral-300 mt-0.5">
            सही विकल्प चुनें या लिखें / Tap to update any field
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel editing"
          className="min-h-[48px] min-w-[48px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
        >
          <X className="w-6 h-6" />
        </button>
      </div>

      <div className="p-5 sm:p-7 space-y-7">
        {/* 1. Need Type */}
        <div>
          <label className="block text-lg font-extrabold text-[#0A0A0A] mb-3">
            1. {formatBilingual(local.typeOfNeed, en.typeOfNeed, isEnglish)}
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {NEED_CATEGORY_LIST.map((cat) => {
              const selected = needType === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setNeedType(cat.id)}
                  className={`min-h-[72px] p-3.5 rounded-2xl border-2 text-left flex flex-col justify-center gap-1 transition-colors cursor-pointer ${
                    selected
                      ? `${cat.accentBg} text-white border-[#0A0A0A]`
                      : 'bg-white text-[#0A0A0A] border-neutral-400 hover:border-[#0A0A0A]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <NeedIcon needType={cat.id} className="w-5 h-5 shrink-0" />
                    <span className="text-lg font-extrabold leading-tight">{cat.hindi}</span>
                  </div>
                  <span
                    className={`text-sm font-bold ${selected ? 'text-white/90' : 'text-[#334155]'}`}
                  >
                    {cat.english}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Number of People */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <label
              htmlFor="people-count-input"
              className="text-lg font-extrabold text-[#0A0A0A]"
            >
              2. {formatBilingual(local.numberOfPeopleLabel, en.numberOfPeopleLabel, isEnglish)}
            </label>
            <button
              type="button"
              onClick={() => setPeopleCount('कई / Many (exact number unknown)')}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border-2 text-sm font-bold cursor-pointer transition-colors ${
                peopleCount === 'कई / Many (exact number unknown)'
                  ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                  : 'bg-[#F5F5F2] text-[#0A0A0A] border-neutral-400 hover:border-[#0A0A0A]'
              }`}
            >
              कई / Many
            </button>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => adjustPeopleCount(-1)}
              aria-label="Decrease people count"
              className="min-h-[56px] min-w-[56px] rounded-2xl border-2 border-[#0A0A0A] bg-[#F5F5F2] hover:bg-neutral-200 flex items-center justify-center cursor-pointer"
            >
              <Minus className="w-6 h-6" />
            </button>
            <input
              id="people-count-input"
              type="text"
              value={peopleCount}
              onChange={(e) => setPeopleCount(e.target.value)}
              className="min-h-[56px] flex-1 px-4 py-3 rounded-2xl border-2 border-[#0A0A0A] bg-white text-xl font-extrabold text-[#0A0A0A] tabular-nums"
              placeholder="e.g. 4"
            />
            <button
              type="button"
              onClick={() => adjustPeopleCount(1)}
              aria-label="Increase people count"
              className="min-h-[56px] min-w-[56px] rounded-2xl border-2 border-[#0A0A0A] bg-[#F5F5F2] hover:bg-neutral-200 flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* 3. Special Cases */}
        <div>
          <label
            htmlFor="special-cases-input"
            className="block text-lg font-extrabold text-[#0A0A0A] mb-2"
          >
            3. {formatBilingual(local.specialCasesLabel, en.specialCasesLabel, isEnglish)}
          </label>
          <div className="flex flex-wrap gap-2 mb-3">
            {QUICK_SPECIAL_CASES.map((item) => {
              const active = specialCases.includes(item.value);
              return (
                <button
                  key={item.english}
                  type="button"
                  onClick={() => toggleSpecialCase(item.value)}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl border-2 text-sm sm:text-base font-bold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                      : 'bg-[#F5F5F2] text-[#0A0A0A] border-neutral-400 hover:border-[#0A0A0A]'
                  }`}
                >
                  {item.hindi} / {item.english}
                </button>
              );
            })}
          </div>
          <input
            id="special-cases-input"
            type="text"
            value={specialCases}
            onChange={(e) => setSpecialCases(e.target.value)}
            className="min-h-[56px] w-full px-4 py-3 rounded-2xl border-2 border-[#0A0A0A] bg-white text-lg font-bold text-[#0A0A0A]"
            placeholder="बच्चे, बुजुर्ग, घायल... / Children, elderly, injured..."
          />
        </div>

        {/* 4. Location */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <label
              htmlFor="location-input"
              className="text-lg font-extrabold text-[#0A0A0A]"
            >
              4. {formatBilingual(local.locationLabel, en.locationLabel, isEnglish)}
            </label>
            <button
              type="button"
              onClick={handleUseGps}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border-2 border-[#0A0A0A] bg-[#F5F5F2] hover:bg-neutral-200 text-sm font-bold text-[#0A0A0A] flex items-center gap-1.5 cursor-pointer"
            >
              <LocateFixed className="w-4 h-4" aria-hidden="true" />
              <span>GPS जोड़ें / Add GPS</span>
            </button>
          </div>
          <textarea
            id="location-input"
            rows={2}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="w-full px-4 py-3 rounded-2xl border-2 border-[#0A0A0A] bg-white text-lg font-bold text-[#0A0A0A]"
            placeholder={formatBilingual(localExample, en.locationExample, isEnglish)}
          />
          {gpsStatus && (
            <p className="text-sm font-bold text-[#334155] mt-1.5">{gpsStatus}</p>
          )}
        </div>

        {/* 5. Urgency Score */}
        <div>
          <label className="block text-lg font-extrabold text-[#0A0A0A] mb-3">
            5. {formatBilingual(local.urgencyScoreLabel, en.urgencyScoreLabel, isEnglish)} (1–5)
          </label>
          <div className="grid grid-cols-5 gap-2 sm:gap-3">
            {[1, 2, 3, 4, 5].map((score) => {
              const meta = URGENCY_LEVELS[score];
              const selected = urgencyScore === score;
              return (
                <button
                  key={score}
                  type="button"
                  onClick={() => setUrgencyScore(score)}
                  className={`min-h-[68px] py-2 px-1 rounded-2xl border-2 flex flex-col items-center justify-center cursor-pointer transition-colors ${
                    selected
                      ? `${meta.barColor} text-white border-[#0A0A0A]`
                      : 'bg-white text-[#0A0A0A] border-neutral-400 hover:border-[#0A0A0A]'
                  }`}
                >
                  <span className="text-2xl font-extrabold tabular-nums">{score}</span>
                  <span className="text-xs font-bold leading-tight text-center mt-0.5">
                    {meta.english}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-base font-bold text-[#334155] mt-2">
            चुना गया स्तर / Selected: {urgencyScore} / 5 — {URGENCY_LEVELS[urgencyScore].hindi} (
            {URGENCY_LEVELS[urgencyScore].english})
          </p>
        </div>

        {/* Save / Cancel */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
          <button
            type="submit"
            className="min-h-[64px] w-full px-6 py-4 rounded-2xl bg-[#15803D] hover:bg-[#166534] text-white font-extrabold text-xl flex items-center justify-center gap-2.5 border-2 border-[#0A0A0A] cursor-pointer active:scale-[0.98] transition-transform"
          >
            <Check className="w-6 h-6 stroke-[3]" aria-hidden="true" />
            <span>सेव करें और सुनें / Save & Read</span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="min-h-[64px] w-full px-6 py-4 rounded-2xl bg-white hover:bg-neutral-100 text-[#0A0A0A] font-extrabold text-xl flex items-center justify-center gap-2 border-2 border-[#0A0A0A] cursor-pointer active:scale-[0.98] transition-transform"
          >
            <span>रद्द करें / Cancel</span>
          </button>
        </div>
      </div>
    </form>
  );
}
