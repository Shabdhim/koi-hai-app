import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Droplets,
  Edit3,
  HeartPulse,
  Home,
  Keyboard,
  LifeBuoy,
  Loader2,
  MapPin,
  Mic,
  Send,
  ShieldAlert,
  Square,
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

export type VoiceConfirmPhase =
  | 'waiting_summary'
  | 'idle'
  | 'listening_confirm'
  | 'checking_confirm'
  | 'asking_correction'
  | 'listening_correction'
  | 'applying_correction'
  | 'manual_fallback';

interface EmergencyCardProps {
  report: EmergencyReport;
  isSpeaking: boolean;
  isLoadingSpeech?: boolean;
  ttsUnavailable?: boolean;
  voiceConfirmPhase: VoiceConfirmPhase;
  isRecording: boolean;
  audioLevel: number;
  recordingSeconds: number;
  isRecorderSupported: boolean;
  isDemoMode?: boolean;
  lastHeardText: string | null;
  voiceConfirmNotice: string | null;
  voiceConfirmError: string | null;
  onReplayAudio: () => void;
  onStopAudio: () => void;
  onConfirmYes: () => void;
  onEdit: () => void;
  onSpeakAgain: () => void;
  onVoiceConfirmMicTap: () => void;
  onVoiceConfirmTextSubmit: (text: string) => void;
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
  voiceConfirmPhase,
  isRecording,
  audioLevel,
  recordingSeconds,
  isRecorderSupported,
  isDemoMode = false,
  lastHeardText,
  voiceConfirmNotice,
  voiceConfirmError,
  onReplayAudio,
  onStopAudio,
  onConfirmYes,
  onEdit,
  onSpeakAgain,
  onVoiceConfirmMicTap,
  onVoiceConfirmTextSubmit,
}: EmergencyCardProps) {
  const [showTypeAnswer, setShowTypeAnswer] = useState(false);
  const [typedAnswer, setTypedAnswer] = useState('');

  const category = NEED_CATEGORIES[report.needType];
  const urgency = URGENCY_LEVELS[report.urgencyScore] ?? URGENCY_LEVELS[3];
  const { local, en, isEnglish } = getCallerUiStrings(report.detectedLanguageCode);

  const isCorrectionFlow =
    voiceConfirmPhase === 'asking_correction' ||
    voiceConfirmPhase === 'listening_correction' ||
    voiceConfirmPhase === 'applying_correction';
  const isBusyChecking =
    voiceConfirmPhase === 'checking_confirm' || voiceConfirmPhase === 'applying_correction';
  const showVoiceMicButton = voiceConfirmPhase !== 'waiting_summary';
  const maxListenSeconds = isCorrectionFlow ? 10 : 6;
  const shouldShowTypeBox = showTypeAnswer || !isRecorderSupported || isDemoMode;

  const handleTypedAnswerSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = typedAnswer.trim();
    if (!cleaned || isBusyChecking) return;
    onVoiceConfirmTextSubmit(cleaned);
    setTypedAnswer('');
  };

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

      {/* Primary Action Bar: Voice Confirmation + Yes & Edit */}
      <div className="p-5 sm:p-7 bg-white border-t-2 border-[#0A0A0A] space-y-4">
        <p className="text-lg sm:text-xl font-extrabold text-[#0A0A0A] text-center">
          {formatBilingual(local.isThisCorrect, en.isThisCorrect, isEnglish)}
        </p>

        {/* Correction Prompt Banner (shown when caller says NO) */}
        {isCorrectionFlow && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl bg-[#FEF08A] border-2 border-[#0A0A0A] px-4 py-3.5 text-center space-y-1"
          >
            <p className="text-lg sm:text-xl font-extrabold text-[#0A0A0A] leading-snug">
              {formatBilingual(local.whatIsWrongPrompt, en.whatIsWrongPrompt, isEnglish)}
            </p>
          </div>
        )}

        {/* Large Voice Confirmation Mic Button (shown after summary is read aloud) */}
        {showVoiceMicButton && (
          <div className="rounded-2xl bg-[#F5F5F2] border-2 border-[#0A0A0A] p-4 sm:p-5 space-y-3">
            <div className="flex flex-col items-center gap-3">
              <div className="relative flex items-center justify-center w-full">
                <button
                  type="button"
                  onClick={onVoiceConfirmMicTap}
                  disabled={isBusyChecking}
                  aria-pressed={isRecording}
                  className={`min-h-[72px] w-full px-5 py-4 rounded-2xl border-2 border-[#0A0A0A] font-extrabold text-lg sm:text-xl flex items-center justify-center gap-3 active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-80 disabled:cursor-wait ${
                    isBusyChecking
                      ? 'bg-[#0A0A0A] text-white'
                      : isRecording
                        ? 'bg-[#B91C1C] hover:bg-[#991B1B] text-white'
                        : 'bg-[#C81E1E] hover:bg-[#B91C1C] text-white'
                  }`}
                >
                  {isBusyChecking ? (
                    <>
                      <Loader2 className="w-7 h-7 animate-spin shrink-0" aria-hidden="true" />
                      <span>
                        {voiceConfirmPhase === 'applying_correction'
                          ? formatBilingual(
                              local.updatingCorrection,
                              en.updatingCorrection,
                              isEnglish,
                            )
                          : formatBilingual(local.checkingAnswer, en.checkingAnswer, isEnglish)}
                      </span>
                    </>
                  ) : isRecording ? (
                    <>
                      <Square className="w-6 h-6 fill-white shrink-0" aria-hidden="true" />
                      <span className="leading-snug">
                        {formatBilingual(local.answerByVoiceBtn, en.answerByVoiceBtn, isEnglish)}
                      </span>
                      <span className="text-base font-extrabold tabular-nums px-2 py-0.5 rounded-lg bg-black/25 shrink-0">
                        0:{String(Math.min(recordingSeconds, maxListenSeconds)).padStart(2, '0')} / 0:
                        {String(maxListenSeconds).padStart(2, '0')}
                      </span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-7 h-7 stroke-[2.5] shrink-0" aria-hidden="true" />
                      <span className="leading-snug">
                        {formatBilingual(local.answerByVoiceBtn, en.answerByVoiceBtn, isEnglish)}
                      </span>
                    </>
                  )}
                </button>
              </div>

              {isRecording && (
                <div className="w-full space-y-2">
                  <div className="h-3 w-full bg-neutral-200 rounded-full overflow-hidden border border-[#0A0A0A]">
                    <div
                      className="h-full bg-[#C81E1E] transition-transform duration-75 origin-left"
                      style={{ transform: `scaleX(${Math.max(0.08, audioLevel)})` }}
                    />
                  </div>
                  <p className="text-sm sm:text-base font-extrabold text-[#B91C1C] text-center">
                    {isCorrectionFlow
                      ? formatBilingual(
                          local.listeningForCorrection,
                          en.listeningForCorrection,
                          isEnglish,
                        )
                      : formatBilingual(
                          local.listeningForConfirm,
                          en.listeningForConfirm,
                          isEnglish,
                        )}
                  </p>
                </div>
              )}

              {lastHeardText && !isRecording && (
                <p className="text-sm sm:text-base font-bold text-[#334155] text-center">
                  {formatBilingual(local.heardLabel, en.heardLabel, isEnglish)}:{' '}
                  <span className="text-[#0A0A0A] font-extrabold">“{lastHeardText}”</span>
                </p>
              )}

              {voiceConfirmNotice && (
                <p
                  role="status"
                  className="w-full rounded-xl bg-[#FEF08A] border border-[#0A0A0A] px-3.5 py-2.5 text-sm sm:text-base font-extrabold text-[#0A0A0A] text-center"
                >
                  {voiceConfirmNotice}
                </p>
              )}

              {voiceConfirmError && (
                <div
                  role="alert"
                  className="w-full rounded-xl bg-[#FEF2F2] border border-[#B91C1C] px-3.5 py-2.5 text-sm font-extrabold text-[#7F1D1D] flex items-center justify-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{voiceConfirmError}</span>
                </div>
              )}
            </div>

            {/* Compact Type-Answer Fallback (always accessible for testing & Demo Mode word matching) */}
            <div className="pt-2 border-t border-neutral-300">
              {!shouldShowTypeBox ? (
                <button
                  type="button"
                  onClick={() => setShowTypeAnswer(true)}
                  className="min-h-[40px] w-full flex items-center justify-center gap-2 text-sm font-extrabold text-[#334155] hover:text-[#0A0A0A] cursor-pointer"
                >
                  <Keyboard className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{formatBilingual(local.typeVoiceAnswerPlaceholder, en.typeVoiceAnswerPlaceholder, isEnglish)}</span>
                </button>
              ) : (
                <form onSubmit={handleTypedAnswerSubmit} className="flex items-stretch gap-2">
                  <input
                    type="text"
                    value={typedAnswer}
                    onChange={(e) => setTypedAnswer(e.target.value)}
                    disabled={isBusyChecking}
                    placeholder={formatBilingual(
                      local.typeVoiceAnswerPlaceholder,
                      en.typeVoiceAnswerPlaceholder,
                      isEnglish,
                    )}
                    aria-label={en.typeVoiceAnswerPlaceholder}
                    className="flex-1 min-w-0 min-h-[46px] px-3.5 py-2 rounded-xl border-2 border-[#0A0A0A] bg-white text-base font-bold text-[#0A0A0A]"
                  />
                  <button
                    type="submit"
                    disabled={isBusyChecking || !typedAnswer.trim()}
                    className="min-h-[46px] px-4 py-2 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 disabled:opacity-50 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{formatBilingual(local.sendBtn, en.sendBtn, isEnglish)}</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* Always-Visible Yes & Edit Buttons */}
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

        <div className="pt-1 text-center">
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
