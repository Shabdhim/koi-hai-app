import { FormEvent, useState } from 'react';
import {
  Keyboard,
  Loader2,
  MapPin,
  Mic,
  RotateCcw,
  Send,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import {
  OFFLINE_EMERGENCY_OPTIONS,
  OFFLINE_VOICE_PROMPT_ENGLISH,
  OFFLINE_VOICE_PROMPT_HINDI,
  OfflineEmergencyKind,
} from '../utils/offlineFallback';
import type { SpeechVoiceSource } from '../utils/speechController';

interface OfflineEmergencyButtonsProps {
  initialLocation?: string;
  promptHeading?: string;
  promptSubheading?: string;
  isSpeaking: boolean;
  isLoadingSpeech?: boolean;
  voiceSource?: SpeechVoiceSource | null;
  canRetryVoice: boolean;
  isAnalyzing: boolean;
  onSelectEmergency: (kind: OfflineEmergencyKind, location: string) => void;
  onSubmitTypedEmergency: (typedText: string) => void;
  onReplayPrompt: () => void;
  onStopAudio: () => void;
  onRetryVoice: () => void;
  onBackToSpeak: () => void;
}

export function OfflineEmergencyButtons({
  initialLocation = '',
  promptHeading = OFFLINE_VOICE_PROMPT_HINDI,
  promptSubheading = OFFLINE_VOICE_PROMPT_ENGLISH,
  isSpeaking,
  isLoadingSpeech = false,
  voiceSource = null,
  canRetryVoice,
  isAnalyzing,
  onSelectEmergency,
  onSubmitTypedEmergency,
  onReplayPrompt,
  onStopAudio,
  onRetryVoice,
  onBackToSpeak,
}: OfflineEmergencyButtonsProps) {
  const [locationText, setLocationText] = useState(initialLocation);
  const [showTypeBox, setShowTypeBox] = useState(false);
  const [typedEmergency, setTypedEmergency] = useState('');

  const handleTypedSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = typedEmergency.trim();
    if (!cleaned || isAnalyzing) return;
    const combined =
      locationText.trim() && !cleaned.toLowerCase().includes(locationText.trim().toLowerCase())
        ? `${cleaned} (${locationText.trim()})`
        : cleaned;
    onSubmitTypedEmergency(combined);
  };

  return (
    <section
      aria-label="Offline Emergency Picture Buttons"
      className="w-full max-w-3xl mx-auto bg-white border-2 border-[#0A0A0A] rounded-3xl overflow-hidden shadow-sm"
    >
      {/* Top Prompt Banner */}
      <div className="bg-[#FEF08A] text-[#0A0A0A] px-5 py-5 sm:px-7 sm:py-6 border-b-2 border-[#0A0A0A]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-[#0A0A0A] text-white text-xs sm:text-sm font-extrabold">
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>ऑफ़लाइन मोड / Offline Mode</span>
          </div>

          <div className="flex flex-col items-end shrink-0">
            <button
              type="button"
              onClick={isSpeaking || isLoadingSpeech ? onStopAudio : onReplayPrompt}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white text-[#0A0A0A] border-2 border-[#0A0A0A] font-extrabold text-sm sm:text-base flex items-center gap-2 hover:bg-neutral-100 active:scale-[0.98] transition-transform cursor-pointer whitespace-nowrap shrink-0"
            >
              {isLoadingSpeech ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                  <span>आवाज़ तैयार... / Loading...</span>
                </>
              ) : isSpeaking ? (
                <>
                  <VolumeX className="w-5 h-5" aria-hidden="true" />
                  <span>रोकें / Stop</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-5 h-5" aria-hidden="true" />
                  <span>फिर सुनें / Replay</span>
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

        <h1 className="text-2xl sm:text-3xl font-extrabold leading-snug tracking-tight">
          {promptHeading}
        </h1>
        {promptSubheading && (
          <p className="text-base sm:text-lg font-bold text-[#1F2937] mt-1.5">
            {promptSubheading}
          </p>
        )}
      </div>

      {/* Optional Location Text Box + 7 Big One-Tap Emergency Picture Buttons */}
      <div className="p-5 sm:p-7 space-y-5">
        <div className="space-y-1.5">
          <label
            htmlFor="offline-location-input"
            className="flex items-center gap-2 text-base font-extrabold text-[#0A0A0A]"
          >
            <MapPin className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>स्थान लिखें (वैकल्पिक) / Location (optional)</span>
          </label>
          <input
            id="offline-location-input"
            type="text"
            value={locationText}
            onChange={(e) => setLocationText(e.target.value)}
            placeholder="जैसे: लक्ष्मी नगर, कोरमंगला, मुख्य सड़क... / e.g. Laxmi Nagar, Koramangala..."
            className="w-full min-h-[52px] px-4 py-3 rounded-2xl border-2 border-[#0A0A0A] bg-[#F5F5F2] text-base sm:text-lg font-bold text-[#0A0A0A]"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {OFFLINE_EMERGENCY_OPTIONS.map((option) => (
            <button
              key={option.kind}
              type="button"
              onClick={() => onSelectEmergency(option.kind, locationText)}
              className={`min-h-[104px] px-3.5 py-4 rounded-2xl border-2 border-[#0A0A0A] font-extrabold flex flex-col items-center justify-center gap-1.5 text-center shadow-sm active:scale-[0.97] transition-transform cursor-pointer ${
                option.kind === 'other'
                  ? 'col-span-2 sm:col-span-3 min-h-[76px] sm:flex-row sm:gap-3'
                  : ''
              } ${option.buttonBg}`}
            >
              <span aria-hidden="true" className="text-3xl sm:text-4xl leading-none">
                {option.icon}
              </span>
              <span className="text-xl sm:text-2xl leading-tight">{option.hindi}</span>
              <span className="text-sm sm:text-base font-bold opacity-95 leading-none">
                {option.english}
              </span>
            </button>
          ))}
        </div>

        {/* Type Instead Option */}
        <div className="bg-[#F5F5F2] border-2 border-[#0A0A0A] rounded-2xl p-4">
          {!showTypeBox ? (
            <button
              type="button"
              onClick={() => setShowTypeBox(true)}
              className="min-h-[48px] w-full flex items-center justify-center gap-2.5 text-base sm:text-lg font-extrabold text-[#0A0A0A] hover:underline cursor-pointer"
            >
              <Keyboard className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>लिखकर बताएं / Type instead</span>
            </button>
          ) : (
            <form onSubmit={handleTypedSubmit} className="space-y-3">
              <label
                htmlFor="offline-typed-emergency"
                className="block text-base font-extrabold text-[#0A0A0A]"
              >
                लिखकर बताएं / Type instead
              </label>
              <textarea
                id="offline-typed-emergency"
                rows={3}
                value={typedEmergency}
                onChange={(e) => setTypedEmergency(e.target.value)}
                disabled={isAnalyzing}
                placeholder="अपनी भाषा में लिखें... / Type your emergency in any language..."
                className="w-full px-4 py-3 rounded-xl border-2 border-[#0A0A0A] bg-white text-base sm:text-lg font-bold text-[#0A0A0A]"
              />
              <button
                type="submit"
                disabled={isAnalyzing || !typedEmergency.trim()}
                className="min-h-[52px] w-full px-5 py-3 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 disabled:opacity-50 text-white font-extrabold text-base sm:text-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                    <span>भेज रहे हैं... / Sending...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-5 h-5" aria-hidden="true" />
                    <span>भेजें / Send</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>

        {/* Secondary Recovery Actions */}
        <div className="pt-3 border-t border-neutral-300 flex flex-wrap items-center justify-between gap-3">
          {canRetryVoice && (
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={onRetryVoice}
              className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 disabled:opacity-50 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>दोबारा कोशिश करें / Retry Voice</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackToSpeak}
            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#F5F5F2] hover:bg-neutral-200 text-[#0A0A0A] border-2 border-[#0A0A0A] font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer"
          >
            <Mic className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>दोबारा बोलें / Speak Again</span>
          </button>
        </div>
      </div>
    </section>
  );
}
