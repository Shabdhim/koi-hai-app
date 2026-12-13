import { FormEvent, useEffect, useRef, useState } from 'react';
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
import { useVoicePromptFocus } from '../hooks/useVoicePromptFocus';
import { LOCATION_FOLLOWUP_ENGLISH, MAX_LOCATION_FOLLOWUPS } from '../types/emergency';
import type { SpeechVoiceSource } from '../utils/speechController';

interface LocationFollowUpProps {
  attemptNumber: number;
  isLandmarkClarification?: boolean;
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
  voiceSource?: SpeechVoiceSource | null;
  autoStartBlocked?: boolean;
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
  isLandmarkClarification = false,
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
  voiceSource = null,
  autoStartBlocked = false,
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
  const micContainerRef = useRef<HTMLDivElement | null>(null);
  const micButtonRef = useRef<HTMLButtonElement | null>(null);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!preservedAnswerLabel && !errorMessage) {
      setManualLocation('');
    }
  }, [attemptNumber, isLandmarkClarification, preservedAnswerLabel, errorMessage]);

  useEffect(() => {
    if (!errorMessage) return;
    const raf = window.requestAnimationFrame(() => {
      const el = errorBannerRef.current;
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [errorMessage]);

  // Center the question + full mic button as soon as the question renders/starts speaking,
  // and re-center if auto-start is blocked or a new follow-up attempt begins.
  useVoicePromptFocus({
    active: !isAnalyzing,
    triggerKey: `location-${isLandmarkClarification ? 'landmark' : attemptNumber}-${followUpQuestion}-${preservedAnswerLabel || ''}-${autoStartBlocked ? 'blocked' : 'open'}`,
    containerRef: micContainerRef,
    micButtonRef,
  });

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

  const showIdlePulse = autoStartBlocked && !isRecording && !isAnalyzing;

  return (
    <section
      aria-label="Location Follow-Up Question"
      className="w-full max-w-4xl mx-auto bg-white border-2 border-[#0A0A0A] rounded-3xl overflow-hidden shadow-sm"
    >
      {/* Top Meta & Audio Controls Strip */}
      <div className="bg-[#FEF08A] text-[#0A0A0A] px-5 pt-4 pb-3 sm:px-7 flex flex-wrap items-center justify-between gap-3 border-b border-[#0A0A0A]/20">
        <div className="flex flex-wrap items-center gap-2 text-sm sm:text-base font-extrabold">
          <MapPin className="w-5 h-5 shrink-0" aria-hidden="true" />
          {isLandmarkClarification ? (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#0A0A0A] text-[#FEF08A] text-xs sm:text-sm font-extrabold">
              स्थान अपुष्ट / Location unconfirmed
            </span>
          ) : (
            <span className="tabular-nums">
              {formatBilingual(local.locationLabel, en.locationLabel, isEnglish)} ·{' '}
              {attemptNumber} / {MAX_LOCATION_FOLLOWUPS}
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span className="text-sm font-bold text-[#334155]">{detectedLanguageName}</span>
        </div>

        <div className="flex flex-col items-end shrink-0">
          <button
            type="button"
            onClick={isSpeaking || isLoadingSpeech ? onStopAudio : onReplayQuestion}
            className="min-h-[42px] px-3.5 py-1.5 rounded-xl bg-[#0A0A0A] text-white font-extrabold text-sm flex items-center gap-2 hover:bg-neutral-800 active:scale-[0.98] transition-transform cursor-pointer whitespace-nowrap shrink-0"
          >
            {isLoadingSpeech ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>{formatBilingual(local.loadingAudio, en.loadingAudio, isEnglish)}</span>
              </>
            ) : isSpeaking ? (
              <>
                <VolumeX className="w-4 h-4" aria-hidden="true" />
                <span>{formatBilingual(local.stopAudio, en.stopAudio, isEnglish)}</span>
              </>
            ) : (
              <>
                <Volume2 className="w-4 h-4" aria-hidden="true" />
                <span>{formatBilingual(local.replayAudio, en.replayAudio, isEnglish)}</span>
              </>
            )}
          </button>
          {voiceSource && (
            <span className="mt-1 text-[11px] font-medium text-neutral-600 leading-none">
              Voice: {voiceSource === 'gemini' ? 'Gemini' : 'Device'}
            </span>
          )}
        </div>
      </div>

      {/* Centered Question + Full Mic Container (scrolled into viewport center on both phone and laptop) */}
      <div
        ref={micContainerRef}
        className="px-5 py-5 sm:px-7 sm:py-6 bg-[#FEFCE8] border-b-2 border-[#0A0A0A] flex flex-col items-center text-center space-y-4"
      >
        <div className="max-w-2xl space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight tracking-tight text-[#0A0A0A] [text-wrap:balance]">
            {followUpQuestion}
          </h1>
          {!isEnglish && (
            <p className="text-base sm:text-lg font-bold text-[#1F2937]">
              {isLandmarkClarification ? en.landmarkClarificationPrompt : LOCATION_FOLLOWUP_ENGLISH}
            </p>
          )}
          {!isLandmarkClarification && attemptNumber === 2 && (
            <p className="text-sm sm:text-base font-extrabold text-[#7C2D12] pt-1">
              {formatBilingual(local.finalTryHint, en.finalTryHint, isEnglish)}
            </p>
          )}
          {ttsUnavailable && !isSpeaking && !isLoadingSpeech && (
            <p
              role="status"
              className="mt-2 inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-3 py-1.5 rounded-xl bg-white border border-[#0A0A0A] text-xs sm:text-sm font-extrabold text-[#0A0A0A]"
            >
              <span>{en.voiceNotAvailable}</span>
              {!isEnglish && (
                <span className="text-[#334155] font-bold">· {local.voiceNotAvailable}</span>
              )}
            </p>
          )}
        </div>

        {/* Listening / Auto-Start Blocked Status Line */}
        {isRecording ? (
          <div
            role="status"
            aria-live="polite"
            className="w-full max-w-md space-y-2"
          >
            <p className="text-lg sm:text-xl font-extrabold text-[#B91C1C]">
              सुन रहे हैं… / Listening…
            </p>
            <div className="h-3 w-full bg-neutral-200 rounded-full overflow-hidden border border-[#0A0A0A]">
              <div
                className="h-full bg-[#C81E1E] transition-transform duration-75 origin-left"
                style={{ transform: `scaleX(${Math.max(0.08, audioLevel)})` }}
              />
            </div>
          </div>
        ) : autoStartBlocked && !isAnalyzing ? (
          <p
            role="status"
            aria-live="polite"
            className="px-4 py-2 rounded-xl bg-[#FEF08A] border-2 border-[#0A0A0A] text-base sm:text-lg font-extrabold text-[#0A0A0A]"
          >
            बटन दबाकर बोलिए / Tap the button to speak
          </p>
        ) : null}

        {/* Full Mic Button (identical on phone and laptop) */}
        <div className="relative my-1 flex items-center justify-center">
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
          {showIdlePulse && (
            <>
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border-4 border-[#C81E1E] animate-idle-speak-ring pointer-events-none"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border-4 border-[#C81E1E] animate-idle-speak-ring-delayed pointer-events-none"
              />
            </>
          )}

          <button
            ref={micButtonRef}
            type="button"
            onClick={onMicTap}
            disabled={isAnalyzing}
            aria-pressed={isRecording}
            aria-label={isRecording ? 'Stop recording location' : 'Bolo / Speak'}
            className={`relative z-10 w-44 h-44 sm:w-48 sm:h-48 rounded-full border-4 border-[#0A0A0A] flex flex-col items-center justify-center gap-1.5 text-white shadow-lg transition-transform duration-150 cursor-pointer select-none active:scale-[0.96] disabled:opacity-90 disabled:cursor-wait focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FEF08A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0A0A] ${
              isAnalyzing
                ? 'bg-[#0A0A0A]'
                : isRecording
                  ? 'bg-[#991B1B]'
                  : 'bg-[#C81E1E] hover:bg-[#B91C1C]'
            }`}
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="w-12 h-12 animate-spin" aria-hidden="true" />
                <span className="text-lg sm:text-xl font-extrabold mt-1 px-3 text-center leading-tight">
                  {local.updatingBtn}
                </span>
                {!isEnglish && (
                  <span className="text-sm font-bold text-neutral-200">{en.updatingBtn}</span>
                )}
              </>
            ) : isRecording ? (
              <>
                <Square className="w-11 h-11 fill-white" aria-hidden="true" />
                <span className="text-xl sm:text-2xl font-extrabold mt-0.5 px-3 text-center leading-tight">
                  {formatBilingual(local.stopBtn, en.stopBtn, isEnglish)}
                </span>
                <span className="text-sm font-bold text-white/90 tabular-nums">
                  0:{String(recordingSeconds).padStart(2, '0')}
                </span>
              </>
            ) : (
              <>
                <Mic className="w-12 h-12 stroke-[2.5]" aria-hidden="true" />
                <span className="text-2xl sm:text-3xl font-extrabold leading-tight px-3 text-center">
                  {autoStartBlocked ? 'बोलो' : local.speakBtn}
                </span>
                <span className="text-base sm:text-lg font-extrabold">
                  {autoStartBlocked ? 'Speak' : isEnglish ? '' : en.speakBtn}
                </span>
              </>
            )}
          </button>
        </div>

        <p className="text-sm sm:text-base font-bold text-[#334155]">
          {isRecording
            ? formatBilingual(local.tapStopOrPauseHint, en.tapStopOrPauseHint, isEnglish)
            : isSpeaking || isLoadingSpeech
              ? 'सवाल पूरा होते ही माइक अपने आप शुरू होगा / Mic starts automatically after the question'
              : formatBilingual(local.speakLocationHint, en.speakLocationHint, isEnglish)}
        </p>
      </div>

      {/* Answer Preview, Error Retry, Type Fallback & Original Reminder */}
      <div className="p-5 sm:p-7 space-y-4">
        <div
          aria-live="polite"
          className="min-h-[100px] bg-[#F5F5F2] border-2 border-[#0A0A0A] rounded-2xl p-4 flex flex-col justify-between"
        >
          <span className="text-sm font-extrabold text-[#334155]">
            {formatBilingual(local.yourLocationAnswer, en.yourLocationAnswer, isEnglish)}
          </span>

          {preservedAnswerLabel ? (
            <p className="text-lg sm:text-xl font-extrabold text-[#0A0A0A] mt-1.5 leading-snug">
              {preservedAnswerLabel}
            </p>
          ) : (
            <div className="mt-1.5 space-y-1">
              <p className="text-base sm:text-lg font-extrabold text-[#0A0A0A] leading-snug">
                {localExample}
              </p>
              {!isEnglish && (
                <p className="text-sm font-bold text-[#334155]">{en.locationExample}</p>
              )}
            </div>
          )}
        </div>

        {errorMessage && (
          <div
            ref={errorBannerRef}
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
    </section>
  );
}
