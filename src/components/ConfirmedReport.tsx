import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  LayoutDashboard,
  Loader2,
  Mic,
  PhoneCall,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatBilingual, getCallerUiStrings } from '../data/callerTranslations';
import { EmergencyReport, NEED_CATEGORIES, URGENCY_LEVELS } from '../types/emergency';

interface ConfirmedReportProps {
  report: EmergencyReport;
  referenceId: string;
  isSpeaking?: boolean;
  isLoadingSpeech?: boolean;
  ttsUnavailable?: boolean;
  onReplayAudio?: () => void;
  onStopAudio?: () => void;
  onEdit: () => void;
  onNewRequest: () => void;
  onOpenDashboard?: () => void;
}

export function ConfirmedReport({
  report,
  referenceId,
  isSpeaking = false,
  isLoadingSpeech = false,
  ttsUnavailable = false,
  onReplayAudio,
  onStopAudio,
  onEdit,
  onNewRequest,
  onOpenDashboard,
}: ConfirmedReportProps) {
  const [copied, setCopied] = useState(false);
  const category = NEED_CATEGORIES[report.needType];
  const urgency = URGENCY_LEVELS[report.urgencyScore] ?? URGENCY_LEVELS[3];
  const { local, en, isEnglish } = getCallerUiStrings(report.detectedLanguageCode);

  const sosText = [
    `SOS — KOI HAI (${referenceId})`,
    `Need / मदद: ${category.hindi} (${category.english})`,
    `Urgency / गंभीरता: ${urgency.score}/5 (${urgency.hindi} / ${urgency.english})`,
    `People / लोग: ${report.peopleCount}`,
    `Special Cases / विशेष स्थिति: ${report.specialCases}`,
    `Location / स्थान: ${report.location}`,
    `Voice Message / संदेश: "${report.originalTranscript}"`,
  ].join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(sosText);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
  };

  const showSecondaryHelpline = category.helplineNumber !== '112';

  return (
    <section
      aria-label="Confirmed Emergency Request"
      className="w-full bg-white border-2 border-[#0A0A0A] rounded-3xl overflow-hidden shadow-sm"
    >
      {/* Confirmation Banner */}
      <div className="bg-[#15803D] text-white px-5 py-6 sm:px-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4 flex-1 min-w-[240px]">
            <CheckCircle2 className="w-11 h-11 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm sm:text-base font-bold opacity-95 tabular-nums">
                {formatBilingual(local.referenceLabel, en.referenceLabel, isEnglish)}: {referenceId}
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight mt-0.5">
                {formatBilingual(local.confirmedHeading, en.confirmedHeading, isEnglish)}
              </h2>
              <p className="text-base sm:text-lg font-medium text-white/95 mt-1">
                {formatBilingual(local.confirmedSubtitle, en.confirmedSubtitle, isEnglish)}
              </p>
            </div>
          </div>

          {onReplayAudio && onStopAudio && (
            <button
              type="button"
              onClick={isSpeaking || isLoadingSpeech ? onStopAudio : onReplayAudio}
              className="min-h-[46px] px-4 py-2 rounded-xl bg-white text-[#0A0A0A] font-extrabold text-sm sm:text-base flex items-center gap-2 hover:bg-neutral-100 active:scale-[0.98] transition-transform cursor-pointer whitespace-nowrap shrink-0"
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
          )}
        </div>

        {ttsUnavailable && !isSpeaking && !isLoadingSpeech && (
          <p
            role="status"
            className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3.5 py-2 rounded-xl bg-white text-sm font-extrabold text-[#0A0A0A]"
          >
            <span>{en.voiceNotAvailable}</span>
            {!isEnglish && (
              <span className="text-[#334155] font-bold">· {local.voiceNotAvailable}</span>
            )}
          </p>
        )}
      </div>

      {/* Primary Emergency Call Actions */}
      <div className="p-5 sm:p-7 bg-[#F5F5F2] border-b-2 border-[#0A0A0A] space-y-3">
        <a
          href="tel:112"
          className="min-h-[68px] w-full px-6 py-4 rounded-2xl bg-[#B91C1C] hover:bg-[#991B1B] text-white font-extrabold text-xl sm:text-2xl flex items-center justify-center gap-3 border-2 border-[#0A0A0A] active:scale-[0.98] transition-transform"
        >
          <PhoneCall className="w-7 h-7 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">
            {formatBilingual(local.call112Btn, en.call112Btn, isEnglish)}
          </span>
        </a>

        {showSecondaryHelpline && (
          <a
            href={`tel:${category.helplineNumber}`}
            className="min-h-[60px] w-full px-6 py-3.5 rounded-2xl bg-[#0A0A0A] hover:bg-neutral-800 text-white font-extrabold text-lg sm:text-xl flex items-center justify-center gap-3 active:scale-[0.98] transition-transform"
          >
            <PhoneCall className="w-6 h-6 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {category.helplineHindi} · {category.helplineEnglish}
            </span>
          </a>
        )}
      </div>

      {/* Confirmed Summary Details */}
      <div className="p-5 sm:p-7 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-base sm:text-lg">
          <div>
            <p className="text-sm font-bold text-[#334155]">
              {formatBilingual(local.typeOfNeed, en.typeOfNeed, isEnglish)}
            </p>
            <p className="text-xl font-extrabold text-[#0A0A0A]">
              {category.hindi} · {category.english}
            </p>
          </div>
          <div>
            <p className="text-sm font-bold text-[#334155]">
              {formatBilingual(local.urgencyScoreLabel, en.urgencyScoreLabel, isEnglish)}
            </p>
            <p className={`text-xl font-extrabold tabular-nums ${urgency.textColor}`}>
              {urgency.score} / 5 — {urgency.hindi} ({urgency.english})
            </p>
          </div>
          <div>
            <p className="text-sm font-bold text-[#334155]">
              {formatBilingual(local.numberOfPeopleLabel, en.numberOfPeopleLabel, isEnglish)}
            </p>
            <p className="text-xl font-extrabold text-[#0A0A0A] tabular-nums">
              {report.peopleCount}
            </p>
          </div>
          <div>
            <p className="text-sm font-bold text-[#334155]">
              {formatBilingual(local.specialCasesLabel, en.specialCasesLabel, isEnglish)}
            </p>
            <p className="text-xl font-extrabold text-[#0A0A0A]">{report.specialCases}</p>
          </div>
          <div
            className={`sm:col-span-2 ${
              report.locationNeedsConfirmation
                ? 'bg-[#FEF08A] border-2 border-[#0A0A0A] rounded-2xl p-3.5'
                : ''
            }`}
          >
            <p className="text-sm font-bold text-[#334155]">
              {formatBilingual(local.locationLabel, en.locationLabel, isEnglish)}
            </p>
            <p className="text-xl font-extrabold text-[#0A0A0A]">{report.location}</p>
          </div>
        </div>

        {/* Copy / Edit / New Actions */}
        <div className="pt-4 border-t border-neutral-300 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[56px] px-4 py-3 rounded-2xl bg-[#F5F5F2] hover:bg-neutral-200 text-[#0A0A0A] border-2 border-[#0A0A0A] font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-5 h-5 text-[#15803D]" aria-hidden="true" />
                <span>{formatBilingual(local.copiedBtn, en.copiedBtn, isEnglish)}</span>
              </>
            ) : (
              <>
                <Copy className="w-5 h-5" aria-hidden="true" />
                <span>{formatBilingual(local.copySosBtn, en.copySosBtn, isEnglish)}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onEdit}
            className="min-h-[56px] px-4 py-3 rounded-2xl bg-white hover:bg-neutral-100 text-[#0A0A0A] border-2 border-[#0A0A0A] font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
          >
            <Edit3 className="w-5 h-5" aria-hidden="true" />
            <span>{formatBilingual(local.editBtn, en.editBtn, isEnglish)}</span>
          </button>

          <button
            type="button"
            onClick={onNewRequest}
            className="min-h-[56px] px-4 py-3 rounded-2xl bg-[#0A0A0A] hover:bg-neutral-800 text-white font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
          >
            <Mic className="w-5 h-5" aria-hidden="true" />
            <span>{formatBilingual(local.speakNewBtn, en.speakNewBtn, isEnglish)}</span>
          </button>
        </div>

        {onOpenDashboard && (
          <button
            type="button"
            onClick={onOpenDashboard}
            className="min-h-[52px] w-full px-4 py-3 rounded-2xl bg-[#F5F5F2] hover:bg-neutral-200 text-[#0A0A0A] border-2 border-[#0A0A0A] font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
          >
            <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{formatBilingual(local.viewDashboardBtn, en.viewDashboardBtn, isEnglish)}</span>
          </button>
        )}
      </div>
    </section>
  );
}
