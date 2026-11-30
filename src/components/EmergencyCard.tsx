import {
  AlertTriangle,
  Check,
  Droplets,
  Edit3,
  HeartPulse,
  Home,
  LifeBuoy,
  Loader2,
  MapPin,
  Mic,
  ShieldAlert,
  Users,
  Utensils,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatBilingual, getCallerUiStrings } from '../data/callerTranslations';
import {
  EmergencyReport,
  NEED_CATEGORIES,
  NeedType,
  URGENCY_LEVELS,
} from '../types/emergency';

interface EmergencyCardProps {
  report: EmergencyReport;
  isSpeaking: boolean;
  isLoadingSpeech?: boolean;
  ttsUnavailable?: boolean;
  onReplayAudio: () => void;
  onStopAudio: () => void;
  onConfirmYes: () => void;
  onEdit: () => void;
  onSpeakAgain: () => void;
}

export function NeedIcon({ needType, className }: { needType: NeedType; className?: string }) {
  switch (needType) {
    case 'rescue':
      return <LifeBuoy className={className} aria-hidden="true" />;
    case 'medical':
      return <HeartPulse className={className} aria-hidden="true" />;
    case 'food':
      return <Utensils className={className} aria-hidden="true" />;
    case 'water':
      return <Droplets className={className} aria-hidden="true" />;
    case 'shelter':
      return <Home className={className} aria-hidden="true" />;
    case 'police':
      return <ShieldAlert className={className} aria-hidden="true" />;
  }
}

export function EmergencyCard({
  report,
  isSpeaking,
  isLoadingSpeech = false,
  ttsUnavailable = false,
  onReplayAudio,
  onStopAudio,
  onConfirmYes,
  onEdit,
  onSpeakAgain,
}: EmergencyCardProps) {
  const category = NEED_CATEGORIES[report.needType];
  const urgency = URGENCY_LEVELS[report.urgencyScore] ?? URGENCY_LEVELS[3];
  const { local, en, isEnglish } = getCallerUiStrings(report.detectedLanguageCode);

  return (
    <section
      aria-label="Emergency Summary Card"
      className="w-full bg-white border-2 border-[#0A0A0A] rounded-3xl overflow-hidden shadow-sm"
    >
      {/* Category & Urgency Header */}
      <div className={`${category.accentBg} ${category.accentText} px-5 py-5 sm:px-7 sm:py-6`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-black/20 flex items-center justify-center shrink-0">
              <NeedIcon needType={report.needType} className="w-8 h-8 text-white" />
            </div>
            <div>
              <p className="text-sm sm:text-base font-bold opacity-90">
                {formatBilingual(local.typeOfNeed, en.typeOfNeed, isEnglish)}
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
                {category.hindi} · {category.english}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={isSpeaking || isLoadingSpeech ? onStopAudio : onReplayAudio}
            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-white text-[#0A0A0A] font-bold text-base flex items-center gap-2 hover:bg-neutral-100 active:scale-[0.98] transition-transform cursor-pointer whitespace-nowrap shrink-0"
          >
            {isLoadingSpeech ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                <span>{formatBilingual(local.loadingAudio, en.loadingAudio, isEnglish)}</span>
              </>
            ) : isSpeaking ? (
              <>
                <VolumeX className="w-5 h-5" aria-hidden="true" />
                <span>{formatBilingual(local.stopAudio, en.stopAudio, isEnglish)}</span>
              </>
            ) : (
              <>
                <Volume2 className="w-5 h-5" aria-hidden="true" />
                <span>{formatBilingual(local.replayAudio, en.replayAudio, isEnglish)}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Spoken Summary Strip (in user's detected language) */}
      <div className="px-5 py-5 sm:px-7 bg-[#F5F5F2] border-b-2 border-[#0A0A0A]">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#334155] mb-1.5">
          <span>{formatBilingual(local.spokenSummaryLabel, en.spokenSummaryLabel, isEnglish)}</span>
          <span aria-hidden="true">·</span>
          <span>{report.detectedLanguageName}</span>
        </div>
        <p className="text-xl sm:text-2xl font-extrabold text-[#0A0A0A] leading-snug">
          {report.spokenSummary}
        </p>
        {!isEnglish && (
          <p className="text-base font-medium text-[#334155] mt-1.5">{report.englishSummary}</p>
        )}
        {ttsUnavailable && !isSpeaking && !isLoadingSpeech && (
          <p
            role="status"
            className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3.5 py-2 rounded-xl bg-[#FEF08A] border border-[#0A0A0A] text-sm font-extrabold text-[#0A0A0A]"
          >
            <span>{en.voiceNotAvailable}</span>
            {!isEnglish && (
              <span className="text-[#334155] font-bold">· {local.voiceNotAvailable}</span>
            )}
          </p>
        )}
      </div>

      {/* Urgency Score Meter (1 to 5) */}
      <div className="px-5 py-5 sm:px-7 border-b border-neutral-300">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <span className="text-base sm:text-lg font-bold text-[#334155]">
            {formatBilingual(local.urgencyScoreLabel, en.urgencyScoreLabel, isEnglish)}
          </span>
          <span className={`text-xl sm:text-2xl font-extrabold tabular-nums ${urgency.textColor}`}>
            {urgency.score} / 5 — {urgency.hindi} ({urgency.english})
          </span>
        </div>
        <div
          className="grid grid-cols-5 gap-2"
          role="img"
          aria-label={`Urgency score ${urgency.score} out of 5, ${urgency.english}`}
        >
          {[1, 2, 3, 4, 5].map((level) => {
            const active = level <= urgency.score;
            return (
              <div
                key={level}
                className={`h-4 rounded-md border border-[#0A0A0A] transition-colors ${
                  active ? urgency.barColor : 'bg-neutral-200'
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* Structured Details Grid */}
      <div className="divide-y divide-neutral-300 sm:divide-y-0 sm:grid sm:grid-cols-2">
        {/* Number of People */}
        <div className="px-5 py-5 sm:px-7 sm:border-r sm:border-b border-neutral-300">
          <div className="flex items-center gap-2 text-[#334155] mb-1.5">
            <Users className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-base font-bold">
              {formatBilingual(local.numberOfPeopleLabel, en.numberOfPeopleLabel, isEnglish)}
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#0A0A0A] tabular-nums">
            {report.peopleCount}
          </p>
        </div>

        {/* Special Cases */}
        <div className="px-5 py-5 sm:px-7 sm:border-b border-neutral-300">
          <div className="flex items-center gap-2 text-[#334155] mb-1.5">
            <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-base font-bold">
              {formatBilingual(local.specialCasesLabel, en.specialCasesLabel, isEnglish)}
            </span>
          </div>
          <p className="text-xl sm:text-2xl font-extrabold text-[#0A0A0A] leading-snug">
            {report.specialCases}
          </p>
        </div>

        {/* Location (Full Width) */}
        <div
          className={`px-5 py-5 sm:px-7 sm:col-span-2 ${
            report.locationNeedsConfirmation
              ? 'bg-[#FEF08A] border-t-2 border-b-2 border-[#0A0A0A]'
              : ''
          }`}
        >
          <div className="flex items-center gap-2 text-[#0A0A0A] mb-1.5">
            <MapPin className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-base font-bold text-[#334155]">
              {formatBilingual(local.locationLabel, en.locationLabel, isEnglish)}
            </span>
          </div>
          {report.locationNeedsConfirmation ? (
            <div className="space-y-1">
              <p className="text-2xl sm:text-3xl font-extrabold text-[#0A0A0A] leading-snug">
                Location: please confirm
              </p>
              <p className="text-base sm:text-lg font-extrabold text-[#713F12]">
                {formatBilingual(
                  local.locationPleaseConfirmHint,
                  en.locationPleaseConfirmHint,
                  isEnglish,
                )}
              </p>
            </div>
          ) : (
            <p className="text-xl sm:text-2xl font-extrabold text-[#0A0A0A] leading-snug">
              {report.location}
            </p>
          )}
        </div>
      </div>

      {/* Original Transcript Reference */}
      <div className="px-5 py-4 sm:px-7 bg-neutral-100 border-t border-neutral-300">
        <p className="text-sm font-bold text-[#334155] mb-1">
          {formatBilingual(local.whatYouSaid, en.whatYouSaid, isEnglish)}
        </p>
        <p className="text-base sm:text-lg font-medium text-[#0A0A0A]">
          “{report.originalTranscript}”
        </p>
      </div>

      {/* Primary Action Bar: Yes & Edit */}
      <div className="p-5 sm:p-7 bg-white border-t-2 border-[#0A0A0A] space-y-3">
        <p className="text-lg sm:text-xl font-extrabold text-[#0A0A0A] text-center mb-3">
          {formatBilingual(local.isThisCorrect, en.isThisCorrect, isEnglish)}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={onConfirmYes}
            className="min-h-[64px] w-full px-6 py-4 rounded-2xl bg-[#15803D] hover:bg-[#166534] text-white font-extrabold text-xl sm:text-2xl flex items-center justify-center gap-3 active:scale-[0.98] transition-transform cursor-pointer border-2 border-[#0A0A0A]"
          >
            <Check className="w-7 h-7 stroke-[3]" aria-hidden="true" />
            <span>{formatBilingual(local.yesBtn, en.yesBtn, isEnglish)}</span>
          </button>

          <button
            type="button"
            onClick={onEdit}
            className="min-h-[64px] w-full px-6 py-4 rounded-2xl bg-white hover:bg-neutral-100 text-[#0A0A0A] font-extrabold text-xl sm:text-2xl flex items-center justify-center gap-3 active:scale-[0.98] transition-transform cursor-pointer border-2 border-[#0A0A0A]"
          >
            <Edit3 className="w-6 h-6 stroke-[2.5]" aria-hidden="true" />
            <span>{formatBilingual(local.editBtn, en.editBtn, isEnglish)}</span>
          </button>
        </div>

        <div className="pt-2 text-center">
          <button
            type="button"
            onClick={onSpeakAgain}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2 text-base font-bold text-[#334155] hover:text-[#0A0A0A] underline underline-offset-4 cursor-pointer"
          >
            <Mic className="w-5 h-5" aria-hidden="true" />
            <span>{formatBilingual(local.speakAgainBtn, en.speakAgainBtn, isEnglish)}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
