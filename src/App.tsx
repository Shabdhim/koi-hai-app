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
  WifiOff,
} from 'lucide-react';
import { ConfirmedReport } from './components/ConfirmedReport';
import { EditEmergencyForm } from './components/EditEmergencyForm';
import { EmergencyCard, VoiceConfirmPhase } from './components/EmergencyCard';
import { LocationFollowUp } from './components/LocationFollowUp';
import { OfflineEmergencyButtons } from './components/OfflineEmergencyButtons';
import { ResponderDashboard } from './components/ResponderDashboard';
import { SosGpsStatus, SosTrappedLocator } from './components/SosTrappedLocator';
import { formatBilingual, getCallerUiStrings } from './data/callerTranslations';
import { createDelhiDemoRequests, resolveDelhiCoords } from './data/delhiDemoData';
import {
  findNearestHelp,
  formatDistanceKm,
  NearestHelpRouting,
} from './data/emergencyFacilities';
import {
  clearOfflineQueue,
  clearReportsOnServer,
  enqueueOfflinePatch,
  enqueueOfflineReport,
  fetchReportsFromServer,
  flushOfflineQueue,
  getPendingSyncIds,
  loadDemoReportsOnServer,
  loadOfflineQueue,
  mergeServerAndOfflineReports,
  patchReportOnServer,
  postReportToServer,
  removeOfflineReport,
} from './utils/reportsSync';
import {
  OfflineEmergencyKind,
  analyzeWithOfflineKeywords,
  buildOfflineButtonReport,
} from './utils/offlineFallback';
import {
  buildNaturalNearestHelpSpeech,
  buildNaturalSpeechSummary,
  toNaturalSpeechText,
} from './utils/speechFormatter';
import {
  RecordedAudioPayload,
  SpeakTextOptions,
  StartRecordingOptions,
  useVoiceRecorder,
} from './hooks/useVoiceRecorder';
import {
  formatGpsLocationLabel,
  getCurrentGpsPosition,
  isSosOnlyUtterance,
  startSosSiren,
  stopSosSiren,
  unlockSosSirenAudio,
} from './utils/sosSiren';
import {
  CONFIRMATION_MESSAGE_HINDI,
  DashboardRequest,
  DelhiCoords,
  EmergencyReport,
  LOCATION_FOLLOWUP_HINDI,
  LOCATION_PLEASE_CONFIRM_LABEL,
  MAX_LOCATION_FOLLOWUPS,
  NeedType,
  OfflineModeSource,
  RequestStatus,
  buildEnglishSummaryFromReport,
  buildHindiSummaryFromReport,
  buildSpokenSummaryFromReport,
} from './types/emergency';

type AppStep =
  | 'home'
  | 'location_followup'
  | 'review'
  | 'editing'
  | 'confirmed'
  | 'offline_buttons'
  | 'sos_trapped';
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

function buildConfirmationSpeech(targetReport: EmergencyReport): {
  spokenText: string;
  hindiFallbackText: string;
  nearestHelp: NearestHelpRouting | null;
} {
  const baseConfirmLocal = toNaturalSpeechText(
    targetReport.speechConfirmationMessage || targetReport.confirmationSpokenMessage,
    targetReport.detectedLanguageCode,
  );
  const baseConfirmHindi = toNaturalSpeechText(
    'ठीक है, आपकी जानकारी पक्की हो गई है। आप शांत रहें, मदद भेजी जा रही है। ज़रूरत हो तो एक एक दो पर कॉल करें।',
    'hi-IN',
  );

  const coords = resolveDelhiCoords(targetReport.location);
  if (!coords) {
    return {
      spokenText: baseConfirmLocal,
      hindiFallbackText: baseConfirmHindi,
      nearestHelp: null,
    };
  }
  const nearestHelp = findNearestHelp(coords, targetReport);
  const nearestLocalLine = buildNaturalNearestHelpSpeech(
    nearestHelp.primary.facility.name,
    nearestHelp.primary.distanceKm,
    targetReport.detectedLanguageCode,
  );
  const nearestHindiLine = buildNaturalNearestHelpSpeech(
    nearestHelp.primary.facility.name,
    nearestHelp.primary.distanceKm,
    'hi-IN',
  );

  return {
    spokenText: `${baseConfirmLocal} ${nearestLocalLine}`,
    hindiFallbackText: `${baseConfirmHindi} ${nearestHindiLine}`,
    nearestHelp,
  };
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
          typeof (item as DashboardRequest).needType === 'string',
      )
      .map((item) => {
        const req = item as unknown as DashboardRequest & {
          transcriptHindi?: string;
          transcriptEnglish?: string;
        };
        const translation_hi = (req.translation_hi || req.transcriptHindi || '').trim() || undefined;
        const translation_en =
          (req.translation_en || req.transcriptEnglish || '').trim() || undefined;
        const rawCoords = req.coords;
        let coords: DashboardRequest['coords'] = null;
        if (
          rawCoords &&
          typeof rawCoords.lat === 'number' &&
          typeof rawCoords.lng === 'number' &&
          !rawCoords.approximate
        ) {
          coords = rawCoords;
        } else if (req.location) {
          coords = resolveDelhiCoords(req.location);
        }
        return {
          ...req,
          coords,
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
  const [isOfflineModeActive, setIsOfflineModeActive] = useState(false);
  const [savedRequests, setSavedRequests] = useState<DashboardRequest[]>(() => loadSavedRequests());
  const [pendingSyncIds, setPendingSyncIds] = useState<string[]>(() =>
    getPendingSyncIds(loadOfflineQueue()),
  );
  const [newlyArrivedIds, setNewlyArrivedIds] = useState<string[]>([]);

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
  const [isLandmarkClarification, setIsLandmarkClarification] = useState(false);
  const [detectedLanguageCode, setDetectedLanguageCode] = useState('hi-IN');
  const [detectedLanguageName, setDetectedLanguageName] = useState('हिंदी · Hindi');
  const [followUpQuestion, setFollowUpQuestion] = useState(LOCATION_FOLLOWUP_HINDI);
  const [speechFollowUpQuestion, setSpeechFollowUpQuestion] = useState(
    'घबराएं नहीं। आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?',
  );
  const [callerLocationExample, setCallerLocationExample] = useState('');
  const [pendingRetryInput, setPendingRetryInput] = useState<PendingInput | null>(null);
  const [preservedFollowUpDisplay, setPreservedFollowUpDisplay] = useState<string | null>(null);
  const [voiceConfirmPhase, setVoiceConfirmPhase] = useState<VoiceConfirmPhase>('idle');
  const [lastVoiceConfirmHeard, setLastVoiceConfirmHeard] = useState<string | null>(null);
  const [voiceConfirmNotice, setVoiceConfirmNotice] = useState<string | null>(null);
  const [voiceConfirmError, setVoiceConfirmError] = useState<string | null>(null);
  const [pendingVoiceConfirmRetry, setPendingVoiceConfirmRetry] = useState<{
    mode: 'confirm' | 'correction';
    input: PendingInput;
  } | null>(null);
  const [isChangingLanguage, setIsChangingLanguage] = useState(false);
  const [isAutoStartBlocked, setIsAutoStartBlocked] = useState(false);
  const [sosReportId, setSosReportId] = useState<string | null>(null);
  const [isSosSirenActive, setIsSosSirenActive] = useState(false);
  const [sosGpsStatus, setSosGpsStatus] = useState<SosGpsStatus>('acquiring');
  const [sosCoords, setSosCoords] = useState<DelhiCoords | null>(null);
  const [sosLocationLabel, setSosLocationLabel] = useState('स्थान अपुष्ट / Location unconfirmed');
  const [sosLastGpsUpdatedAt, setSosLastGpsUpdatedAt] = useState<string | null>(null);

  const confirmedSectionRef = useRef<HTMLDivElement | null>(null);
  const homeMicContainerRef = useRef<HTMLDivElement | null>(null);
  const homeErrorRef = useRef<HTMLDivElement | null>(null);
  const sosActiveRef = useRef<boolean>(false);
  const sosReportIdRef = useRef<string | null>(null);
  const sosGpsIntervalRef = useRef<number | null>(null);
  const speakTextRef = useRef<
    (text: string, langCode?: string, options?: SpeakTextOptions) => void
  >(() => {});
  const startRecordingRef = useRef<(options?: StartRecordingOptions) => Promise<boolean>>(
    async () => false,
  );
  const cancelRecordingRef = useRef<() => void>(() => {});
  const stopSpeakingRef = useRef<() => void>(() => {});
  const stepRef = useRef<AppStep>(step);
  const reportRef = useRef<EmergencyReport | null>(report);
  const referenceIdRef = useRef<string>(referenceId);
  const voiceConfirmPhaseRef = useRef<VoiceConfirmPhase>(voiceConfirmPhase);
  const unclearConfirmCountRef = useRef<number>(0);
  const speechFailureCountRef = useRef<number>(0);
  const isOfflineModeActiveRef = useRef<boolean>(false);
  const baseTranscriptRef = useRef<string>(baseTranscript);
  const locationAttemptsRef = useRef<number>(locationAttempts);
  const isLandmarkClarificationRef = useRef<boolean>(false);
  const hasAskedLandmarkClarificationRef = useRef<boolean>(false);
  const detectedLangRef = useRef<string>(detectedLanguageCode);
  const hasLoadedServerOnceRef = useRef<boolean>(false);
  const knownReportIdsRef = useRef<Set<string>>(new Set());
  const highlightTimersRef = useRef<Record<string, number>>({});
  const syncInFlightRef = useRef<boolean>(false);

  const triggerHighlightForNewIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setNewlyArrivedIds((prev) => Array.from(new Set([...prev, ...ids])));
    for (const id of ids) {
      if (highlightTimersRef.current[id]) {
        window.clearTimeout(highlightTimersRef.current[id]);
      }
      highlightTimersRef.current[id] = window.setTimeout(() => {
        setNewlyArrivedIds((prev) => prev.filter((item) => item !== id));
        delete highlightTimersRef.current[id];
      }, 3600);
    }
  }, []);

  const syncWithServer = useCallback(async () => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    try {
      // First flush any locally queued offline reports or status updates
      const { queue: afterFlush } = await flushOfflineQueue();
      setPendingSyncIds(getPendingSyncIds(afterFlush));

      const serverReports = await fetchReportsFromServer();
      const latestQueue = loadOfflineQueue();
      setPendingSyncIds(getPendingSyncIds(latestQueue));
      const merged = mergeServerAndOfflineReports(serverReports, latestQueue);

      if (!hasLoadedServerOnceRef.current) {
        hasLoadedServerOnceRef.current = true;
        knownReportIdsRef.current = new Set(merged.map((item) => item.id));
      } else {
        const brandNewIds: string[] = [];
        for (const item of merged) {
          if (!knownReportIdsRef.current.has(item.id)) {
            knownReportIdsRef.current.add(item.id);
            brandNewIds.push(item.id);
          }
        }
        if (brandNewIds.length > 0) {
          triggerHighlightForNewIds(brandNewIds);
        }
      }

      setSavedRequests(merged);
    } catch {
      // Server temporarily unreachable — keep localStorage backup visible
    } finally {
      syncInFlightRef.current = false;
    }
  }, [triggerHighlightForNewIds]);

  useEffect(() => {
    void syncWithServer();
  }, [syncWithServer]);

  useEffect(() => {
    const handleOnline = () => {
      void syncWithServer();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [syncWithServer]);

  useEffect(() => {
    if (activeView !== 'dashboard' && pendingSyncIds.length === 0) return;
    const intervalId = window.setInterval(() => {
      void syncWithServer();
    }, 3000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeView, pendingSyncIds.length, syncWithServer]);

  useEffect(() => {
    return () => {
      for (const timer of Object.values(highlightTimersRef.current)) {
        window.clearTimeout(timer);
      }
      highlightTimersRef.current = {};
      if (sosGpsIntervalRef.current !== null) {
        window.clearInterval(sosGpsIntervalRef.current);
        sosGpsIntervalRef.current = null;
      }
      sosActiveRef.current = false;
      stopSosSiren();
    };
  }, []);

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
    reportRef.current = report;
  }, [report]);

  useEffect(() => {
    referenceIdRef.current = referenceId;
  }, [referenceId]);

  useEffect(() => {
    voiceConfirmPhaseRef.current = voiceConfirmPhase;
  }, [voiceConfirmPhase]);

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
    isOfflineModeActiveRef.current = isOfflineModeActive;
  }, [isOfflineModeActive]);

  // Smoothly scroll to the top of the new content whenever the screen/step changes
  // (Skip location_followup and review because they center their spoken question + mic container)
  useEffect(() => {
    if (activeView === 'caller' && (step === 'location_followup' || step === 'review')) {
      return;
    }
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (activeView === 'caller' && step === 'confirmed' && confirmedSectionRef.current) {
          const top = Math.max(
            0,
            confirmedSectionRef.current.getBoundingClientRect().top + window.scrollY - 68,
          );
          window.scrollTo({ top, behavior: 'smooth' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });
    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [step, activeView]);

  // Center the home Speak button when auto-start is blocked on home unclear-retry
  useEffect(() => {
    if (activeView !== 'caller' || step !== 'home' || !isAutoStartBlocked) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        homeMicContainerRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
          inline: 'nearest',
        });
      });
    });
    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [activeView, step, isAutoStartBlocked]);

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
            const offlineMode: OfflineModeSource | undefined =
              payload.offlineMode === 'keyword' || payload.offlineMode === 'button'
                ? payload.offlineMode
                : undefined;
            if (offlineMode) {
              setIsOfflineModeActive(true);
            } else if (!payload.demoMode) {
              setIsOfflineModeActive(false);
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
              speechSummary:
                typeof payload.speechSummary === 'string' && payload.speechSummary.trim()
                  ? payload.speechSummary.trim()
                  : undefined,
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
              speechFollowUpQuestion:
                typeof payload.speechFollowUpQuestion === 'string' &&
                payload.speechFollowUpQuestion.trim()
                  ? payload.speechFollowUpQuestion.trim()
                  : undefined,
              callerLocationExample:
                typeof payload.callerLocationExample === 'string'
                  ? payload.callerLocationExample.trim()
                  : '',
              confirmationSpokenMessage: String(
                payload.confirmationSpokenMessage ||
                  'आपकी जानकारी पक्की हो गई है। कृपया शांत रहें और ज़रूरत हो तो 112 पर कॉल करें।',
              ),
              speechConfirmationMessage:
                typeof payload.speechConfirmationMessage === 'string' &&
                payload.speechConfirmationMessage.trim()
                  ? payload.speechConfirmationMessage.trim()
                  : undefined,
              ...(offlineMode ? { offlineMode } : {}),
            };

            return { report: analyzedReport, latestTranscript };
          }

          if (payload?.demoMode === true) {
            setIsDemoMode(true);
          }

          if (payload?.transcriptionFailed === true || payload?.offlineFallback === true) {
            const offlineErr = new Error(lastServerError) as Error & {
              transcriptionFailed?: boolean;
            };
            offlineErr.transcriptionFailed = true;
            throw offlineErr;
          }

          // Server already ran retry + fallback model on 429/503/504; surface fallback immediately
          if (response.status === 429 || response.status === 503 || response.status === 504) {
            break;
          }
        } catch (err) {
          if (
            typeof err === 'object' &&
            err !== null &&
            (('noRetry' in err && (err as { noRetry?: boolean }).noRetry) ||
              ('transcriptionFailed' in err &&
                (err as { transcriptionFailed?: boolean }).transcriptionFailed))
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
    const keepExistingLoc =
      rawReport.location &&
      rawReport.location.trim() &&
      rawReport.location !== LOCATION_PLEASE_CONFIRM_LABEL &&
      !rawReport.location.toLowerCase().includes('not mentioned') &&
      !rawReport.location.includes('स्थान नहीं बताया');

    const finalized: EmergencyReport = {
      ...rawReport,
      location: keepExistingLoc ? rawReport.location : LOCATION_PLEASE_CONFIRM_LABEL,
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
      finalized.speechSummary = buildNaturalSpeechSummary(finalized);
    }
    return finalized;
  }, []);

  const handleAutoStartBlocked = useCallback(() => {
    setIsAutoStartBlocked(true);
    speakTextRef.current('बटन दबाकर बोलिए।', 'hi-IN', {
      hindiFallbackText: 'बटन दबाकर बोलिए।',
      browserOnly: isOfflineModeActiveRef.current,
    });
  }, []);

  const startLocationAutoListen = useCallback(async () => {
    if (stepRef.current !== 'location_followup') return;
    setIsAutoStartBlocked(false);
    await startRecordingRef.current({
      maxDurationMs: 10000,
      silenceDurationMs: 2000,
      silentNoSpeech: true,
      onBlocked: () => {
        if (stepRef.current === 'location_followup') {
          handleAutoStartBlocked();
        }
      },
    });
  }, [handleAutoStartBlocked]);

  const startLandmarkClarification = useCallback(
    (candidateReport: EmergencyReport) => {
      hasAskedLandmarkClarificationRef.current = true;
      isLandmarkClarificationRef.current = true;
      setIsLandmarkClarification(true);
      setIsAutoStartBlocked(false);
      setReport(candidateReport);
      reportRef.current = candidateReport;
      const { local } = getCallerUiStrings(candidateReport.detectedLanguageCode);
      const promptText = local.landmarkClarificationPrompt;
      setFollowUpQuestion(promptText);
      setSpeechFollowUpQuestion(promptText);
      setStep('location_followup');
      stepRef.current = 'location_followup';
      speakTextRef.current(promptText, candidateReport.detectedLanguageCode, {
        hindiFallbackText: 'कृपया पास की कोई जानी-मानी जगह, सड़क या इलाका बताइए।',
        onFinished: () => {
          if (stepRef.current === 'location_followup' && isLandmarkClarificationRef.current) {
            void startLocationAutoListen();
          }
        },
      });
    },
    [startLocationAutoListen],
  );

  const resetVoiceConfirmState = useCallback((nextPhase: VoiceConfirmPhase = 'idle') => {
    voiceConfirmPhaseRef.current = nextPhase;
    setVoiceConfirmPhase(nextPhase);
    unclearConfirmCountRef.current = 0;
    setLastVoiceConfirmHeard(null);
    setVoiceConfirmNotice(null);
    setVoiceConfirmError(null);
    setPendingVoiceConfirmRetry(null);
    setIsAutoStartBlocked(false);
  }, []);

  const startConfirmAutoListen = useCallback(async () => {
    if (stepRef.current !== 'review') return;
    setIsAutoStartBlocked(false);
    setVoiceConfirmError(null);
    voiceConfirmPhaseRef.current = 'listening_confirm';
    setVoiceConfirmPhase('listening_confirm');
    const started = await startRecordingRef.current({
      maxDurationMs: 6000,
      silenceDurationMs: 1800,
      silentNoSpeech: true,
      onBlocked: () => {
        if (stepRef.current === 'review') {
          voiceConfirmPhaseRef.current = 'idle';
          setVoiceConfirmPhase('idle');
          handleAutoStartBlocked();
        }
      },
    });
    if (!started && stepRef.current === 'review') {
      voiceConfirmPhaseRef.current = 'idle';
      setVoiceConfirmPhase('idle');
    }
  }, [handleAutoStartBlocked]);

  const startCorrectionAutoListen = useCallback(async () => {
    if (stepRef.current !== 'review') return;
    setIsAutoStartBlocked(false);
    setVoiceConfirmError(null);
    voiceConfirmPhaseRef.current = 'listening_correction';
    setVoiceConfirmPhase('listening_correction');
    const started = await startRecordingRef.current({
      maxDurationMs: 10000,
      silenceDurationMs: 2000,
      silentNoSpeech: true,
      onBlocked: () => {
        if (stepRef.current === 'review') {
          voiceConfirmPhaseRef.current = 'asking_correction';
          setVoiceConfirmPhase('asking_correction');
          handleAutoStartBlocked();
        }
      },
    });
    if (!started && stepRef.current === 'review') {
      voiceConfirmPhaseRef.current = 'asking_correction';
      setVoiceConfirmPhase('asking_correction');
    }
  }, [handleAutoStartBlocked]);

  const speakSummaryAndAutoListen = useCallback(
    (targetReport: EmergencyReport) => {
      resetVoiceConfirmState('waiting_summary');
      const speechOnlySummary =
        targetReport.speechSummary?.trim() ||
        (targetReport.detectedLanguageCode.toLowerCase().startsWith('hi') ||
        targetReport.detectedLanguageCode.toLowerCase().startsWith('en')
          ? buildNaturalSpeechSummary(targetReport)
          : toNaturalSpeechText(targetReport.spokenSummary, targetReport.detectedLanguageCode));
      speakTextRef.current(speechOnlySummary, targetReport.detectedLanguageCode, {
        hindiFallbackText: buildNaturalSpeechSummary(targetReport, 'hi-IN'),
        browserOnly: Boolean(targetReport.offlineMode),
        onFinished: () => {
          if (stepRef.current === 'review') {
            void startConfirmAutoListen();
          }
        },
      });
    },
    [resetVoiceConfirmState, startConfirmAutoListen],
  );

  const confirmReportNow = useCallback(
    (targetReport: EmergencyReport | null, options?: { browserOnlySpeech?: boolean }) => {
      cancelRecordingRef.current();
      resetVoiceConfirmState('idle');
      speechFailureCountRef.current = 0;
      setStep('confirmed');
      stepRef.current = 'confirmed';
      if (!targetReport) {
        stopSpeakingRef.current();
        return;
      }

      const currentRefId = referenceIdRef.current;
      const coords = resolveDelhiCoords(targetReport.location);
      const newEntry: DashboardRequest = {
        id: currentRefId,
        referenceId: currentRefId,
        needType: targetReport.needType,
        peopleCount: targetReport.peopleCount,
        specialCases: targetReport.specialCases,
        location: targetReport.location,
        locationNeedsConfirmation: targetReport.locationNeedsConfirmation,
        urgencyScore: targetReport.urgencyScore,
        originalTranscript: targetReport.originalTranscript,
        translation_hi: targetReport.translation_hi?.trim() || undefined,
        translation_en: targetReport.translation_en?.trim() || undefined,
        detectedLanguageCode: targetReport.detectedLanguageCode,
        detectedLanguageName: targetReport.detectedLanguageName,
        createdAt: new Date().toISOString(),
        status: 'new',
        coords,
        ...(targetReport.offlineMode ? { offlineMode: targetReport.offlineMode } : {}),
      };
      knownReportIdsRef.current.add(newEntry.id);
      setSavedRequests((prev) => {
        const existingIdx = prev.findIndex((item) => item.id === currentRefId);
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

      // Send confirmed report to shared server; fall back to offline backup queue if unreachable
      void postReportToServer(newEntry)
        .then(() => {
          const nextQueue = removeOfflineReport(newEntry.id);
          setPendingSyncIds(getPendingSyncIds(nextQueue));
        })
        .catch(() => {
          const nextQueue = enqueueOfflineReport(newEntry);
          setPendingSyncIds(getPendingSyncIds(nextQueue));
        });

      const confirmationSpeech = buildConfirmationSpeech(targetReport);
      speakTextRef.current(
        confirmationSpeech.spokenText,
        targetReport.detectedLanguageCode,
        {
          hindiFallbackText: confirmationSpeech.hindiFallbackText,
          browserOnly: Boolean(options?.browserOnlySpeech || targetReport.offlineMode),
        },
      );
    },
    [resetVoiceConfirmState],
  );

  const stopSosGpsPolling = useCallback(() => {
    if (sosGpsIntervalRef.current !== null) {
      window.clearInterval(sosGpsIntervalRef.current);
      sosGpsIntervalRef.current = null;
    }
  }, []);

  const startSosGpsPolling = useCallback(
    (reportId: string) => {
      stopSosGpsPolling();
      sosGpsIntervalRef.current = window.setInterval(() => {
        if (!sosActiveRef.current || sosReportIdRef.current !== reportId) {
          stopSosGpsPolling();
          return;
        }
        void getCurrentGpsPosition(10000).then((gpsFix) => {
          if (!sosActiveRef.current || sosReportIdRef.current !== reportId || !gpsFix) {
            return;
          }
          const updatedAt = new Date().toISOString();
          const nextCoords: DelhiCoords = {
            lat: gpsFix.lat,
            lng: gpsFix.lng,
            approximate: false,
          };
          const nextLocation = formatGpsLocationLabel(gpsFix);

          setSosGpsStatus('found');
          setSosCoords(nextCoords);
          setSosLocationLabel(nextLocation);
          setSosLastGpsUpdatedAt(updatedAt);

          setSavedRequests((prev) =>
            prev.map((item) =>
              item.id === reportId
                ? {
                    ...item,
                    location: nextLocation,
                    locationNeedsConfirmation: false,
                    coords: nextCoords,
                    gpsUpdatedAt: updatedAt,
                  }
                : item,
            ),
          );

          const patchPayload = {
            location: nextLocation,
            locationNeedsConfirmation: false,
            coords: nextCoords,
            gpsUpdatedAt: updatedAt,
          };
          void patchReportOnServer(reportId, patchPayload).catch(() => {
            const nextQueue = enqueueOfflinePatch({ id: reportId, ...patchPayload });
            setPendingSyncIds(getPendingSyncIds(nextQueue));
          });
        });
      }, 60_000);
    },
    [stopSosGpsPolling],
  );

  const startSosTrappedMode = useCallback(
    async (triggeredByTranscript?: string) => {
      unlockSosSirenAudio();
      cancelRecordingRef.current();
      stopSpeakingRef.current();
      resetVoiceConfirmState('idle');
      stopSosGpsPolling();

      const nextSosId = generateReferenceId();
      sosReportIdRef.current = nextSosId;
      sosActiveRef.current = true;
      setSosReportId(nextSosId);
      setReferenceId(nextSosId);
      referenceIdRef.current = nextSosId;
      setApiError(null);
      setIsAnalyzing(false);
      setSosGpsStatus('acquiring');
      setSosCoords(null);
      setSosLocationLabel('स्थान अपुष्ट / Location unconfirmed');
      setSosLastGpsUpdatedAt(null);
      setIsSosSirenActive(false);
      setStep('sos_trapped');
      stepRef.current = 'sos_trapped';
      setActiveView('caller');

      const gpsFix = await getCurrentGpsPosition(10000);

      // If caller exited before GPS completed, do not restart siren
      if (sosReportIdRef.current !== nextSosId) return;

      const nowIso = new Date().toISOString();
      const hasGps = Boolean(gpsFix);
      const nextCoords: DelhiCoords | null = gpsFix
        ? { lat: gpsFix.lat, lng: gpsFix.lng, approximate: false }
        : null;
      const nextLocation = gpsFix ? formatGpsLocationLabel(gpsFix) : 'Location unconfirmed';

      setSosGpsStatus(hasGps ? 'found' : 'failed');
      setSosCoords(nextCoords);
      setSosLocationLabel(nextLocation);
      setSosLastGpsUpdatedAt(nowIso);

      const cleanedTrigger = triggeredByTranscript?.trim();
      const sosEntry: DashboardRequest = {
        id: nextSosId,
        referenceId: nextSosId,
        needType: 'rescue',
        peopleCount: '1',
        specialCases: 'फँसा हुआ व्यक्ति (SOS) / Trapped – SOS – no voice',
        location: nextLocation,
        locationNeedsConfirmation: !hasGps,
        urgencyScore: 5,
        originalTranscript: cleanedTrigger
          ? `${cleanedTrigger} (SOS – no voice)`
          : 'SOS – no voice',
        translation_hi:
          'आपातकालीन SOS — व्यक्ति फँसा हुआ है और बोल नहीं सकता, तुरंत बचाव मदद चाहिए।',
        translation_en:
          'Emergency SOS — caller is trapped and unable to speak, immediate rescue needed.',
        detectedLanguageCode: 'hi-IN',
        detectedLanguageName: 'SOS – no voice',
        createdAt: nowIso,
        status: 'new',
        coords: nextCoords,
        isSos: true,
        sosTypeLabel: 'Rescue – Trapped (SOS)',
        sosLabel: 'SOS – no voice',
        ...(hasGps ? { gpsUpdatedAt: nowIso } : {}),
      };

      knownReportIdsRef.current.add(sosEntry.id);
      setSavedRequests((prev) => [sosEntry, ...prev.filter((item) => item.id !== sosEntry.id)]);

      void postReportToServer(sosEntry)
        .then(() => {
          const nextQueue = removeOfflineReport(sosEntry.id);
          setPendingSyncIds(getPendingSyncIds(nextQueue));
        })
        .catch(() => {
          const nextQueue = enqueueOfflineReport(sosEntry);
          setPendingSyncIds(getPendingSyncIds(nextQueue));
        });

      // Turn phone into locator: loud Web Audio siren + flashing screen + 60s GPS updates
      if (sosActiveRef.current && sosReportIdRef.current === nextSosId) {
        setIsSosSirenActive(true);
        startSosSiren();
        startSosGpsPolling(nextSosId);
      }
    },
    [resetVoiceConfirmState, startSosGpsPolling, stopSosGpsPolling],
  );

  const handleStopSosSiren = useCallback(() => {
    sosActiveRef.current = false;
    stopSosSiren();
    stopSosGpsPolling();
    setIsSosSirenActive(false);
    setSosGpsStatus((prev) => (prev === 'acquiring' ? 'failed' : prev));
  }, [stopSosGpsPolling]);

  const handleRestartSosSiren = useCallback(() => {
    const activeId = sosReportIdRef.current;
    if (!activeId) return;
    unlockSosSirenAudio();
    sosActiveRef.current = true;
    setIsSosSirenActive(true);
    startSosSiren();
    startSosGpsPolling(activeId);
  }, [startSosGpsPolling]);

  const handleUnclearConfirmReply = useCallback(
    (heardText?: string) => {
      if (stepRef.current !== 'review' || !reportRef.current) return;
      if (heardText && heardText.trim()) {
        setLastVoiceConfirmHeard(heardText.trim());
      }
      const nextCount = unclearConfirmCountRef.current + 1;
      unclearConfirmCountRef.current = nextCount;
      const { local, en, isEnglish } = getCallerUiStrings(reportRef.current.detectedLanguageCode);
      const { local: hiStrings } = getCallerUiStrings('hi-IN');

      if (nextCount < 2) {
        setIsAutoStartBlocked(false);
        voiceConfirmPhaseRef.current = 'idle';
        setVoiceConfirmPhase('idle');
        setVoiceConfirmNotice(
          formatBilingual(local.unclearRetryPrompt, en.unclearRetryPrompt, isEnglish),
        );
        speakTextRef.current(local.unclearRetryPrompt, reportRef.current.detectedLanguageCode, {
          hindiFallbackText: hiStrings.unclearRetryPrompt,
          onFinished: () => {
            if (stepRef.current === 'review') {
              void startConfirmAutoListen();
            }
          },
        });
      } else {
        voiceConfirmPhaseRef.current = 'manual_fallback';
        setVoiceConfirmPhase('manual_fallback');
        setVoiceConfirmNotice(formatBilingual(local.useButtonsHint, en.useButtonsHint, isEnglish));
      }
    },
    [startConfirmAutoListen],
  );

  const processVoiceConfirmAnswer = useCallback(
    async (input: PendingInput) => {
      if (stepRef.current !== 'review' || !reportRef.current) return;
      const activeReport = reportRef.current;
      setPendingVoiceConfirmRetry({ mode: 'confirm', input });
      setVoiceConfirmError(null);
      setVoiceConfirmNotice(null);
      voiceConfirmPhaseRef.current = 'checking_confirm';
      setVoiceConfirmPhase('checking_confirm');

      try {
        const body =
          input.kind === 'audio'
            ? {
                audioBase64: input.audio.audioBase64,
                mimeType: input.audio.mimeType,
                languageCode: activeReport.detectedLanguageCode,
              }
            : {
                transcript: input.text.trim(),
                languageCode: activeReport.detectedLanguageCode,
              };

        const response = await fetch('/api/voice-confirm', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(body),
        });

        const rawBody = await response.text();
        const payload = safeParseJsonObject(rawBody);
        if (stepRef.current !== 'review') return;

        if (payload?.demoMode === true) {
          setIsDemoMode(true);
        }

        if (!response.ok || !payload) {
          throw new Error(
            typeof payload?.error === 'string' && payload.error.trim()
              ? payload.error.trim()
              : FRIENDLY_API_ERROR,
          );
        }

        setPendingVoiceConfirmRetry(null);
        const decision = String(payload.decision || 'unclear').toLowerCase();
        const heard = typeof payload.transcript === 'string' ? payload.transcript.trim() : '';
        if (heard) {
          setLastVoiceConfirmHeard(heard);
        }

        if (decision === 'yes') {
          confirmReportNow(reportRef.current);
          return;
        }

        if (decision === 'no') {
          setIsAutoStartBlocked(false);
          unclearConfirmCountRef.current = 0;
          voiceConfirmPhaseRef.current = 'asking_correction';
          setVoiceConfirmPhase('asking_correction');
          setVoiceConfirmNotice(null);
          const { local } = getCallerUiStrings(activeReport.detectedLanguageCode);
          const { local: hiStrings } = getCallerUiStrings('hi-IN');
          speakTextRef.current(local.whatIsWrongPrompt, activeReport.detectedLanguageCode, {
            hindiFallbackText: hiStrings.whatIsWrongPrompt,
            onFinished: () => {
              if (stepRef.current === 'review') {
                void startCorrectionAutoListen();
              }
            },
          });
          return;
        }

        handleUnclearConfirmReply(heard);
      } catch (err) {
        if (stepRef.current !== 'review') return;
        voiceConfirmPhaseRef.current = 'idle';
        setVoiceConfirmPhase('idle');
        setVoiceConfirmError(
          err instanceof Error && err.message ? err.message : FRIENDLY_API_ERROR,
        );
      }
    },
    [confirmReportNow, handleUnclearConfirmReply, startCorrectionAutoListen],
  );

  const processVoiceCorrectionAnswer = useCallback(
    async (input: PendingInput) => {
      if (stepRef.current !== 'review' || !reportRef.current) return;
      const activeReport = reportRef.current;
      setPendingVoiceConfirmRetry({ mode: 'correction', input });
      setVoiceConfirmError(null);
      setVoiceConfirmNotice(null);
      voiceConfirmPhaseRef.current = 'applying_correction';
      setVoiceConfirmPhase('applying_correction');

      try {
        const body =
          input.kind === 'audio'
            ? {
                audioBase64: input.audio.audioBase64,
                mimeType: input.audio.mimeType,
                currentReport: activeReport,
              }
            : {
                transcript: input.text.trim(),
                currentReport: activeReport,
              };

        const response = await fetch('/api/apply-correction', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(body),
        });

        const rawBody = await response.text();
        const payload = safeParseJsonObject(rawBody);
        if (stepRef.current !== 'review') return;

        if (payload?.demoMode === true) {
          setIsDemoMode(true);
        }

        if (!response.ok || !isValidEmergencyPayload(payload) || !payload) {
          throw new Error(
            typeof payload?.error === 'string' && payload.error.trim()
              ? payload.error.trim()
              : FRIENDLY_API_ERROR,
          );
        }

        const urgencyNum = Math.round(Number(payload.urgencyScore));
        const urgencyScore = Number.isFinite(urgencyNum)
          ? Math.min(5, Math.max(1, urgencyNum))
          : activeReport.urgencyScore;

        const isLocationClear = Boolean(payload.isLocationClear);
        const updatedReport: EmergencyReport = {
          needType: payload.needType as NeedType,
          peopleCount: String(payload.peopleCount),
          specialCases: String(payload.specialCases || activeReport.specialCases),
          location: String(payload.location || activeReport.location),
          isLocationClear,
          locationNeedsConfirmation: !isLocationClear,
          urgencyScore,
          spokenSummary: String(payload.spokenSummary || activeReport.spokenSummary),
          speechSummary:
            typeof payload.speechSummary === 'string' && payload.speechSummary.trim()
              ? payload.speechSummary.trim()
              : undefined,
          englishSummary: String(payload.englishSummary || activeReport.englishSummary),
          originalTranscript: String(payload.transcript || activeReport.originalTranscript),
          translation_hi:
            typeof payload.translation_hi === 'string' && payload.translation_hi.trim()
              ? payload.translation_hi.trim()
              : activeReport.translation_hi,
          translation_en:
            typeof payload.translation_en === 'string' && payload.translation_en.trim()
              ? payload.translation_en.trim()
              : activeReport.translation_en,
          detectedLanguageCode: String(
            payload.detectedLanguageCode || activeReport.detectedLanguageCode,
          ),
          detectedLanguageName: String(
            payload.detectedLanguageName || activeReport.detectedLanguageName,
          ),
          locationFollowUpQuestion: String(
            payload.locationFollowUpQuestion || activeReport.locationFollowUpQuestion,
          ),
          speechFollowUpQuestion:
            typeof payload.speechFollowUpQuestion === 'string' &&
            payload.speechFollowUpQuestion.trim()
              ? payload.speechFollowUpQuestion.trim()
              : activeReport.speechFollowUpQuestion,
          callerLocationExample:
            typeof payload.callerLocationExample === 'string'
              ? payload.callerLocationExample.trim()
              : activeReport.callerLocationExample,
          confirmationSpokenMessage: String(
            payload.confirmationSpokenMessage || activeReport.confirmationSpokenMessage,
          ),
          speechConfirmationMessage:
            typeof payload.speechConfirmationMessage === 'string' &&
            payload.speechConfirmationMessage.trim()
              ? payload.speechConfirmationMessage.trim()
              : activeReport.speechConfirmationMessage,
        };

        setPendingVoiceConfirmRetry(null);
        setReport(updatedReport);
        reportRef.current = updatedReport;
        setBaseTranscript(updatedReport.originalTranscript);
        baseTranscriptRef.current = updatedReport.originalTranscript;

        speakSummaryAndAutoListen(updatedReport);
      } catch (err) {
        if (stepRef.current !== 'review') return;
        voiceConfirmPhaseRef.current = 'asking_correction';
        setVoiceConfirmPhase('asking_correction');
        setVoiceConfirmError(
          err instanceof Error && err.message ? err.message : FRIENDLY_API_ERROR,
        );
      }
    },
    [speakSummaryAndAutoListen],
  );

  const handleUnunderstoodVoice = useCallback(
    (options?: { isTranscriptionApiFailure?: boolean }) => {
      const currentStep = stepRef.current;
      if (currentStep !== 'home' && currentStep !== 'location_followup') {
        return;
      }

      const isApiFailure = Boolean(options?.isTranscriptionApiFailure);
      const nextFailures = speechFailureCountRef.current + 1;
      speechFailureCountRef.current = nextFailures;

      const langCode = detectedLangRef.current || 'hi-IN';
      const { local } = getCallerUiStrings(langCode);

      setApiError(null);
      if (isApiFailure) {
        setIsOfflineModeActive(true);
        isOfflineModeActiveRef.current = true;
      }

      // Automatic retry on first failure (up to 2 attempts total before falling back)
      if (nextFailures < 2) {
        setIsAutoStartBlocked(false);
        if (currentStep === 'location_followup') {
          setPreservedFollowUpDisplay(local.couldNotHearRetryPrompt);
        } else {
          setDisplayedTranscript(local.couldNotHearRetryPrompt);
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
              homeMicContainerRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
                inline: 'nearest',
              });
            });
          });
        }

        speakTextRef.current(local.couldNotHearRetryPrompt, langCode, {
          hindiFallbackText: 'कृपया दोबारा बोलिए, हम ठीक से सुन नहीं पाए।',
          browserOnly: isApiFailure || isOfflineModeActiveRef.current,
          onFinished: () => {
            if (stepRef.current === 'location_followup') {
              void startLocationAutoListen();
            } else if (stepRef.current === 'home') {
              void startRecordingRef.current({
                silentNoSpeech: true,
                onBlocked: () => {
                  if (stepRef.current === 'home') {
                    handleAutoStartBlocked();
                  }
                },
              });
            }
          },
        });
        return;
      }

      // After the second failure, show offline picture buttons + Type instead and speak prompt
      speechFailureCountRef.current = 0;
      setIsAutoStartBlocked(false);
      isLandmarkClarificationRef.current = false;
      setIsLandmarkClarification(false);
      setStep('offline_buttons');
      stepRef.current = 'offline_buttons';

      speakTextRef.current(local.tapButtonsOrTypePrompt, langCode, {
        hindiFallbackText: 'नीचे बटन दबाइए या लिखकर बताइए।',
        browserOnly: isApiFailure || isOfflineModeActiveRef.current,
      });
    },
    [handleAutoStartBlocked, startLocationAutoListen],
  );

  const processSubmission = useCallback(
    async (input: PendingInput) => {
      if (input.kind === 'text' && !input.text.trim()) return;

      const currentStep = stepRef.current;
      const isFollowUp = currentStep === 'location_followup';
      const isLandmarkReply = isFollowUp && isLandmarkClarificationRef.current;
      const previousContext = isFollowUp ? baseTranscriptRef.current : '';
      const preferredLanguageCode = isFollowUp ? detectedLangRef.current : '';
      const attemptsSoFar = isFollowUp ? locationAttemptsRef.current : 0;

      if (!isFollowUp) {
        hasAskedLandmarkClarificationRef.current = false;
        isLandmarkClarificationRef.current = false;
        setIsLandmarkClarification(false);

        if (input.kind === 'text' && isSosOnlyUtterance(input.text)) {
          void startSosTrappedMode(input.text.trim());
          return;
        }
      }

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
        speechFailureCountRef.current = 0;

        // Start SOS Trapped mode if caller said only "bachao", "help", "koi hai", or "SOS"
        if (!isFollowUp && isSosOnlyUtterance(latestTranscript)) {
          setPendingRetryInput(null);
          void startSosTrappedMode(latestTranscript.trim());
          return;
        }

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
        const followUpSpeech =
          analyzed.speechFollowUpQuestion?.trim() ||
          toNaturalSpeechText(analyzed.locationFollowUpQuestion, analyzed.detectedLanguageCode);
        setSpeechFollowUpQuestion(followUpSpeech);
        setCallerLocationExample(analyzed.callerLocationExample || '');
        const nextRefId = generateReferenceId();
        setReferenceId(nextRefId);
        referenceIdRef.current = nextRefId;
        setPendingRetryInput(null);
        setPreservedFollowUpDisplay(null);

        // If this was the 1-time clarification for an unrecognised location, merge answer and try matching once
        if (isLandmarkReply) {
          const prevReport = reportRef.current;
          const prevLoc =
            prevReport &&
            prevReport.location &&
            prevReport.location !== LOCATION_PLEASE_CONFIRM_LABEL &&
            !prevReport.location.toLowerCase().includes('not mentioned') &&
            !prevReport.location.includes('स्थान नहीं बताया')
              ? prevReport.location.trim()
              : '';
          const answerText = latestTranscript.trim();
          const analyzedLoc =
            analyzed.isLocationClear &&
            analyzed.location &&
            analyzed.location !== LOCATION_PLEASE_CONFIRM_LABEL
              ? analyzed.location.trim()
              : '';

          const mergeLoc = (base: string, extra: string): string => {
            if (!base) return extra;
            if (!extra) return base;
            const bLow = base.toLowerCase();
            const eLow = extra.toLowerCase();
            if (bLow.includes(eLow)) return base;
            if (eLow.includes(bLow)) return extra;
            return `${base}, ${extra}`;
          };

          const candidates = [
            mergeLoc(prevLoc, analyzedLoc),
            analyzedLoc,
            mergeLoc(prevLoc, answerText),
            answerText,
          ].filter(Boolean);

          const matchedLocation =
            candidates.find((loc) => Boolean(resolveDelhiCoords(loc))) || null;

          isLandmarkClarificationRef.current = false;
          setIsLandmarkClarification(false);
          setLocationAttempts(0);
          locationAttemptsRef.current = 0;

          const isRecognised = Boolean(matchedLocation);
          const finalLocation =
            matchedLocation ||
            mergeLoc(prevLoc, answerText || analyzedLoc) ||
            LOCATION_PLEASE_CONFIRM_LABEL;

          const mergedReport: EmergencyReport = {
            ...(prevReport || analyzed),
            ...analyzed,
            location: finalLocation,
            isLocationClear: isRecognised,
            locationNeedsConfirmation: !isRecognised,
            originalTranscript: combinedTranscript,
          };

          if (finalLocation !== analyzed.location || !isRecognised) {
            mergedReport.englishSummary = buildEnglishSummaryFromReport(mergedReport);
            if (
              mergedReport.detectedLanguageCode.toLowerCase().startsWith('hi') ||
              mergedReport.detectedLanguageCode.toLowerCase().startsWith('en')
            ) {
              mergedReport.spokenSummary = buildSpokenSummaryFromReport(mergedReport);
              mergedReport.speechSummary = buildNaturalSpeechSummary(mergedReport);
            }
          }

          setReport(mergedReport);
          reportRef.current = mergedReport;
          setStep('review');
          stepRef.current = 'review';
          speakSummaryAndAutoListen(mergedReport);
          return;
        }

        if (analyzed.isLocationClear) {
          const isRecognised = Boolean(resolveDelhiCoords(analyzed.location));
          if (!isRecognised && !hasAskedLandmarkClarificationRef.current) {
            setLocationAttempts(0);
            locationAttemptsRef.current = 0;
            startLandmarkClarification({
              ...analyzed,
              locationNeedsConfirmation: true,
            });
            return;
          }

          const reviewReport: EmergencyReport = {
            ...analyzed,
            locationNeedsConfirmation: !isRecognised,
          };
          setReport(reviewReport);
          reportRef.current = reviewReport;
          setStep('review');
          stepRef.current = 'review';
          setLocationAttempts(0);
          locationAttemptsRef.current = 0;
          speakSummaryAndAutoListen(reviewReport);
          return;
        }

        // Location is missing or unclear
        if (attemptsSoFar < MAX_LOCATION_FOLLOWUPS) {
          const nextAttempt = attemptsSoFar + 1;
          setIsAutoStartBlocked(false);
          setReport(analyzed);
          reportRef.current = analyzed;
          setLocationAttempts(nextAttempt);
          locationAttemptsRef.current = nextAttempt;
          setStep('location_followup');
          stepRef.current = 'location_followup';
          speakTextRef.current(followUpSpeech, analyzed.detectedLanguageCode, {
            hindiFallbackText: 'घबराएं नहीं। आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?',
            onFinished: () => {
              if (stepRef.current === 'location_followup' && !isLandmarkClarificationRef.current) {
                void startLocationAutoListen();
              }
            },
          });
          return;
        }

        // Already asked 2 follow-up questions and location is still unclear
        const fallbackCard = finalizeUnconfirmedLocationCard(analyzed);
        setReport(fallbackCard);
        reportRef.current = fallbackCard;
        setStep('review');
        stepRef.current = 'review';
        speakSummaryAndAutoListen(fallbackCard);
      } catch (err) {
        const isNoSpeechErr =
          typeof err === 'object' &&
          err !== null &&
          'noRetry' in err &&
          Boolean((err as { noRetry?: boolean }).noRetry);

        if (input.kind === 'audio') {
          if (isNoSpeechErr) {
            setPendingRetryInput(null);
            setPreservedFollowUpDisplay(null);
          }
          handleUnunderstoodVoice({ isTranscriptionApiFailure: !isNoSpeechErr });
        } else if (isNoSpeechErr) {
          setPendingRetryInput(null);
          setPreservedFollowUpDisplay(null);
          if (!isFollowUp) setDisplayedTranscript('');
          setApiError(err instanceof Error ? err.message : FRIENDLY_API_ERROR);
        } else {
          // Offline keyword fallback when Gemini / server is unreachable but we have transcript text
          speechFailureCountRef.current = 0;
          setIsOfflineModeActive(true);
          isOfflineModeActiveRef.current = true;
          const offlineAnalyzed = analyzeWithOfflineKeywords(input.text, {
            previousContext,
            preferredLanguageCode,
          });
          const combinedTranscript = previousContext
            ? `${previousContext} | ${input.text.trim()}`
            : input.text.trim();
          setDisplayedTranscript(input.text.trim());
          setBaseTranscript(combinedTranscript);
          baseTranscriptRef.current = combinedTranscript;
          setDetectedLanguageCode(offlineAnalyzed.detectedLanguageCode);
          detectedLangRef.current = offlineAnalyzed.detectedLanguageCode;
          setDetectedLanguageName(offlineAnalyzed.detectedLanguageName);
          const nextRefId = generateReferenceId();
          setReferenceId(nextRefId);
          referenceIdRef.current = nextRefId;
          setPendingRetryInput(null);
          setPreservedFollowUpDisplay(null);
          setApiError(null);
          setReport(offlineAnalyzed);
          reportRef.current = offlineAnalyzed;
          setStep('review');
          stepRef.current = 'review';
          speakSummaryAndAutoListen(offlineAnalyzed);
        }
      } finally {
        setIsAnalyzing(false);
      }
    },
    [
      finalizeUnconfirmedLocationCard,
      handleUnunderstoodVoice,
      sendToGemini,
      speakSummaryAndAutoListen,
      startLandmarkClarification,
      startLocationAutoListen,
      startSosTrappedMode,
    ],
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
    voiceSource,
    isRecorderSupported,
    unlockAudio,
    startRecording,
    stopRecording,
    cancelRecording,
    speakText,
    stopSpeaking,
  } = useVoiceRecorder({
    silenceDurationMs: 2000,
    maxRecordingMs: 20000,
    onRecordingComplete: (audio) => {
      if (stepRef.current === 'review') {
        if (
          voiceConfirmPhaseRef.current === 'listening_correction' ||
          voiceConfirmPhaseRef.current === 'asking_correction'
        ) {
          void processVoiceCorrectionAnswer({ kind: 'audio', audio });
        } else {
          void processVoiceConfirmAnswer({ kind: 'audio', audio });
        }
        return;
      }
      void processSubmission({ kind: 'audio', audio });
    },
    onNoSpeech: () => {
      if (stepRef.current === 'home' || stepRef.current === 'location_followup') {
        handleUnunderstoodVoice({ isTranscriptionApiFailure: false });
        return;
      }
      if (stepRef.current !== 'review') return;
      if (voiceConfirmPhaseRef.current === 'listening_correction') {
        voiceConfirmPhaseRef.current = 'asking_correction';
        setVoiceConfirmPhase('asking_correction');
        if (reportRef.current) {
          const { local, en, isEnglish } = getCallerUiStrings(
            reportRef.current.detectedLanguageCode,
          );
          setVoiceConfirmNotice(
            formatBilingual(local.whatIsWrongPrompt, en.whatIsWrongPrompt, isEnglish),
          );
        }
      } else if (voiceConfirmPhaseRef.current === 'listening_confirm') {
        handleUnclearConfirmReply();
      }
    },
  });

  useEffect(() => {
    speakTextRef.current = speakText;
  }, [speakText]);

  useEffect(() => {
    startRecordingRef.current = startRecording;
  }, [startRecording]);

  useEffect(() => {
    cancelRecordingRef.current = cancelRecording;
  }, [cancelRecording]);

  useEffect(() => {
    stopSpeakingRef.current = stopSpeaking;
  }, [stopSpeaking]);

  const handleMicTap = () => {
    unlockAudio();
    unlockSosSirenAudio();
    setIsAutoStartBlocked(false);
    setApiError(null);
    setRecorderError(null);
    if (isAnalyzing) return;

    if (isRecording) {
      stopRecording();
    } else {
      void startRecording({ silentNoSpeech: true });
    }
  };

  const handleRetrySubmission = () => {
    unlockAudio();
    if (!pendingRetryInput || isAnalyzing) return;
    setIsAutoStartBlocked(false);
    setApiError(null);
    setRecorderError(null);
    void processSubmission(pendingRetryInput);
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    unlockAudio();
    unlockSosSirenAudio();
    if (!manualText.trim() || isAnalyzing) return;
    setIsAutoStartBlocked(false);
    await processSubmission({ kind: 'text', text: manualText.trim() });
  };

  const handleSampleClick = async (sampleText: string) => {
    unlockAudio();
    if (isAnalyzing) return;
    setIsAutoStartBlocked(false);
    setManualText(sampleText);
    await processSubmission({ kind: 'text', text: sampleText });
  };

  const handleManualLocationAnswer = async (locationAnswer: string) => {
    unlockAudio();
    if (!locationAnswer.trim() || isAnalyzing) return;
    setIsAutoStartBlocked(false);
    await processSubmission({ kind: 'text', text: locationAnswer.trim() });
  };

  const handleSkipFollowUpToCard = () => {
    unlockAudio();
    cancelRecording();
    setIsAutoStartBlocked(false);
    speechFailureCountRef.current = 0;
    isLandmarkClarificationRef.current = false;
    setIsLandmarkClarification(false);
    setPendingRetryInput(null);
    setPreservedFollowUpDisplay(null);
    if (!report) {
      stopSpeaking();
      setStep('home');
      stepRef.current = 'home';
      return;
    }
    const fallbackCard = finalizeUnconfirmedLocationCard(report);
    setReport(fallbackCard);
    reportRef.current = fallbackCard;
    setStep('review');
    stepRef.current = 'review';
    speakSummaryAndAutoListen(fallbackCard);
  };

  const handleConfirmYes = () => {
    unlockAudio();
    setIsAutoStartBlocked(false);
    confirmReportNow(report);
  };

  const handleVoiceConfirmMicTap = () => {
    unlockAudio();
    setIsAutoStartBlocked(false);
    setVoiceConfirmError(null);
    if (
      voiceConfirmPhaseRef.current === 'checking_confirm' ||
      voiceConfirmPhaseRef.current === 'applying_correction'
    ) {
      return;
    }
    if (isRecording) {
      stopRecording();
      return;
    }
    if (
      voiceConfirmPhaseRef.current === 'asking_correction' ||
      voiceConfirmPhaseRef.current === 'listening_correction'
    ) {
      void startCorrectionAutoListen();
    } else {
      void startConfirmAutoListen();
    }
  };

  const handleVoiceConfirmTextSubmit = (text: string) => {
    unlockAudio();
    cancelRecording();
    stopSpeaking();
    setIsAutoStartBlocked(false);
    setVoiceConfirmError(null);
    const trimmed = text.trim();
    if (!trimmed) return;
    if (
      voiceConfirmPhaseRef.current === 'asking_correction' ||
      voiceConfirmPhaseRef.current === 'listening_correction'
    ) {
      void processVoiceCorrectionAnswer({ kind: 'text', text: trimmed });
    } else {
      void processVoiceConfirmAnswer({ kind: 'text', text: trimmed });
    }
  };

  const handleReviewStopAudio = () => {
    stopSpeaking();
    if (stepRef.current === 'review' && voiceConfirmPhaseRef.current === 'waiting_summary') {
      voiceConfirmPhaseRef.current = 'idle';
      setVoiceConfirmPhase('idle');
    }
  };

  const handleRetryVoiceConfirm = () => {
    unlockAudio();
    if (!pendingVoiceConfirmRetry) return;
    if (pendingVoiceConfirmRetry.mode === 'correction') {
      void processVoiceCorrectionAnswer(pendingVoiceConfirmRetry.input);
    } else {
      void processVoiceConfirmAnswer(pendingVoiceConfirmRetry.input);
    }
  };

  const handleChangeReviewLanguage = useCallback(
    async (targetLanguageCode: string, targetLanguageName: string) => {
      const activeReport = reportRef.current;
      if (!activeReport || stepRef.current !== 'review') return;

      unlockAudio();
      cancelRecording();
      stopSpeaking();
      setVoiceConfirmError(null);
      setVoiceConfirmNotice(null);
      setIsChangingLanguage(true);

      let nextSpokenSummary = '';
      let nextSpeechSummary = '';
      let nextConfirmMsg = '';
      let nextSpeechConfirmMsg = '';

      try {
        const response = await fetch('/api/retranslate-summary', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            report: activeReport,
            targetLanguageCode,
            targetLanguageName,
          }),
        });
        const rawBody = await response.text();
        const payload = safeParseJsonObject(rawBody);
        if (response.ok && payload && typeof payload.spokenSummary === 'string' && payload.spokenSummary.trim()) {
          nextSpokenSummary = payload.spokenSummary.trim();
          nextSpeechSummary =
            typeof payload.speechSummary === 'string' && payload.speechSummary.trim()
              ? payload.speechSummary.trim()
              : toNaturalSpeechText(nextSpokenSummary, targetLanguageCode);
          nextConfirmMsg =
            typeof payload.confirmationSpokenMessage === 'string' &&
            payload.confirmationSpokenMessage.trim()
              ? payload.confirmationSpokenMessage.trim()
              : activeReport.confirmationSpokenMessage;
          nextSpeechConfirmMsg =
            typeof payload.speechConfirmationMessage === 'string' &&
            payload.speechConfirmationMessage.trim()
              ? payload.speechConfirmationMessage.trim()
              : toNaturalSpeechText(nextConfirmMsg, targetLanguageCode);
        }
      } catch {
        // Fall through to local builder fallback if server/Gemini is unreachable
      } finally {
        setIsChangingLanguage(false);
      }

      if (stepRef.current !== 'review') return;

      const baseReportWithLang: EmergencyReport = {
        ...activeReport,
        detectedLanguageCode: targetLanguageCode,
        detectedLanguageName: targetLanguageName,
      };

      if (!nextSpokenSummary) {
        const { local } = getCallerUiStrings(targetLanguageCode);
        const targetBase = targetLanguageCode.toLowerCase().split('-')[0];
        if (targetBase === 'hi' || targetBase === 'en') {
          nextSpokenSummary = buildSpokenSummaryFromReport(baseReportWithLang);
          nextSpeechSummary = buildNaturalSpeechSummary(baseReportWithLang, targetLanguageCode);
        } else {
          nextSpokenSummary = `${baseReportWithLang.englishSummary} ${local.isThisCorrect}`;
          nextSpeechSummary = toNaturalSpeechText(
            `${local.confirmedHeading}. ${local.isThisCorrect}`,
            targetLanguageCode,
          );
        }
        nextConfirmMsg =
          targetBase === 'en'
            ? 'Your report is confirmed. Help is on the way. Call 112 if needed.'
            : `${local.confirmedHeading}. ${local.confirmedSubtitle}`;
        nextSpeechConfirmMsg = toNaturalSpeechText(nextConfirmMsg, targetLanguageCode);
      }

      const updatedReport: EmergencyReport = {
        ...baseReportWithLang,
        spokenSummary: nextSpokenSummary,
        speechSummary: nextSpeechSummary,
        confirmationSpokenMessage: nextConfirmMsg,
        speechConfirmationMessage: nextSpeechConfirmMsg,
      };

      setReport(updatedReport);
      reportRef.current = updatedReport;
      setDetectedLanguageCode(targetLanguageCode);
      detectedLangRef.current = targetLanguageCode;
      setDetectedLanguageName(targetLanguageName);

      speakSummaryAndAutoListen(updatedReport);
    },
    [cancelRecording, speakSummaryAndAutoListen, stopSpeaking, unlockAudio],
  );

  const handleUpdateRequestStatus = (id: string, status: RequestStatus) => {
    setSavedRequests((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item)),
    );
    void patchReportOnServer(id, { status }).catch(() => {
      const nextQueue = enqueueOfflinePatch({ id, status });
      setPendingSyncIds(getPendingSyncIds(nextQueue));
    });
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
    const existingItem = savedRequests.find((item) => item.id === id);
    const nextLocation =
      existingItem && updates.location && !existingItem.locationNeedsConfirmation
        ? updates.location
        : existingItem?.location;
    const nextCoords =
      existingItem && updates.location && (!existingItem.coords || existingItem.coords.approximate) && nextLocation
        ? resolveDelhiCoords(nextLocation)
        : existingItem?.coords;

    setSavedRequests((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const itemNextLocation =
          updates.location && !item.locationNeedsConfirmation
            ? updates.location
            : item.location;
        const itemNextCoords =
          updates.location && (!item.coords || item.coords.approximate)
            ? resolveDelhiCoords(itemNextLocation)
            : item.coords;
        return {
          ...item,
          translation_hi: updates.translation_hi,
          translation_en: updates.translation_en,
          location: itemNextLocation,
          coords: itemNextCoords,
          ...(updates.specialCases ? { specialCases: updates.specialCases } : {}),
        };
      }),
    );

    const patchPayload = {
      translation_hi: updates.translation_hi,
      translation_en: updates.translation_en,
      ...(nextLocation ? { location: nextLocation } : {}),
      ...(nextCoords !== undefined ? { coords: nextCoords } : {}),
      ...(updates.specialCases ? { specialCases: updates.specialCases } : {}),
    };

    void patchReportOnServer(id, patchPayload).catch(() => {
      const nextQueue = enqueueOfflinePatch({ id, ...patchPayload });
      setPendingSyncIds(getPendingSyncIds(nextQueue));
    });
  };

  const handleLoadDemoData = () => {
    void loadDemoReportsOnServer()
      .then((serverReports) => {
        const merged = mergeServerAndOfflineReports(serverReports, loadOfflineQueue());
        for (const item of merged) knownReportIdsRef.current.add(item.id);
        setSavedRequests(merged);
      })
      .catch(() => {
        const demoItems = createDelhiDemoRequests();
        setSavedRequests((prev) => {
          const nonDemo = prev.filter((item) => !item.isDemo);
          return [...nonDemo, ...demoItems];
        });
      });
  };

  const handleClearAllRequests = () => {
    clearOfflineQueue();
    setPendingSyncIds([]);
    setNewlyArrivedIds([]);
    setSavedRequests([]);
    knownReportIdsRef.current = new Set();
    void clearReportsOnServer().catch(() => {
      // Ignore if offline
    });
  };

  const handleOpenDashboard = () => {
    cancelRecording();
    stopSpeaking();
    sosActiveRef.current = false;
    stopSosSiren();
    stopSosGpsPolling();
    setIsSosSirenActive(false);
    resetVoiceConfirmState('idle');
    setActiveView('dashboard');
    void syncWithServer();
  };

  const handleEditOpen = () => {
    cancelRecording();
    stopSpeaking();
    resetVoiceConfirmState('idle');
    setStep('editing');
    stepRef.current = 'editing';
  };

  const handleEditSave = (updated: EmergencyReport) => {
    unlockAudio();
    setReport(updated);
    reportRef.current = updated;
    setStep('review');
    stepRef.current = 'review';
    speakSummaryAndAutoListen(updated);
  };

  const handleResetToSpeak = () => {
    cancelRecording();
    stopSpeaking();
    sosActiveRef.current = false;
    sosReportIdRef.current = null;
    stopSosSiren();
    stopSosGpsPolling();
    setIsSosSirenActive(false);
    setSosReportId(null);
    resetVoiceConfirmState('idle');
    speechFailureCountRef.current = 0;
    hasAskedLandmarkClarificationRef.current = false;
    isLandmarkClarificationRef.current = false;
    setIsLandmarkClarification(false);
    setApiError(null);
    setRecorderError(null);
    setReport(null);
    reportRef.current = null;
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
    setSpeechFollowUpQuestion('घबराएं नहीं। आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?');
    setCallerLocationExample('');
    setPendingRetryInput(null);
    setPreservedFollowUpDisplay(null);
    setIsAnalyzing(false);
    setIsChangingLanguage(false);
    setStep('home');
    stepRef.current = 'home';
    setActiveView('caller');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartFreshRecording = () => {
    unlockAudio();
    handleResetToSpeak();
    void startRecording({ silentNoSpeech: true });
  };

  const handleSelectOfflineButton = (kind: OfflineEmergencyKind, locationInput: string) => {
    unlockAudio();
    cancelRecording();
    speechFailureCountRef.current = 0;
    setIsOfflineModeActive(true);
    isOfflineModeActiveRef.current = true;
    const offlineReport = buildOfflineButtonReport(kind, locationInput);
    const nextRefId = generateReferenceId();
    setReferenceId(nextRefId);
    referenceIdRef.current = nextRefId;
    setReport(offlineReport);
    reportRef.current = offlineReport;
    setPendingRetryInput(null);
    setApiError(null);
    confirmReportNow(offlineReport, { browserOnlySpeech: true });
  };

  const combinedError = apiError || recorderError;
  const canRetryCurrent = Boolean(apiError && pendingRetryInput);
  const activeIncidentCount = savedRequests.filter((r) => r.status !== 'resolved').length;

  useEffect(() => {
    if (activeView !== 'caller' || step !== 'home' || !combinedError) return;
    const raf = window.requestAnimationFrame(() => {
      const el = homeErrorRef.current;
      if (!el) return;
      const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 76);
      window.scrollTo({ top, behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeView, step, combinedError]);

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
                onClick={handleStartFreshRecording}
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

      {/* Small Offline Mode Banner on Caller Screen */}
      {activeView === 'caller' && isOfflineModeActive && (
        <div
          role="status"
          className="w-full bg-neutral-200 text-[#0A0A0A] border-b-2 border-[#0A0A0A] px-4 py-2"
        >
          <div className="max-w-5xl mx-auto flex items-center gap-2 text-xs sm:text-sm font-extrabold">
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              ऑफ़लाइन मोड सक्रिय — बिना AI के काम कर रहा है / Offline mode active — working without
              AI
            </span>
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
            newlyArrivedIds={newlyArrivedIds}
            pendingSyncIds={pendingSyncIds}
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
              {(() => {
                const isHomeButtonIdle =
                  (!isRecording && !isAnalyzing && !isSpeaking && !isLoadingSpeech) ||
                  (isAutoStartBlocked && !isRecording && !isAnalyzing);
                return (
                  <div
                    ref={homeMicContainerRef}
                    className="flex flex-col items-center justify-center w-full"
                  >
                    {isRecording ? (
                      <p
                        role="status"
                        aria-live="polite"
                        className="mt-5 text-lg sm:text-xl font-extrabold text-[#B91C1C]"
                      >
                        सुन रहे हैं… / Listening…
                      </p>
                    ) : isAutoStartBlocked && !isAnalyzing ? (
                      <p
                        role="status"
                        aria-live="polite"
                        className="mt-5 px-4 py-2 rounded-xl bg-[#FEF08A] border-2 border-[#0A0A0A] text-base sm:text-lg font-extrabold text-[#0A0A0A]"
                      >
                        बटन दबाकर बोलिए / Tap the button to speak
                      </p>
                    ) : null}

                    <div className="relative my-6 sm:my-8 flex items-center justify-center">
                      {isRecording ? (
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
                      ) : (
                        isHomeButtonIdle && (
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
                        )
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
                            <span className="text-2xl sm:text-3xl font-extrabold mt-1">
                              रुकें / Stop
                            </span>
                            <span className="text-base font-bold text-white/90 tabular-nums">
                              रिकॉर्डिंग · 0:{String(recordingSeconds).padStart(2, '0')}
                            </span>
                          </>
                        ) : (
                          <>
                            <div
                              className="flex items-center justify-center gap-1.5 sm:gap-2"
                              aria-hidden="true"
                            >
                              <svg
                                viewBox="0 0 68 56"
                                className="w-14 h-12 sm:w-16 sm:h-14 shrink-0 text-white"
                                fill="none"
                                aria-hidden="true"
                              >
                                <path
                                  d="M21 6C29 6 35 12 35.5 20L39.5 24.5C40.3 25.5 39.8 27 38.5 27.3L36 27.8V30.2L32.2 32.5L36.2 35.5C36.2 39.5 33.8 42.2 30 42.8V50H14V42.5C8.8 38.8 5.5 32.8 5.5 25.5C5.5 14.5 12.2 6 21 6Z"
                                  fill="currentColor"
                                />
                                <path
                                  d="M43 27.5A7 7 0 0 1 43 37.5"
                                  stroke="currentColor"
                                  strokeWidth="3.2"
                                  strokeLinecap="round"
                                  className={isHomeButtonIdle ? 'animate-mouth-wave-1' : ''}
                                />
                                <path
                                  d="M50 23A13.5 13.5 0 0 1 50 42"
                                  stroke="currentColor"
                                  strokeWidth="3.2"
                                  strokeLinecap="round"
                                  className={isHomeButtonIdle ? 'animate-mouth-wave-2' : ''}
                                />
                                <path
                                  d="M57 18.5A20 20 0 0 1 57 46.5"
                                  stroke="currentColor"
                                  strokeWidth="3.2"
                                  strokeLinecap="round"
                                  className={isHomeButtonIdle ? 'animate-mouth-wave-3' : ''}
                                />
                              </svg>
                              <Mic
                                className="w-11 h-11 sm:w-12 sm:h-12 stroke-[2.5] shrink-0"
                                aria-hidden="true"
                              />
                            </div>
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

                    <p className="text-base sm:text-lg font-bold text-[#334155] max-w-md flex items-center justify-center gap-2">
                      {!isRecording && (
                        <span aria-hidden="true" className="text-xl sm:text-2xl leading-none shrink-0">
                          👆
                        </span>
                      )}
                      <span>
                        {isRecording
                          ? 'रुकें दबाएं या 2 सेकंड चुप रहने पर अपने आप भेजा जाएगा / Tap Stop or pause 2s to send'
                          : 'बटन दबाएं और अपनी भाषा में बोलें / Tap the button and speak in your language'}
                      </span>
                    </p>
                  </div>
                );
              })()}

              {/* Secondary SOS Trapped Mode Button */}
              <button
                type="button"
                onClick={() => void startSosTrappedMode()}
                disabled={isAnalyzing}
                className="mt-5 w-full max-w-md min-h-[64px] px-5 py-3.5 rounded-2xl bg-[#7F1D1D] hover:bg-[#991B1B] text-white border-2 border-[#0A0A0A] font-extrabold text-base sm:text-lg flex items-center justify-center gap-2.5 shadow-md cursor-pointer active:scale-[0.98] transition-transform disabled:opacity-70"
              >
                <span aria-hidden="true" className="text-2xl leading-none shrink-0">
                  🆘
                </span>
                <span className="leading-snug text-center">
                  फँसा हूँ – बोल नहीं सकता / Trapped – can&apos;t speak
                </span>
              </button>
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
                  ref={homeErrorRef}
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
            isLandmarkClarification={isLandmarkClarification}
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
            voiceSource={voiceSource}
            autoStartBlocked={isAutoStartBlocked}
            errorMessage={combinedError}
            canRetry={canRetryCurrent}
            isRecorderSupported={isRecorderSupported}
            onMicTap={handleMicTap}
            onRetry={handleRetrySubmission}
            onReplayQuestion={() => {
              setIsAutoStartBlocked(false);
              cancelRecording();
              speakText(speechFollowUpQuestion || followUpQuestion, detectedLanguageCode, {
                hindiFallbackText: isLandmarkClarification
                  ? 'कृपया पास की कोई जानी-मानी जगह, सड़क या इलाका बताइए।'
                  : 'घबराएं नहीं। आप किस गांव, मोहल्ले या मुख्य सड़क के पास हैं?',
                onFinished: () => {
                  if (stepRef.current === 'location_followup') {
                    void startLocationAutoListen();
                  }
                },
              });
            }}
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
              voiceSource={voiceSource}
              autoStartBlocked={isAutoStartBlocked}
              voiceConfirmPhase={voiceConfirmPhase}
              isRecording={isRecording}
              audioLevel={audioLevel}
              recordingSeconds={recordingSeconds}
              isRecorderSupported={isRecorderSupported}
              isDemoMode={isDemoMode}
              lastHeardText={lastVoiceConfirmHeard}
              voiceConfirmNotice={voiceConfirmNotice}
              voiceConfirmError={voiceConfirmError}
              canRetryVoiceConfirm={Boolean(voiceConfirmError && pendingVoiceConfirmRetry)}
              isChangingLanguage={isChangingLanguage}
              onReplayAudio={() => {
                setIsAutoStartBlocked(false);
                cancelRecording();
                speakSummaryAndAutoListen(report);
              }}
              onStopAudio={handleReviewStopAudio}
              onConfirmYes={handleConfirmYes}
              onEdit={handleEditOpen}
              onSpeakAgain={handleResetToSpeak}
              onVoiceConfirmMicTap={handleVoiceConfirmMicTap}
              onVoiceConfirmTextSubmit={handleVoiceConfirmTextSubmit}
              onRetryVoiceConfirm={handleRetryVoiceConfirm}
              onChangeLanguage={(code, name) => void handleChangeReviewLanguage(code, name)}
            />
          </div>
        )}

        {step === 'editing' && report && (
          <div className="max-w-3xl mx-auto w-full">
            <EditEmergencyForm
              report={report}
              onSave={handleEditSave}
              onCancel={() => {
                resetVoiceConfirmState('idle');
                setStep('review');
                stepRef.current = 'review';
              }}
            />
          </div>
        )}

        {step === 'offline_buttons' && (() => {
          const offlineStrings = getCallerUiStrings(detectedLanguageCode);
          return (
            <OfflineEmergencyButtons
              initialLocation={
                report?.location &&
                report.location !== LOCATION_PLEASE_CONFIRM_LABEL &&
                !report.location.toLowerCase().includes('not mentioned') &&
                !report.location.includes('स्थान नहीं बताया')
                  ? report.location
                  : ''
              }
              promptHeading={offlineStrings.local.tapButtonsOrTypePrompt}
              promptSubheading={
                offlineStrings.isEnglish ? '' : offlineStrings.en.tapButtonsOrTypePrompt
              }
              isSpeaking={isSpeaking}
              isLoadingSpeech={isLoadingSpeech}
              voiceSource={voiceSource}
              canRetryVoice={Boolean(pendingRetryInput)}
              isAnalyzing={isAnalyzing}
              onSelectEmergency={handleSelectOfflineButton}
              onSubmitTypedEmergency={(typedText) => {
                unlockAudio();
                void processSubmission({ kind: 'text', text: typedText });
              }}
              onReplayPrompt={() =>
                speakText(offlineStrings.local.tapButtonsOrTypePrompt, detectedLanguageCode, {
                  browserOnly: isOfflineModeActive,
                  hindiFallbackText: 'नीचे बटन दबाइए या लिखकर बताइए।',
                })
              }
              onStopAudio={stopSpeaking}
              onRetryVoice={handleRetrySubmission}
              onBackToSpeak={handleResetToSpeak}
            />
          );
        })()}

        {step === 'confirmed' && report && (() => {
          const confirmationSpeech = buildConfirmationSpeech(report);
          return (
            <div ref={confirmedSectionRef} className="max-w-3xl mx-auto w-full">
              <ConfirmedReport
                report={report}
                referenceId={referenceId}
                nearestHelp={confirmationSpeech.nearestHelp}
                isPendingOfflineSync={pendingSyncIds.includes(referenceId)}
                isSpeaking={isSpeaking}
                isLoadingSpeech={isLoadingSpeech}
                ttsUnavailable={ttsUnavailable}
                voiceSource={voiceSource}
                onReplayAudio={() =>
                  speakText(confirmationSpeech.spokenText, report.detectedLanguageCode, {
                    hindiFallbackText: confirmationSpeech.hindiFallbackText,
                    browserOnly: Boolean(report.offlineMode),
                  })
                }
                onStopAudio={stopSpeaking}
                onEdit={handleEditOpen}
                onNewRequest={handleStartFreshRecording}
                onOpenDashboard={handleOpenDashboard}
              />
            </div>
          );
        })()}
        {step === 'sos_trapped' && sosReportId && (
          <SosTrappedLocator
            referenceId={sosReportId}
            isSirenActive={isSosSirenActive}
            gpsStatus={sosGpsStatus}
            coords={sosCoords}
            locationLabel={sosLocationLabel}
            lastGpsUpdatedAt={sosLastGpsUpdatedAt}
            isPendingOfflineSync={pendingSyncIds.includes(sosReportId)}
            onStopSiren={handleStopSosSiren}
            onRestartSiren={handleRestartSosSiren}
            onExitSosMode={handleResetToSpeak}
          />
        )}
          </>
        )}
      </main>
    </div>
  );
}
