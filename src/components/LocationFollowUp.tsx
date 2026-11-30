import { FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  Keyboard,
  Loader2,
  MapPin,
  Mic,
  RotateCcw,
  Send,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatBilingual, getCallerUiStrings } from '../data/callerTranslations';
import { LOCATION_FOLLOWUP_ENGLISH, MAX_LOCATION_FOLLOWUPS } from '../types/emergency';

interface LocationFollowUpProps {
  attemptNumber: number;
  followUpQuestion: string;
  callerLocationExample?: string;
  detectedLanguageCode: string;
  detectedLanguageName: string;
  originalTranscript: string;
  preservedAnswerLabel: string | null;
  isRecording: boolean;
  audioLevel: number;
  recordingSeconds: number;
  isAnalyzing: boolean;
  isSpeaking: boolean;
  isLoadingSpeech: boolean;
  ttsUnavailable: boolean;
  errorMessage: string | null;
  canRetry: boolean;
  isRecorderSupported: boolean;
  onMicTap: () => void;
  onRetry: () => void;
  onReplayQuestion: () => void;
  onStopAudio: () => void;
  onManualLocationSubmit: (locationAnswer: string) => void;
  onSkipToCard: () => void;
}

export function LocationFollowUp({
  attemptNumber,
  followUpQuestion,
  callerLocationExample,
  detectedLanguageCode,
  detectedLanguageName,
  originalTranscript,
  preservedAnswerLabel,
  isRecording,
  audioLevel,
  recordingSeconds,
  isAnalyzing,
  isSpeaking,
  isLoadingSpeech,
  ttsUnavailable,
  errorMessage,
  canRetry,
  isRecorderSupported,
  onMicTap,
  onRetry,
  onReplayQuestion,
  onStopAudio,
  onManualLocationSubmit,
  onSkipToCard,
}: LocationFollowUpProps) {
  const [showTextInput, setShowTextInput] = useState(!isRecorderSupported);
  const [manualLocation, setManualLocation] = useState('');

  useEffect(() => {
    if (!preservedAnswerLabel && !errorMessage) {
      setManualLocation('');
    }
  }, [attemptNumber, preservedAnswerLabel, errorMessage]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!manualLocation.trim() || isAnalyzing) return;
    onManualLocationSubmit(manualLocation.trim());
  };

  const { local, en, isEnglish } = getCallerUiStrings(detectedLanguageCode);
  const localExample =
    callerLocationExample && callerLocationExample.trim()
      ? callerLocationExample.trim()
      : local.locationExample;

  return (
    <section
      aria-label="Location Follow-Up Question"
      className="w-full max-w-4xl mx-auto bg-white border-2 border-[#0A0A0A] rounded-3xl overflow-hidden shadow-sm"
    >
      {/* Top Question Banner */}
      <div className="bg-[#FEF08A] text-[#0A0A0A] px-5 py-5 sm:px-7 sm:py-6 border-b-2 border-[#0A0A0A]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex flex-wrap items-center gap-2 text-base sm:text-lg font-extrabold">
            <MapPin className="w-6 h-6 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {formatBilingual(local.locationLabel, en.locationLabel, isEnglish)} · {attemptNumber}{' '}
              / {MAX_LOCATION_FOLLOWUPS}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-sm sm:text-base font-bold text-[#334155]">
              {detectedLanguageName}
            </span>
          </div>

          <button
            type="button"
            onClick={isSpeaking || isLoadingSpeech ? onStopAudio : onReplayQuestion}
            className="min-h-[46px] px-4 py-2 rounded-xl bg-[#0A0A0A] text-white font-extrabold text-sm sm:text-base flex items-center gap-2 hover:bg-neutral-800 active:scale-[0.98] transition-transform cursor-pointer whitespace-nowrap shrink-0"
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

        <h1 className="text-3xl sm:text-4xl font-extrabold leading-tight tracking-tight [text-wrap:balance]">
          {followUpQuestion}
        </h1>
        {!isEnglish && (
          <p className="text-lg sm:text-xl font-bold text-[#1F2937] mt-2">
            {LOCATION_FOLLOWUP_ENGLISH}
          </p>
        )}

        {ttsUnavailable && !isSpeaking && !isLoadingSpeech && (
          <p
            role="status"
            className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3.5 py-2 rounded-xl bg-white/90 border border-[#0A0A0A] text-sm sm:text-base font-extrabold text-[#0A0A0A]"
          >
            <span>{en.voiceNotAvailable}</span>
            {!isEnglish && (
              <span className="text-[#334155] font-bold">· {local.voiceNotAvailable}</span>
            )}
          </p>
        )}

        {attemptNumber === 2 && (
          <p className="text-base font-extrabold text-[#7C2D12] mt-2.5">
            {formatBilingual(local.finalTryHint, en.finalTryHint, isEnglish)}
          </p>
        )}
      </div>

      {/* Main Follow-Up Body */}
      <div className="p-5 sm:p-7 grid grid-cols-1 lg:grid-cols-12 gap-7 items-center">
        {/* Mic Button Column */}
        <div className="lg:col-span-6 flex flex-col items-center text-center">
          <div className="relative my-3 flex items-center justify-center">
            {isRecording && (
              <>
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full border-4 border-[#B91C1C] animate-voice-ring pointer-events-none"
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full border-4 border-[#B91C1C] animate-voice-ring-delayed pointer-events-none"
                />
              </>
            )}

            <button
              type="button"
              onClick={onMicTap}
              disabled={isAnalyzing}
              aria-pressed={isRecording}
              aria-label={isRecording ? 'Stop recording location' : 'Speak location'}
              className={`relative z-10 w-52 h-52 sm:w-56 sm:h-56 rounded-full border-4 border-[#0A0A0A] flex flex-col items-center justify-center gap-2 text-white shadow-lg transition-transform duration-150 cursor-pointer select-none active:scale-[0.96] disabled:opacity-90 disabled:cursor-wait ${
                isAnalyzing
                  ? 'bg-[#0A0A0A]'
                  : isRecording
                    ? 'bg-[#991B1B]'
                    : 'bg-[#C81E1E] hover:bg-[#B91C1C]'
              }`}
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-14 h-14 animate-spin" aria-hidden="true" />
                  <span className="text-xl sm:text-2xl font-extrabold mt-1 px-3 text-center leading-tight">
                    {local.updatingBtn}
                  </span>
                  {!isEnglish && (
                    <span className="text-sm sm:text-base font-bold text-neutral-200">
                      {en.updatingBtn}
                    </span>
                  )}
                </>
              ) : isRecording ? (
                <>
                  <Square className="w-12 h-12 fill-white" aria-hidden="true" />
                  <span className="text-xl sm:text-2xl font-extrabold mt-1 px-3 text-center leading-tight">
                    {formatBilingual(local.stopBtn, en.stopBtn, isEnglish)}
                  </span>
                  <span className="text-sm sm:text-base font-bold text-white/90 tabular-nums">
                    {local.recordingBadge} · 0:{String(recordingSeconds).padStart(2, '0')}
                  </span>
                </>
              ) : (
                <>
                  <Mic className="w-14 h-14 stroke-[2.5]" aria-hidden="true" />
                  <span className="text-2xl sm:text-3xl font-extrabold leading-tight mt-1 px-3 text-center">
                    {local.speakBtn}
                  </span>
                  {!isEnglish && (
                    <span className="text-lg sm:text-xl font-extrabold">{en.speakBtn}</span>
                  )}
                </>
              )}
            </button>
          </div>

          <p className="text-base font-bold text-[#334155] mt-2">
            {isRecording
              ? formatBilingual(local.tapStopOrPauseHint, en.tapStopOrPauseHint, isEnglish)
              : formatBilingual(local.speakLocationHint, en.speakLocationHint, isEnglish)}
          </p>
        </div>

        {/* Live Level / Preserved Answer + Error/Retry + Text Fallback Column */}
        <div className="lg:col-span-6 space-y-4">
          <div
            aria-live="polite"
            className="min-h-[120px] bg-[#F5F5F2] border-2 border-[#0A0A0A] rounded-2xl p-4 sm:p-5 flex flex-col justify-between"
          >
            <span className="text-sm font-extrabold text-[#334155]">
              {formatBilingual(local.yourLocationAnswer, en.yourLocationAnswer, isEnglish)}
            </span>

            {isRecording ? (
              <div className="mt-3 space-y-2.5">
                <p className="text-lg font-extrabold text-[#B91C1C]">
                  {formatBilingual(local.recordingVoiceStatus, en.recordingVoiceStatus, isEnglish)}
                </p>
                <div className="h-3 w-full bg-neutral-300 rounded-full overflow-hidden border border-[#0A0A0A]">
                  <div
                    className="h-full bg-[#C81E1E] transition-transform duration-75 origin-left"
                    style={{ transform: `scaleX(${Math.max(0.06, audioLevel)})` }}
                  />
                </div>
              </div>
            ) : preservedAnswerLabel ? (
              <p className="text-xl sm:text-2xl font-extrabold text-[#0A0A0A] mt-2 leading-snug">
                {preservedAnswerLabel}
              </p>
            ) : (
              <div className="mt-2 space-y-1">
                <p className="text-lg sm:text-xl font-extrabold text-[#0A0A0A] leading-snug">
                  {localExample}
                </p>
                {!isEnglish && (
                  <p className="text-sm sm:text-base font-bold text-[#334155]">
                    {en.locationExample}
                  </p>
                )}
              </div>
            )}
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="bg-[#FEF2F2] border-2 border-[#B91C1C] rounded-2xl p-4 space-y-3 text-[#7F1D1D]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-6 h-6 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-base sm:text-lg font-extrabold leading-snug">{errorMessage}</p>
              </div>

              {canRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  disabled={isAnalyzing}
                  className="min-h-[54px] w-full px-5 py-3 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 disabled:opacity-50 text-white font-extrabold text-lg flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
                >
                  <RotateCcw className="w-5 h-5" aria-hidden="true" />
                  <span>{formatBilingual(local.retryBtn, en.retryBtn, isEnglish)}</span>
                </button>
              )}
            </div>
          )}

          {/* Type Location Fallback */}
          <div className="bg-white border-2 border-neutral-300 rounded-2xl p-3.5">
            {!showTextInput && isRecorderSupported ? (
              <button
                type="button"
                onClick={() => setShowTextInput(true)}
                className="min-h-[44px] w-full flex items-center justify-center gap-2 text-base font-extrabold text-[#0A0A0A] hover:underline cursor-pointer"
              >
                <Keyboard className="w-5 h-5" aria-hidden="true" />
                <span>
                  {formatBilingual(local.typeLocationInstead, en.typeLocationInstead, isEnglish)}
                </span>
              </button>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-2.5">
                <label
                  htmlFor="followup-location-input"
                  className="block text-sm font-extrabold text-[#0A0A0A]"
                >
                  {formatBilingual(local.typeLocationLabel, en.typeLocationLabel, isEnglish)}
                </label>
                <div className="flex gap-2">
                  <input
                    id="followup-location-input"
                    type="text"
                    value={manualLocation}
                    onChange={(e) => setManualLocation(e.target.value)}
                    disabled={isAnalyzing}
                    placeholder={formatBilingual(localExample, en.locationExample, isEnglish)}
                    className="min-h-[50px] flex-1 px-3.5 py-2.5 rounded-xl border-2 border-[#0A0A0A] bg-[#F5F5F2] text-base font-bold text-[#0A0A0A]"
                  />
                  <button
                    type="submit"
                    disabled={isAnalyzing || !manualLocation.trim()}
                    className="min-h-[50px] px-4 py-2.5 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 disabled:opacity-50 text-white font-extrabold text-base flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>{formatBilingual(local.sendBtn, en.sendBtn, isEnglish)}</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Original Request Reminder */}
          <div className="pt-1 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-[#334155] line-clamp-2">
              <strong className="text-[#0A0A0A]">
                {formatBilingual(local.originalLabel, en.originalLabel, isEnglish)}:
              </strong>{' '}
              “{originalTranscript}”
            </p>
            <button
              type="button"
              onClick={onSkipToCard}
              disabled={isAnalyzing}
              className="min-h-[44px] text-sm font-extrabold text-[#334155] hover:text-[#0A0A0A] underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              {formatBilingual(local.skipToCard, en.skipToCard, isEnglish)}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
