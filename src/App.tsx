import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Keyboard,
  LayoutDashboard,
  Loader2,
  Mic,
  PhoneCall,
  RotateCcw,
  Send,
  Square,
} from 'lucide-react';
import { ConfirmedReport } from './components/ConfirmedReport';
import { EditEmergencyForm } from './components/EditEmergencyForm';
import { EmergencyCard } from './components/EmergencyCard';
import { LocationFollowUp } from './components/LocationFollowUp';
import { ResponderDashboard } from './components/ResponderDashboard';
import { createDelhiDemoRequests, resolveDelhiCoords } from './data/delhiDemoData';
import { RecordedAudioPayload, useVoiceRecorder } from './hooks/useVoiceRecorder';
import {
  DashboardRequest,
  EmergencyReport,
  LOCATION_FOLLOWUP_HINDI,
  LOCATION_PLEASE_CONFIRM_LABEL,
  MAX_LOCATION_FOLLOWUPS,
  NeedType,
  RequestStatus,
  buildEnglishSummaryFromReport,
  buildSpokenSummaryFromReport,
} from './types/emergency';

type AppStep = 'home' | 'location_followup' | 'review' | 'editing' | 'confirmed';
type ActiveView = 'caller' | 'dashboard';

const STORAGE_KEY = 'koi_hai_requests_v1';

type PendingInput =
  | { kind: 'audio'; audio: RecordedAudioPayload }
  | { kind: 'text'; text: string };

const FRIENDLY_API_ERROR =
  'कुछ गड़बड़ हुई, कृपया दोबारा कोशिश करें / Something went wrong, please try again';

const VALID_NEED_TYPES: ReadonlyArray<NeedType> = [
  'rescue',
  'medical',
  'food',
  'water',
  'shelter',
  'police',
];

const SAMPLE_PROMPTS = [
  {
    label: 'बिना स्थान (हिंदी) / Missing Location',
    text: 'हम तीन लोग हैं, घर की छत पर फँसे हैं, बाढ़ का पानी बढ़ रहा है, एक छोटा बच्चा है, तुरंत मदद चाहिए।',
  },
  {
    label: 'बाढ़ में फँसे / Flood Rescue',
    text: 'हम पांच लोग हैं, लक्ष्मी नगर गली नंबर चार में छत पर फँसे हैं, बाढ़ का पानी बढ़ रहा है, दो छोटे बच्चे हैं।',
  },
  {
    label: 'Medical (English)',
    text: 'My father has severe chest pain, he is 70 years old, we need an ambulance near Saket Metro Station Delhi.',
  },
  {
    label: 'தமிழ் / Tamil',
    text: 'ஆர்.கே. புரம் செக்டர் 4 இல் எங்கள் வீட்டில் தண்ணீர் புகுந்துவிட்டது, நான்கு பேர் சிக்கியுள்ளோம், ஒரு வயதான பாட்டி இருக்கிறார், உடனே உதவி வேண்டும்.',
  },
  {
    label: 'தமிழ் விபத்து / Tamil Accident (No Location)',
    text: 'சாலையில் பெரிய விபத்து நடந்துள்ளது, இரண்டு பேர் காயமடைந்துள்ளனர், ஒருவருக்கு அதிக ரத்தம் போகிறது, உடனே ஆம்புலன்ஸ் வேண்டும்.',
  },
];

function generateReferenceId(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `KH-${num}`;
}

function safeParseJsonObject(rawBody: string): Record<string, unknown> | null {
  const trimmed = rawBody.trim();
  if (!trimmed || !trimmed.startsWith('{')) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isValidEmergencyPayload(payload: Record<string, unknown> | null): boolean {
  if (!payload) return false;
  return (
    typeof payload.needType === 'string' &&
    VALID_NEED_TYPES.includes(payload.needType as NeedType) &&
    typeof payload.peopleCount === 'string' &&
    typeof payload.location === 'string' &&
    typeof payload.spokenSummary === 'string'
  );
}

function loadSavedRequests(): DashboardRequest[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as DashboardRequest).id === 'string' &&
          typeof (item as DashboardRequest).referenceId === 'string' &&
          typeof (item as DashboardRequest).needType === 'string' &&
          typeof (item as DashboardRequest).coords?.lat === 'number' &&
          typeof (item as DashboardRequest).coords?.lng === 'number',
      )
      .map((item) => {
        const req = item as unknown as DashboardRequest & {
          transcriptHindi?: string;
          transcriptEnglish?: string;
        };
        const translation_hi = (req.translation_hi || req.transcriptHindi || '').trim() || undefined;
        const translation_en =
          (req.translation_en || req.transcriptEnglish || '').trim() || undefined;
        return {
          ...req,
          translation_hi,
          translation_en,
        };
      });
  } catch {
    return [];
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('caller');
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [savedRequests, setSavedRequests] = useState<DashboardRequest[]>(() => loadSavedRequests());

  const [step, setStep] = useState<AppStep>('home');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [report, setReport] = useState<EmergencyReport | null>(null);
  const [referenceId, setReferenceId] = useState<string>(() => generateReferenceId());
  const [apiError, setApiError] = useState<string | null>(null);
  const [showTextInput, setShowTextInput] = useState(false);
  const [manualText, setManualText] = useState('');
  const [displayedTranscript, setDisplayedTranscript] = useState('');
  const [baseTranscript, setBaseTranscript] = useState('');
  const [locationAttempts, setLocationAttempts] = useState(0);
  const [detectedLanguageCode, setDetectedLanguageCode] = useState('hi-IN');
  const [detectedLanguageName, setDetectedLanguageName] = useState('हिंदी · Hindi');
  const [followUpQuestion, setFollowUpQuestion] = useState(LOCATION_FOLLOWUP_HINDI);
  const [callerLocationExample, setCallerLocationExample] = useState('');
  const [pendingRetryInput, setPendingRetryInput] = useState<PendingInput | null>(null);
  const [preservedFollowUpDisplay, setPreservedFollowUpDisplay] = useState<string | null>(null);

  const speakTextRef = useRef<(text: string, langCode?: string) => void>(() => {});
  const stepRef = useRef<AppStep>(step);
  const baseTranscriptRef = useRef<string>(baseTranscript);
  const locationAttemptsRef = useRef<number>(locationAttempts);
  const detectedLangRef = useRef<string>(detectedLanguageCode);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(savedRequests));
    } catch {
      // Ignore storage quota errors in restricted browsing modes
    }
  }, [savedRequests]);

  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  useEffect(() => {
    baseTranscriptRef.current = baseTranscript;
  }, [baseTranscript]);

  useEffect(() => {
    locationAttemptsRef.current = locationAttempts;
  }, [locationAttempts]);

  useEffect(() => {
    detectedLangRef.current = detectedLanguageCode;
  }, [detectedLanguageCode]);

  useEffect(() => {
    let active = true;
    fetch('/api/health', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { demoMode?: boolean } | null) => {
        if (active && data && typeof data.demoMode === 'boolean') {
          setIsDemoMode(data.demoMode);
        }
      })
      .catch(() => {
        // Ignore transient health check errors on initial boot
      });
    return () => {
      active = false;
    };
  }, []);

  const sendToGemini = useCallback(
    async (
      input: PendingInput,
      previousContext: string,
      preferredLanguageCode: string,
    ): Promise<{ report: EmergencyReport; latestTranscript: string }> => {
      const maxAttempts = 2; // Initial request + 1 automatic retry if network/JSON fails

      const bodyPayload =
        input.kind === 'audio'
          ? {
              audioBase64: input.audio.audioBase64,
              mimeType: input.audio.mimeType,
              ...(previousContext ? { previousContext } : {}),
              ...(preferredLanguageCode ? { preferredLanguageCode } : {}),
            }
          : {
              transcript: input.text,
              ...(previousContext ? { previousContext } : {}),
              ...(preferredLanguageCode ? { preferredLanguageCode } : {}),
            };

      let lastServerError = FRIENDLY_API_ERROR;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          const response = await fetch('/api/analyze-emergency', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify(bodyPayload),
          });

          const contentType = response.headers.get('content-type') || '';
          const rawBody = await response.text();
          const payload =
            contentType.includes('application/json') || rawBody.trim().startsWith('{')
              ? safeParseJsonObject(rawBody)
              : null;

          // If Gemini explicitly reports silent/inaudible audio, do not retry blindly
          if (response.status === 422 && payload?.code === 'NO_SPEECH') {
            const noSpeechErr = new Error(
              typeof payload.error === 'string'
                ? payload.error
                : 'कोई आवाज़ साफ़ सुनाई नहीं दी। कृपया दोबारा बोलें या लिखें। / No speech heard clearly. Please speak again or type.',
            ) as Error & { noRetry?: boolean };
            noSpeechErr.noRetry = true;
            throw noSpeechErr;
          }

          if (typeof payload?.error === 'string' && payload.error.trim()) {
            lastServerError = payload.error.trim();
          }

          if (response.ok && isValidEmergencyPayload(payload) && payload) {
            if (payload.demoMode === true) {
              setIsDemoMode(true);
            }
            const urgencyNum = Math.round(Number(payload.urgencyScore));
            const urgencyScore = Number.isFinite(urgencyNum)
              ? Math.min(5, Math.max(1, urgencyNum))
              : 3;

            const latestTranscript = String(
              payload.transcript || (input.kind === 'text' ? input.text : ''),
            ).trim();
            const fullTranscript = previousContext
              ? `${previousContext} | ${latestTranscript}`
              : latestTranscript;

            const langCode = String(
              payload.detectedLanguageCode || preferredLanguageCode || 'hi-IN',
            ).trim();
            const langName = String(payload.detectedLanguageName || 'हिंदी · Hindi').trim();

            const analyzedReport: EmergencyReport = {
              needType: payload.needType as NeedType,
              peopleCount: String(payload.peopleCount),
              specialCases: String(
                payload.specialCases || 'कोई विशेष मामला नहीं / None mentioned',
              ),
              location: String(payload.location),
              isLocationClear: Boolean(payload.isLocationClear),
              locationNeedsConfirmation: !payload.isLocationClear,
              urgencyScore,
              spokenSummary: String(payload.spokenSummary),
              englishSummary: String(
                payload.englishSummary || 'Emergency request received. Please verify the details.',
              ),
              originalTranscript: fullTranscript,
              translation_hi:
                typeof payload.translation_hi === 'string'
                  ? payload.translation_hi.trim()
                  : '',
              translation_en:
                typeof payload.translation_en === 'string'
                  ? payload.translation_en.trim()
                  : '',
              detectedLanguageCode: langCode,
              detectedLanguageName: langName,
              locationFollowUpQuestion: String(
                payload.locationFollowUpQuestion || LOCATION_FOLLOWUP_HINDI,
              ),
              callerLocationExample:
                typeof payload.callerLocationExample === 'string'
                  ? payload.callerLocationExample.trim()
                  : '',
              confirmationSpokenMessage: String(
                payload.confirmationSpokenMessage ||
                  'आपकी जानकारी पक्की हो गई है। कृपया शांत रहें और ज़रूरत हो तो 112 पर कॉल करें।',
              ),
            };

            return { report: analyzedReport, latestTranscript };
          }
        } catch (err) {
          if (
            typeof err === 'object' &&
            err !== null &&
            'noRetry' in err &&
            (err as { noRetry?: boolean }).noRetry
          ) {
            throw err;
          }
        }

        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      }

      throw new Error(lastServerError);
    },
    [],
  );

  const finalizeUnconfirmedLocationCard = useCallback((rawReport: EmergencyReport) => {
    const finalized: EmergencyReport = {
      ...rawReport,
      location: LOCATION_PLEASE_CONFIRM_LABEL,
      isLocationClear: false,
      locationNeedsConfirmation: true,
    };
    finalized.englishSummary = buildEnglishSummaryFromReport(finalized);
    // Keep Gemini's spoken summary in user's native language unless Hindi/English builder applies cleanly
    if (
      finalized.detectedLanguageCode.toLowerCase().startsWith('hi') ||
      finalized.detectedLanguageCode.toLowerCase().startsWith('en')
    ) {
      finalized.spokenSummary = buildSpokenSummaryFromReport(finalized);
    }
    return finalized;
  }, []);

  const processSubmission = useCallback(
    async (input: PendingInput) => {
      if (input.kind === 'text' && !input.text.trim()) return;

      const currentStep = stepRef.current;
      const isFollowUp = currentStep === 'location_followup';
      const previousContext = isFollowUp ? baseTranscriptRef.current : '';
      const preferredLanguageCode = isFollowUp ? detectedLangRef.current : '';
      const attemptsSoFar = isFollowUp ? locationAttemptsRef.current : 0;

      // Preserve the user's audio or text answer immediately so Retry never loses it
      setPendingRetryInput(input);
      if (isFollowUp) {
        setPreservedFollowUpDisplay(
          input.kind === 'text'
            ? input.text.trim()
            : 'रिकॉर्ड की गई आवाज़ सुरक्षित है · Recorded voice saved',
        );
      } else if (input.kind === 'text') {
        setDisplayedTranscript(input.text.trim());
      } else {
        setDisplayedTranscript('आपकी आवाज़ समझ रहे हैं... / Transcribing your voice...');
      }

      setApiError(null);
      setIsAnalyzing(true);

      try {
        const { report: analyzed, latestTranscript } = await sendToGemini(
          input,
          previousContext,
          preferredLanguageCode,
        );

        const combinedTranscript = previousContext
          ? `${previousContext} | ${latestTranscript}`
          : latestTranscript;

        setDisplayedTranscript(latestTranscript);
        setBaseTranscript(combinedTranscript);
        baseTranscriptRef.current = combinedTranscript;

        setDetectedLanguageCode(analyzed.detectedLanguageCode);
        detectedLangRef.current = analyzed.detectedLanguageCode;
        setDetectedLanguageName(analyzed.detectedLanguageName);
        setFollowUpQuestion(analyzed.locationFollowUpQuestion);
        setCallerLocationExample(analyzed.callerLocationExample || '');
        setReferenceId(generateReferenceId());
        setPendingRetryInput(null);
        setPreservedFollowUpDisplay(null);

        if (analyzed.isLocationClear) {
          const confirmedLocReport: EmergencyReport = {
            ...analyzed,
            locationNeedsConfirmation: false,
          };
          setReport(confirmedLocReport);
          setStep('review');
          stepRef.current = 'review';
          setLocationAttempts(0);
          locationAttemptsRef.current = 0;
          speakTextRef.current(
            confirmedLocReport.spokenSummary,
            confirmedLocReport.detectedLanguageCode,
          );
          return;
        }

        // Location is missing or unclear
        if (attemptsSoFar < MAX_LOCATION_FOLLOWUPS) {
          const nextAttempt = attemptsSoFar + 1;
          setReport(analyzed);
          setLocationAttempts(nextAttempt);
          locationAttemptsRef.current = nextAttempt;
          setStep('location_followup');
          stepRef.current = 'location_followup';
          speakTextRef.current(analyzed.locationFollowUpQuestion, analyzed.detectedLanguageCode);
          return;
        }

        // Already asked 2 follow-up questions and location is still unclear
        const fallbackCard = finalizeUnconfirmedLocationCard(analyzed);
        setReport(fallbackCard);
        setStep('review');
        stepRef.current = 'review';
        speakTextRef.current(fallbackCard.spokenSummary, fallbackCard.detectedLanguageCode);
      } catch (err) {
        if (
          typeof err === 'object' &&
          err !== null &&
          'noRetry' in err &&
          (err as { noRetry?: boolean }).noRetry
        ) {
          setPendingRetryInput(null);
          setPreservedFollowUpDisplay(null);
          if (!isFollowUp) setDisplayedTranscript('');
          setApiError(err instanceof Error ? err.message : FRIENDLY_API_ERROR);
        } else {
          if (!isFollowUp && input.kind === 'audio') {
            setDisplayedTranscript('रिकॉर्ड की गई आवाज़ सुरक्षित है · Recorded voice saved');
          }
          setApiError(err instanceof Error && err.message ? err.message : FRIENDLY_API_ERROR);
        }
      } finally {
        setIsAnalyzing(false);
      }
    },
    [finalizeUnconfirmedLocationCard, sendToGemini],
  );

  const {
    isRecording,
    audioLevel,
    recordingSeconds,
    recorderError,
    setRecorderError,
    isSpeaking,
    isLoadingSpeech,
    ttsUnavailable,
    isRecorderSupported,
    unlockAudio,
    startRecording,
    stopRecording,
    cancelRecording,
    speakText,
    stopSpeaking,
  } = useVoiceRecorder({
    silenceDurationMs: 2000,
    onRecordingComplete: (audio) => {
      void processSubmission({ kind: 'audio', audio });
    },
  });

  useEffect(() => {
    speakTextRef.current = speakText;
  }, [speakText]);

  const handleMicTap = () => {
    unlockAudio();
    setApiError(null);
    setRecorderError(null);
    if (isAnalyzing) return;

    if (isRecording) {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  const handleRetrySubmission = () => {
    unlockAudio();
    if (!pendingRetryInput || isAnalyzing) return;
    setApiError(null);
    setRecorderError(null);
    void processSubmission(pendingRetryInput);
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!manualText.trim() || isAnalyzing) return;
    await processSubmission({ kind: 'text', text: manualText.trim() });
  };

  const handleSampleClick = async (sampleText: string) => {
    unlockAudio();
    if (isAnalyzing) return;
    setManualText(sampleText);
    await processSubmission({ kind: 'text', text: sampleText });
  };

  const handleManualLocationAnswer = async (locationAnswer: string) => {
    unlockAudio();
    if (!locationAnswer.trim() || isAnalyzing) return;
    await processSubmission({ kind: 'text', text: locationAnswer.trim() });
  };

  const handleSkipFollowUpToCard = () => {
    unlockAudio();
    cancelRecording();
    stopSpeaking();
    setPendingRetryInput(null);
    setPreservedFollowUpDisplay(null);
    if (!report) {
      setStep('home');
      return;
    }
    const fallbackCard = finalizeUnconfirmedLocationCard(report);
    setReport(fallbackCard);
    setStep('review');
    stepRef.current = 'review';
    speakText(fallbackCard.spokenSummary, fallbackCard.detectedLanguageCode);
  };

  const handleConfirmYes = () => {
    unlockAudio();
    stopSpeaking();
    setStep('confirmed');
    if (report) {
      const coords = resolveDelhiCoords(report.location);
      const newEntry: DashboardRequest = {
        id: referenceId,
        referenceId,
        needType: report.needType,
        peopleCount: report.peopleCount,
        specialCases: report.specialCases,
        location: report.location,
        locationNeedsConfirmation: report.locationNeedsConfirmation,
        urgencyScore: report.urgencyScore,
        originalTranscript: report.originalTranscript,
        translation_hi: report.translation_hi?.trim() || undefined,
        translation_en: report.translation_en?.trim() || undefined,
        detectedLanguageCode: report.detectedLanguageCode,
        detectedLanguageName: report.detectedLanguageName,
        createdAt: new Date().toISOString(),
        status: 'new',
        coords,
      };
      setSavedRequests((prev) => {
        const existingIdx = prev.findIndex((item) => item.id === referenceId);
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = {
            ...newEntry,
            status: prev[existingIdx].status,
            createdAt: prev[existingIdx].createdAt,
          };
          return updated;
        }
        return [newEntry, ...prev];
      });
      speakText(report.confirmationSpokenMessage, report.detectedLanguageCode);
    }
  };

  const handleUpdateRequestStatus = (id: string, status: RequestStatus) => {
    setSavedRequests((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item)),
    );
  };

  const handleSaveRequestTranslation = (
    id: string,
    updates: {
      translation_hi: string;
      translation_en: string;
      location?: string;
      specialCases?: string;
    },
  ) => {
    setSavedRequests((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextLocation =
          updates.location && !item.locationNeedsConfirmation
            ? updates.location
            : item.location;
        const nextCoords =
          updates.location && item.coords.approximate
            ? resolveDelhiCoords(nextLocation)
            : item.coords;
        return {
          ...item,
          translation_hi: updates.translation_hi,
          translation_en: updates.translation_en,
          location: nextLocation,
          coords: nextCoords,
          ...(updates.specialCases ? { specialCases: updates.specialCases } : {}),
        };
      }),
    );
  };

  const handleLoadDemoData = () => {
    const demoItems = createDelhiDemoRequests();
    setSavedRequests((prev) => {
      const nonDemo = prev.filter((item) => !item.isDemo);
      return [...nonDemo, ...demoItems];
    });
  };

  const handleClearAllRequests = () => {
    setSavedRequests([]);
  };

  const handleOpenDashboard = () => {
    cancelRecording();
    stopSpeaking();
    setActiveView('dashboard');
  };

  const handleOpenCaller = () => {
    setActiveView('caller');
  };

  const handleEditOpen = () => {
    stopSpeaking();
    setStep('editing');
  };

  const handleEditSave = (updated: EmergencyReport) => {
    unlockAudio();
    setReport(updated);
    setStep('review');
    speakText(updated.spokenSummary, updated.detectedLanguageCode);
  };

  const handleResetToSpeak = () => {
    cancelRecording();
    stopSpeaking();
    setApiError(null);
    setRecorderError(null);
    setReport(null);
    setDisplayedTranscript('');
    setManualText('');
    setBaseTranscript('');
    baseTranscriptRef.current = '';
    setLocationAttempts(0);
    locationAttemptsRef.current = 0;
    setDetectedLanguageCode('hi-IN');
    detectedLangRef.current = 'hi-IN';
    setDetectedLanguageName('हिंदी · Hindi');
    setFollowUpQuestion(LOCATION_FOLLOWUP_HINDI);
    setCallerLocationExample('');
    setPendingRetryInput(null);
    setPreservedFollowUpDisplay(null);
    setIsAnalyzing(false);
    setStep('home');
    stepRef.current = 'home';
    setActiveView('caller');
  };

  const combinedError = apiError || recorderError;
  const canRetryCurrent = Boolean(apiError && pendingRetryInput);
  const activeIncidentCount = savedRequests.filter((r) => r.status !== 'resolved').length;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F5F5F2] text-[#0A0A0A]">
      {/* Compact Single-Row Top Bar (<= 15% mobile height) */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b-2 border-[#0A0A0A]">
        <div className="max-w-5xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={handleResetToSpeak}
            className="text-lg sm:text-2xl font-extrabold tracking-tight text-[#0A0A0A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            कोई है · Koi Hai
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {activeView === 'caller' ? (
              <button
                type="button"
                onClick={handleOpenDashboard}
                className="min-h-[40px] px-2.5 sm:px-3.5 py-1.5 rounded-xl bg-[#F5F5F2] hover:bg-neutral-200 text-[#0A0A0A] border-2 border-[#0A0A0A] text-xs sm:text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
              >
                <LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">राहत डैशबोर्ड / Responder</span>
                <span className="sm:hidden">राहत / Relief</span>
                {activeIncidentCount > 0 && (
                  <span className="text-[#B91C1C]">({activeIncidentCount})</span>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenCaller}
                className="min-h-[40px] px-2.5 sm:px-3.5 py-1.5 rounded-xl bg-[#C81E1E] hover:bg-[#B91C1C] text-white border-2 border-[#0A0A0A] text-xs sm:text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Mic className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>बोलो / Speak</span>
              </button>
            )}

            <a
              href="tel:112"
              className="min-h-[40px] px-2.5 sm:px-3.5 py-1.5 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums"
            >
              <PhoneCall className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>112</span>
            </a>
          </div>
        </div>
      </header>

      {/* Demo Mode Yellow Banner (shown when GEMINI_API_KEY is not set) */}
      {isDemoMode && (
        <div
          role="status"
          className="w-full bg-[#FEF08A] text-[#0A0A0A] border-b-2 border-[#0A0A0A] px-4 py-2.5"
        >
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2.5 text-sm sm:text-base font-extrabold">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Gemini API key not set. Running in Demo Mode.</span>
            </div>

            {activeView === 'caller' && step === 'home' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() =>
                    void handleSampleClick(
                      'हम चार लोग हैं, घर की छत पर फँसे हैं, बाढ़ का पानी बढ़ रहा है, एक छोटा बच्चा है, तुरंत मदद चाहिए।',
                    )
                  }
                  className="min-h-[36px] px-3 py-1 rounded-lg bg-[#0A0A0A] text-white text-xs sm:text-sm font-extrabold hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                >
                  हिंदी बाढ़ / Hindi Flood
                </button>
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() =>
                    void handleSampleClick(
                      'சாலையில் பெரிய விபத்து நடந்துள்ளது, இரண்டு பேர் காயமடைந்துள்ளனர், ஒருவருக்கு அதிக ரத்தம் போகிறது, உடனே ஆம்புலன்ஸ் வேண்டும்.',
                    )
                  }
                  className="min-h-[36px] px-3 py-1 rounded-lg bg-[#0A0A0A] text-white text-xs sm:text-sm font-extrabold hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                >
                  தமிழ் விபத்து / Tamil Accident
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main
        className={`flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col ${
          activeView === 'caller' ? 'justify-center' : 'justify-start'
        }`}
      >
        {activeView === 'dashboard' ? (
          <ResponderDashboard
            requests={savedRequests}
            onUpdateStatus={handleUpdateRequestStatus}
            onSaveTranslation={handleSaveRequestTranslation}
            onLoadDemoData={handleLoadDemoData}
            onClearAll={handleClearAllRequests}
          />
        ) : (
          <>
        {step === 'home' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Primary Voice Focal Column */}
            <section className="lg:col-span-7 flex flex-col items-center text-center">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-[#0A0A0A] leading-tight max-w-xl [text-wrap:balance]">
                आपातकालीन मदद के लिए बोलें
              </h1>
              <p className="text-lg sm:text-xl font-bold text-[#334155] mt-2">
                अपनी भाषा में बोलें / Speak in your language
              </p>

              {/* Big Round Microphone Button */}
              <div className="relative my-8 sm:my-10 flex items-center justify-center">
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
                  onClick={handleMicTap}
                  disabled={isAnalyzing}
                  aria-pressed={isRecording}
                  aria-label={isRecording ? 'Stop recording' : 'Bolo / Speak'}
                  className={`relative z-10 w-56 h-56 sm:w-64 sm:h-64 rounded-full border-4 border-[#0A0A0A] flex flex-col items-center justify-center gap-2 text-white shadow-lg transition-transform duration-150 cursor-pointer select-none active:scale-[0.96] disabled:opacity-90 disabled:cursor-wait ${
                    isAnalyzing
                      ? 'bg-[#0A0A0A]'
                      : isRecording
                        ? 'bg-[#991B1B]'
                        : 'bg-[#C81E1E] hover:bg-[#B91C1C]'
                  }`}
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-16 h-16 animate-spin" aria-hidden="true" />
                      <span className="text-2xl font-extrabold mt-1">समझ रहे हैं...</span>
                      <span className="text-base font-bold text-neutral-200">Analyzing...</span>
                    </>
                  ) : isRecording ? (
                    <>
                      <Square className="w-14 h-14 fill-white" aria-hidden="true" />
                      <span className="text-2xl sm:text-3xl font-extrabold mt-1">रुकें / Stop</span>
                      <span className="text-base font-bold text-white/90 tabular-nums">
                        रिकॉर्डिंग · 0:{String(recordingSeconds).padStart(2, '0')}
                      </span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-16 h-16 stroke-[2.5]" aria-hidden="true" />
                      <span className="text-3xl sm:text-4xl font-extrabold leading-none mt-1">
                        बोलो
                      </span>
                      <span className="text-xl sm:text-2xl font-extrabold tracking-tight">
                        Bolo / Speak
                      </span>
                    </>
                  )}
                </button>
              </div>

              <p className="text-base sm:text-lg font-bold text-[#334155] max-w-md">
                {isRecording
                  ? 'रुकें दबाएं या 2 सेकंड चुप रहने पर अपने आप भेजा जाएगा / Tap Stop or pause 2s to send'
                  : 'बटन दबाएं और अपनी भाषा में बोलें / Tap the button and speak in your language'}
              </p>
            </section>

            {/* Voice Activity / Transcript + Type Fallback Column */}
            <section className="lg:col-span-5 flex flex-col gap-5">
              {/* Transcript & Recording Panel */}
              <div
                aria-live="polite"
                className="w-full min-h-[180px] bg-white border-2 border-[#0A0A0A] rounded-3xl p-5 sm:p-6 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-300">
                  <span className="text-base font-extrabold text-[#0A0A0A]">
                    आपके शब्द / Transcript
                  </span>
                  <span className="text-sm font-bold text-[#334155]">
                    {isRecording
                      ? 'रिकॉर्डिंग / Recording'
                      : isAnalyzing
                        ? 'जाँच / Processing'
                        : 'तैयार / Ready'}
                  </span>
                </div>

                <div className="py-4 flex-1 flex flex-col justify-center">
                  {isRecording ? (
                    <div className="space-y-3">
                      <p className="text-xl font-extrabold text-[#B91C1C]">
                        आपकी आवाज़ रिकॉर्ड हो रही है... / Listening to your voice...
                      </p>
                      <div className="h-3.5 w-full bg-neutral-200 rounded-full overflow-hidden border border-[#0A0A0A]">
                        <div
                          className="h-full bg-[#C81E1E] transition-transform duration-75 origin-left"
                          style={{ transform: `scaleX(${Math.max(0.06, audioLevel)})` }}
                        />
                      </div>
                      <p className="text-sm font-bold text-[#334155]">
                        2 सेकंड चुप रहने पर अपने आप रुकेगा / Auto-stops after 2 seconds of silence
                      </p>
                    </div>
                  ) : displayedTranscript ? (
                    <p className="text-2xl sm:text-3xl font-extrabold text-[#0A0A0A] leading-snug">
                      {displayedTranscript}
                    </p>
                  ) : (
                    <div className="space-y-2 text-[#334155]">
                      <p className="text-lg font-bold text-[#0A0A0A]">
                        यह बताएं / Tell us clearly:
                      </p>
                      <p className="text-base font-bold">
                        मदद का प्रकार · कितने लोग · बच्चे/बुजुर्ग/घायल · आपका स्थान
                      </p>
                      <p className="text-sm font-medium">
                        Type of help · Number of people · Special cases · Location
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Friendly Error Banner + Retry Button */}
              {combinedError && (
                <div
                  role="alert"
                  className="bg-[#FEF2F2] border-2 border-[#B91C1C] rounded-2xl p-4 space-y-3 text-[#7F1D1D]"
                >
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-6 h-6 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="text-base sm:text-lg font-extrabold leading-snug">
                      {combinedError}
                    </p>
                  </div>

                  {canRetryCurrent && (
                    <button
                      type="button"
                      onClick={handleRetrySubmission}
                      disabled={isAnalyzing}
                      className="min-h-[54px] w-full px-5 py-3 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 disabled:opacity-50 text-white font-extrabold text-lg flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
                    >
                      <RotateCcw className="w-5 h-5" aria-hidden="true" />
                      <span>दोबारा कोशिश करें / Retry</span>
                    </button>
                  )}
                </div>
              )}

              {/* Accessible Type Fallback Toggle & Panel */}
              <div className="bg-white border-2 border-neutral-300 rounded-2xl p-4">
                {!showTextInput && isRecorderSupported ? (
                  <button
                    type="button"
                    onClick={() => setShowTextInput(true)}
                    className="min-h-[48px] w-full flex items-center justify-center gap-2.5 text-base font-extrabold text-[#0A0A0A] hover:underline cursor-pointer"
                  >
                    <Keyboard className="w-5 h-5" aria-hidden="true" />
                    <span>बोल नहीं सकते? लिखकर बताएं / Can’t speak? Type instead</span>
                  </button>
                ) : (
                  <form onSubmit={handleManualSubmit} className="space-y-3">
                    <label
                      htmlFor="manual-emergency-input"
                      className="block text-base font-extrabold text-[#0A0A0A]"
                    >
                      लिखकर मदद माँगें / Type your emergency in any language
                    </label>
                    <textarea
                      id="manual-emergency-input"
                      rows={3}
                      value={manualText}
                      onChange={(e) => setManualText(e.target.value)}
                      disabled={isAnalyzing}
                      placeholder="अपनी भाषा में लिखें... / Type in your language..."
                      className="w-full px-4 py-3 rounded-xl border-2 border-[#0A0A0A] bg-[#F5F5F2] text-lg font-bold text-[#0A0A0A]"
                    />

                    <button
                      type="submit"
                      disabled={isAnalyzing || !manualText.trim()}
                      className="min-h-[54px] w-full px-5 py-3 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 disabled:opacity-50 text-white font-extrabold text-lg flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Send className="w-5 h-5" aria-hidden="true" />
                      <span>भेजें / Send</span>
                    </button>

                    <div className="pt-2 border-t border-neutral-200">
                      <p className="text-sm font-bold text-[#334155] mb-2">
                        उदाहरण आज़माएं / Try a sample:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {SAMPLE_PROMPTS.map((sample) => (
                          <button
                            key={sample.label}
                            type="button"
                            disabled={isAnalyzing}
                            onClick={() => void handleSampleClick(sample.text)}
                            className="min-h-[44px] px-3 py-1.5 rounded-xl border border-[#0A0A0A] bg-[#F5F5F2] hover:bg-neutral-200 text-sm font-bold text-[#0A0A0A] cursor-pointer"
                          >
                            {sample.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </form>
                )}
              </div>
            </section>
          </div>
        )}

        {step === 'location_followup' && (
          <LocationFollowUp
            attemptNumber={locationAttempts}
            followUpQuestion={followUpQuestion}
            callerLocationExample={callerLocationExample}
            detectedLanguageCode={detectedLanguageCode}
            detectedLanguageName={detectedLanguageName}
            originalTranscript={baseTranscript}
            preservedAnswerLabel={preservedFollowUpDisplay}
            isRecording={isRecording}
            audioLevel={audioLevel}
            recordingSeconds={recordingSeconds}
            isAnalyzing={isAnalyzing}
            isSpeaking={isSpeaking}
            isLoadingSpeech={isLoadingSpeech}
            ttsUnavailable={ttsUnavailable}
            errorMessage={combinedError}
            canRetry={canRetryCurrent}
            isRecorderSupported={isRecorderSupported}
            onMicTap={handleMicTap}
            onRetry={handleRetrySubmission}
            onReplayQuestion={() => speakText(followUpQuestion, detectedLanguageCode)}
            onStopAudio={stopSpeaking}
            onManualLocationSubmit={(answer) => void handleManualLocationAnswer(answer)}
            onSkipToCard={handleSkipFollowUpToCard}
          />
        )}

        {step === 'review' && report && (
          <div className="max-w-3xl mx-auto w-full">
            <EmergencyCard
              report={report}
              isSpeaking={isSpeaking}
              isLoadingSpeech={isLoadingSpeech}
              ttsUnavailable={ttsUnavailable}
              onReplayAudio={() => speakText(report.spokenSummary, report.detectedLanguageCode)}
              onStopAudio={stopSpeaking}
              onConfirmYes={handleConfirmYes}
              onEdit={handleEditOpen}
              onSpeakAgain={handleResetToSpeak}
            />
          </div>
        )}

        {step === 'editing' && report && (
          <div className="max-w-3xl mx-auto w-full">
            <EditEmergencyForm
              report={report}
              onSave={handleEditSave}
              onCancel={() => setStep('review')}
            />
          </div>
        )}

        {step === 'confirmed' && report && (
          <div className="max-w-3xl mx-auto w-full">
            <ConfirmedReport
              report={report}
              referenceId={referenceId}
              isSpeaking={isSpeaking}
              isLoadingSpeech={isLoadingSpeech}
              ttsUnavailable={ttsUnavailable}
              onReplayAudio={() =>
                speakText(report.confirmationSpokenMessage, report.detectedLanguageCode)
              }
              onStopAudio={stopSpeaking}
              onEdit={handleEditOpen}
              onNewRequest={handleResetToSpeak}
              onOpenDashboard={handleOpenDashboard}
            />
          </div>
        )}
          </>
        )}
      </main>
    </div>
  );
}
