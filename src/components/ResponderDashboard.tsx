import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  Database,
  Languages,
  Loader2,
  MapPin,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import {
  DashboardRequest,
  NEED_CATEGORIES,
  NEED_CATEGORY_LIST,
  NeedType,
  RequestStatus,
  URGENCY_LEVELS,
} from '../types/emergency';
import {
  FACILITIES_DATA_DISCLAIMER,
  FACILITY_TYPE_META,
  findNearestHelp,
  formatDistanceKm,
} from '../data/emergencyFacilities';
import { DelhiIncidentMap } from './DelhiIncidentMap';
import { NeedIcon } from './EmergencyCard';

interface ResponderDashboardProps {
  requests: DashboardRequest[];
  newlyArrivedIds?: string[];
  pendingSyncIds?: string[];
  onUpdateStatus: (id: string, status: RequestStatus) => void;
  onSaveTranslation: (
    id: string,
    updates: {
      translation_hi: string;
      translation_en: string;
      location?: string;
      specialCases?: string;
    },
  ) => void;
  onLoadDemoData: () => void;
  onClearAll: () => void;
}

type CategoryFilter = 'all' | NeedType;

function formatRequestTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const timeStr = date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const diffMins = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (diffMins < 1) return `${timeStr} · अभी / Just now`;
  if (diffMins < 60) return `${timeStr} · ${diffMins}m ago`;
  const hrs = Math.floor(diffMins / 60);
  const remMins = diffMins % 60;
  return `${timeStr} · ${hrs}h ${remMins}m ago`;
}

function getUrgencyCardStyle(request: DashboardRequest): {
  headerBg: string;
  headerText: string;
  bodyBg: string;
  borderClass: string;
  urgencyBadgeText: string;
} {
  if (request.status === 'resolved') {
    return {
      headerBg: 'bg-[#64748B]',
      headerText: 'text-white',
      bodyBg: 'bg-[#E5E7EB]',
      borderClass: 'border-[#64748B]',
      urgencyBadgeText: 'हल हुआ · Resolved',
    };
  }
  if (request.isSos) {
    return {
      headerBg: 'bg-[#7F1D1D]',
      headerText: 'text-white',
      bodyBg: 'bg-[#FEF2F2]',
      borderClass: 'border-[#DC2626]',
      urgencyBadgeText: '5 / 5 · अत्यंत गंभीर / Critical',
    };
  }
  if (request.urgencyScore >= 5) {
    return {
      headerBg: 'bg-[#DC2626]',
      headerText: 'text-white',
      bodyBg: 'bg-[#FEF2F2]',
      borderClass: 'border-[#0A0A0A]',
      urgencyBadgeText: '5 / 5 · अत्यंत गंभीर / Critical',
    };
  }
  if (request.urgencyScore === 4) {
    return {
      headerBg: 'bg-[#EA580C]',
      headerText: 'text-white',
      bodyBg: 'bg-[#FFF7ED]',
      borderClass: 'border-[#0A0A0A]',
      urgencyBadgeText: '4 / 5 · अति ज़रूरी / High',
    };
  }
  if (request.urgencyScore === 3) {
    return {
      headerBg: 'bg-[#FACC15]',
      headerText: 'text-[#0A0A0A]',
      bodyBg: 'bg-[#FEFCE8]',
      borderClass: 'border-[#0A0A0A]',
      urgencyBadgeText: '3 / 5 · ज़रूरी / Urgent',
    };
  }
  const meta = URGENCY_LEVELS[request.urgencyScore] ?? URGENCY_LEVELS[2];
  return {
    headerBg: 'bg-[#16A34A]',
    headerText: 'text-white',
    bodyBg: 'bg-[#F0FDF4]',
    borderClass: 'border-[#0A0A0A]',
    urgencyBadgeText: `${request.urgencyScore} / 5 · ${meta.hindi} / ${meta.english}`,
  };
}

export function ResponderDashboard({
  requests,
  newlyArrivedIds = [],
  pendingSyncIds = [],
  onUpdateStatus,
  onSaveTranslation,
  onLoadDemoData,
  onClearAll,
}: ResponderDashboardProps) {
  const [activeFilter, setActiveFilter] = useState<CategoryFilter>('all');
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [translatingIds, setTranslatingIds] = useState<Record<string, boolean>>({});
  const [translationErrors, setTranslationErrors] = useState<Record<string, string>>({});

  const handleTranslateRequest = async (req: DashboardRequest) => {
    if (translatingIds[req.id]) return;

    setTranslatingIds((prev) => ({ ...prev, [req.id]: true }));
    setTranslationErrors((prev) => {
      const next = { ...prev };
      delete next[req.id];
      return next;
    });

    try {
      const res = await fetch('/api/translate-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          originalTranscript: req.originalTranscript,
          location: req.location,
          specialCases: req.specialCases,
        }),
      });

      const raw = await res.text();
      let payload: Record<string, unknown> | null = null;
      if (raw.trim().startsWith('{')) {
        try {
          payload = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          payload = null;
        }
      }

      if (
        res.ok &&
        payload &&
        typeof payload.translation_hi === 'string' &&
        typeof payload.translation_en === 'string' &&
        payload.translation_hi.trim() &&
        payload.translation_en.trim()
      ) {
        onSaveTranslation(req.id, {
          translation_hi: payload.translation_hi.trim(),
          translation_en: payload.translation_en.trim(),
          ...(typeof payload.location === 'string' && payload.location.trim()
            ? { location: payload.location.trim() }
            : {}),
          ...(typeof payload.specialCases === 'string' && payload.specialCases.trim()
            ? { specialCases: payload.specialCases.trim() }
            : {}),
        });
      } else {
        setTranslationErrors((prev) => ({
          ...prev,
          [req.id]: 'अनुवाद नहीं हो सका, कृपया दोबारा कोशिश करें / Translation failed, please retry',
        }));
      }
    } catch {
      setTranslationErrors((prev) => ({
        ...prev,
        [req.id]: 'अनुवाद नहीं हो सका, कृपया दोबारा कोशिश करें / Translation failed, please retry',
      }));
    } finally {
      setTranslatingIds((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
    }
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: requests.length,
      rescue: 0,
      medical: 0,
      food: 0,
      water: 0,
      shelter: 0,
      police: 0,
    };
    for (const req of requests) {
      counts[req.needType] += 1;
    }
    return counts;
  }, [requests]);

  const sortedFilteredRequests = useMemo(() => {
    const filtered =
      activeFilter === 'all'
        ? requests
        : requests.filter((req) => req.needType === activeFilter);

    return [...filtered].sort((a, b) => {
      // Resolved cards always move to the bottom
      const aResolved = a.status === 'resolved' ? 1 : 0;
      const bResolved = b.status === 'resolved' ? 1 : 0;
      if (aResolved !== bResolved) return aResolved - bResolved;

      // Active SOS reports always appear at the very top
      const aSos = a.isSos ? 1 : 0;
      const bSos = b.isSos ? 1 : 0;
      if (aSos !== bSos) return bSos - aSos;

      // Highest urgency at the top (5 -> 4 -> 3 -> 2 -> 1)
      if (b.urgencyScore !== a.urgencyScore) return b.urgencyScore - a.urgencyScore;

      // Most recent first within same urgency
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [requests, activeFilter]);

  const activeCount = useMemo(
    () => requests.filter((r) => r.status !== 'resolved').length,
    [requests],
  );
  const criticalCount = useMemo(
    () => requests.filter((r) => r.status !== 'resolved' && r.urgencyScore >= 4).length,
    [requests],
  );
  const resolvedCount = useMemo(
    () => requests.filter((r) => r.status === 'resolved').length,
    [requests],
  );

  const handleJumpToCard = (id: string) => {
    setSelectedPinId(id);
    const el = document.getElementById(`request-card-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <div className="w-full space-y-6">
      {/* Dashboard Header & Primary Actions */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b-2 border-[#0A0A0A]">
        <div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#0A0A0A]">
            राहत डैशबोर्ड / Responder Dashboard
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:text-base font-bold text-[#334155] mt-1.5 tabular-nums">
            <span>NGO एवं बचाव दल / NGO & Rescue Teams</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#0A0A0A]">{activeCount} सक्रिय / Active</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#B91C1C]">{criticalCount} अति गंभीर (4–5) / High Priority</span>
            <span aria-hidden="true">·</span>
            <span>{resolvedCount} हल / Resolved</span>
            {pendingSyncIds.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  role="status"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#FEF08A] text-[#0A0A0A] border border-[#0A0A0A] text-xs font-extrabold"
                >
                  <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Offline – will sync</span>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onLoadDemoData}
            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 text-white font-extrabold text-sm sm:text-base flex items-center gap-2 cursor-pointer whitespace-nowrap active:scale-[0.98] transition-transform"
          >
            <Database className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>डेमो डेटा / Load demo data</span>
          </button>

          {requests.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedPinId(null);
                onClearAll();
              }}
              className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-white hover:bg-neutral-100 text-[#0A0A0A] border-2 border-[#0A0A0A] font-extrabold text-sm sm:text-base flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>साफ़ करें / Clear</span>
            </button>
          )}
        </div>
      </section>

      {/* Category Filter Buttons */}
      <nav aria-label="Filter requests by type of need" className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveFilter('all')}
          className={`min-h-[46px] px-4 py-2 rounded-xl border-2 font-extrabold text-sm sm:text-base whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
            activeFilter === 'all'
              ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
              : 'bg-white text-[#0A0A0A] border-[#0A0A0A] hover:bg-neutral-100'
          }`}
        >
          सभी / All ({categoryCounts.all})
        </button>

        {NEED_CATEGORY_LIST.map((cat) => {
          const isActive = activeFilter === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveFilter(cat.id)}
              className={`min-h-[46px] px-4 py-2 rounded-xl border-2 font-extrabold text-sm sm:text-base flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
                isActive
                  ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                  : 'bg-white text-[#0A0A0A] border-neutral-400 hover:border-[#0A0A0A] hover:bg-neutral-100'
              }`}
            >
              <NeedIcon needType={cat.id} className="w-4 h-4 shrink-0" />
              <span>
                {cat.english} ({categoryCounts[cat.id]})
              </span>
            </button>
          );
        })}
      </nav>

      {/* Delhi Map Above Request List */}
      <DelhiIncidentMap
        requests={sortedFilteredRequests}
        selectedId={selectedPinId}
        onSelectRequest={(id) => setSelectedPinId(id)}
        onJumpToCard={handleJumpToCard}
      />

      {/* Requests Feed */}
      {sortedFilteredRequests.length === 0 ? (
        <section className="bg-white border-2 border-[#0A0A0A] rounded-3xl p-8 sm:p-10 text-center space-y-4">
          <p className="text-2xl sm:text-3xl font-extrabold text-[#0A0A0A]">
            {requests.length === 0
              ? 'अभी कोई पुष्ट अनुरोध नहीं है / No confirmed requests yet'
              : 'इस श्रेणी में कोई अनुरोध नहीं मिला / No requests in this category'}
          </p>
          <p className="text-base sm:text-lg font-medium text-[#334155] max-w-xl mx-auto">
            {requests.length === 0
              ? 'जब कोई व्यक्ति वॉइस से मदद पक्की करेगा, तो वह यहाँ दिखेगा। आप नीचे से दिल्ली के 15 नमूना अनुरोध भी लोड कर सकते हैं। / Confirmed voice requests appear here automatically, or load 15 sample Delhi requests below.'
              : 'सभी अनुरोध देखने के लिए "All" चुनें। / Switch back to "All" to view other incoming requests.'}
          </p>
          {requests.length === 0 ? (
            <button
              type="button"
              onClick={onLoadDemoData}
              className="min-h-[54px] px-6 py-3 rounded-2xl bg-[#0A0A0A] hover:bg-neutral-800 text-white font-extrabold text-lg inline-flex items-center gap-2.5 cursor-pointer"
            >
              <Database className="w-5 h-5" aria-hidden="true" />
              <span>डेमो डेटा लोड करें / Load demo data (15 Delhi requests)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className="min-h-[50px] px-5 py-2.5 rounded-xl bg-[#0A0A0A] text-white font-extrabold text-base cursor-pointer"
            >
              सभी दिखाएं / Show All
            </button>
          )}
        </section>
      ) : (
        <section aria-label="Incoming emergency requests" className="space-y-4">
          {sortedFilteredRequests.map((req) => {
            const style = getUrgencyCardStyle(req);
            const category = NEED_CATEGORIES[req.needType];
            const isResolved = req.status === 'resolved';
            const isHighlighted = selectedPinId === req.id;
            const isNewlyArrived = newlyArrivedIds.includes(req.id);
            const isPendingOffline = pendingSyncIds.includes(req.id);

            return (
              <article
                key={req.id}
                id={`request-card-${req.id}`}
                onClick={() => setSelectedPinId(req.id)}
                className={`rounded-3xl border-2 overflow-hidden transition-colors ${style.borderClass} ${style.bodyBg} ${
                  isResolved ? 'opacity-80' : ''
                } ${isHighlighted ? 'ring-4 ring-[#0A0A0A]/30' : ''} ${
                  isNewlyArrived ? 'animate-new-report' : ''
                }`}
              >
                {/* Urgency Colour Header Bar */}
                <div
                  className={`${style.headerBg} ${style.headerText} px-5 py-3.5 sm:px-6 flex flex-wrap items-center justify-between gap-2`}
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    {req.isSos && (
                      <span className="px-2.5 py-0.5 rounded-md bg-[#DC2626] text-white border-2 border-white text-xs sm:text-sm font-black uppercase tracking-wider shadow-sm">
                        SOS
                      </span>
                    )}
                    <span className="text-lg sm:text-xl font-extrabold tabular-nums">
                      {req.referenceId}
                    </span>
                    {req.isSos && (
                      <span className="px-2 py-0.5 rounded-md bg-white text-[#991B1B] border border-[#0A0A0A] text-xs font-extrabold">
                        {req.sosLabel || 'SOS – no voice'}
                      </span>
                    )}
                    {isNewlyArrived && (
                      <span className="px-2 py-0.5 rounded-md bg-[#FEF08A] text-[#0A0A0A] border border-[#0A0A0A] text-xs font-extrabold uppercase tracking-wide">
                        नया / NEW
                      </span>
                    )}
                    {isPendingOffline && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FEF08A] text-[#0A0A0A] border border-[#0A0A0A] text-xs font-extrabold">
                        <CloudOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Offline – will sync</span>
                      </span>
                    )}
                    {req.offlineMode && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-neutral-200 text-neutral-800 border border-neutral-400 text-xs font-bold">
                        {req.offlineMode === 'button'
                          ? 'Offline mode – button'
                          : 'Offline mode – keyword match'}
                      </span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5 text-lg sm:text-xl font-extrabold">
                      <NeedIcon needType={req.needType} className="w-5 h-5 shrink-0" />
                      <span>
                        {req.isSos
                          ? req.sosTypeLabel || 'Rescue – Trapped (SOS)'
                          : `${category.hindi} / ${category.english}`}
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-sm sm:text-base font-extrabold tabular-nums">
                    <span>{style.urgencyBadgeText}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 opacity-95">
                      <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{formatRequestTime(req.createdAt)}</span>
                    </span>
                  </div>
                </div>

                {/* Card Body Details */}
                <div className={`p-5 sm:p-6 space-y-4 ${isResolved ? 'text-[#374151]' : 'text-[#0A0A0A]'}`}>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {/* Number of People */}
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-bold text-[#334155]">
                        <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>कितने लोग / People</span>
                      </div>
                      <p className="text-xl font-extrabold mt-0.5 tabular-nums">
                        {req.peopleCount}
                      </p>
                    </div>

                    {/* Special Cases */}
                    <div className="sm:col-span-2">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-[#334155]">
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>विशेष स्थिति / Special Cases</span>
                      </div>
                      <p className="text-lg sm:text-xl font-extrabold mt-0.5 leading-snug">
                        {req.specialCases}
                      </p>
                    </div>
                  </div>

                  {/* Location */}
                  <div
                    className={`rounded-2xl p-3.5 border ${
                      (!req.coords || req.locationNeedsConfirmation) && !isResolved
                        ? 'bg-[#FEF08A] border-[#0A0A0A] text-[#0A0A0A]'
                        : 'bg-white/80 border-neutral-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-[#334155]">
                        <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>स्थान / Location</span>
                      </div>
                      {!req.coords && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#0A0A0A] text-[#FEF08A] text-xs font-extrabold">
                          स्थान अपुष्ट / Location unconfirmed
                        </span>
                      )}
                    </div>
                    <p className="text-lg sm:text-xl font-extrabold mt-0.5 leading-snug">
                      {req.location}
                    </p>
                    {req.isSos && req.gpsUpdatedAt && (
                      <p className="text-xs font-bold text-[#475569] mt-1 tabular-nums">
                        GPS अपडेट / Last GPS update: {formatRequestTime(req.gpsUpdatedAt)}
                      </p>
                    )}
                  </div>

                  {/* Nearest Help Routing (Haversine straight-line distance) */}
                  {req.coords && (() => {
                    const nearest = findNearestHelp(req.coords, req);
                    const rows = [
                      { key: 'hospital' as const, item: nearest.hospital },
                      { key: 'police' as const, item: nearest.police },
                      { key: 'fire' as const, item: nearest.fire },
                    ];
                    return (
                      <div
                        className="bg-white border-2 border-neutral-300 rounded-2xl p-3.5 space-y-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-extrabold text-[#0A0A0A]">
                            नज़दीकी मदद / Nearest Help (straight-line)
                          </span>
                          <span className="text-[11px] font-semibold text-[#475569]">
                            {FACILITIES_DATA_DISCLAIMER}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                          {rows.map(({ key, item }) => {
                            const meta = FACILITY_TYPE_META[key];
                            const isPrimary = nearest.primaryType === key;
                            const distKm = formatDistanceKm(item.distanceKm);
                            return (
                              <div
                                key={key}
                                className={`rounded-xl p-2.5 border-2 transition-colors ${
                                  isPrimary
                                    ? 'bg-[#FEF9C3] border-[#0A0A0A]'
                                    : 'bg-[#F8FAFC] border-neutral-200'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0A0A0A]">
                                    <span
                                      className={`w-5 h-5 rounded text-white text-[11px] font-extrabold inline-flex items-center justify-center shrink-0 ${meta.pinBgClass}`}
                                    >
                                      {meta.shortBadge}
                                    </span>
                                    <span>
                                      {meta.hindi} / {meta.english}
                                    </span>
                                  </span>
                                  <span className="text-xs sm:text-sm font-extrabold text-[#0A0A0A] tabular-nums whitespace-nowrap">
                                    {distKm} km
                                  </span>
                                </div>
                                <p className="text-sm font-extrabold text-[#0A0A0A] mt-1 leading-snug">
                                  {item.facility.name}
                                </p>
                                <div className="flex flex-wrap items-center justify-between gap-1 mt-1 text-xs font-semibold text-[#334155]">
                                  <span>{item.facility.area}</span>
                                  <a
                                    href={`tel:${item.facility.phone}`}
                                    className="font-extrabold text-[#0A0A0A] underline tabular-nums"
                                  >
                                    ☎ {item.facility.phone}
                                  </a>
                                </div>
                                {isPrimary && (
                                  <p className="mt-1.5 text-[11px] font-extrabold text-[#0A0A0A]">
                                    ★ प्राथमिकता / Recommended for this emergency
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Original Spoken Text */}
                  <div className="bg-white/90 border border-neutral-300 rounded-2xl p-3.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-bold text-[#334155] mb-1">
                      <span>मूल संदेश / Original Spoken Text</span>
                      {req.detectedLanguageName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{req.detectedLanguageName}</span>
                        </>
                      )}
                    </div>
                    <p className="text-base sm:text-lg font-bold leading-snug">
                      “{req.originalTranscript}”
                    </p>
                  </div>

                  {/* Always-visible Translation Box directly below Original Spoken Text */}
                  <div
                    className="bg-white border-2 border-neutral-300 rounded-2xl p-3.5 space-y-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-[#334155]">
                        <Languages className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>अनुवाद / Translation</span>
                      </div>

                      {(!req.translation_hi || !req.translation_en) && (
                        <button
                          type="button"
                          disabled={Boolean(translatingIds[req.id])}
                          onClick={() => void handleTranslateRequest(req)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          {translatingIds[req.id] ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                              <span>अनुवाद हो रहा है... / Translating...</span>
                            </>
                          ) : (
                            <>
                              <Languages className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>अनुवाद करें / Translate</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {req.translation_hi && req.translation_en ? (
                      <div className="space-y-1.5">
                        <p className="text-base sm:text-lg font-extrabold leading-snug text-[#0A0A0A]">
                          <span className="text-xs sm:text-sm font-bold text-[#334155] mr-1.5">
                            हिंदी:
                          </span>
                          {req.translation_hi}
                        </p>
                        <p className="text-sm sm:text-base font-bold leading-snug text-[#1E293B]">
                          <span className="text-xs sm:text-sm font-bold text-[#334155] mr-1.5">
                            English:
                          </span>
                          {req.translation_en}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-[#475569]">
                          इस पुराने अनुरोध का अनुवाद अभी सहेजा नहीं गया है। / Translation not saved yet for this older request.
                        </p>
                        {translationErrors[req.id] && (
                          <p role="alert" className="text-xs sm:text-sm font-extrabold text-[#B91C1C]">
                            {translationErrors[req.id]}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Status Buttons: New / Team on the way / Resolved */}
                  <div
                    className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-300"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-sm font-extrabold text-[#334155]">
                      स्थिति बदलें / Update Status:
                    </span>

                    <div className="grid grid-cols-3 gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(req.id, 'new')}
                        aria-pressed={req.status === 'new'}
                        className={`min-h-[46px] px-3 sm:px-4 py-2 rounded-xl border-2 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                          req.status === 'new'
                            ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                            : 'bg-white text-[#0A0A0A] border-neutral-400 hover:border-[#0A0A0A]'
                        }`}
                      >
                        New
                      </button>

                      <button
                        type="button"
                        onClick={() => onUpdateStatus(req.id, 'dispatched')}
                        aria-pressed={req.status === 'dispatched'}
                        className={`min-h-[46px] px-3 sm:px-4 py-2 rounded-xl border-2 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                          req.status === 'dispatched'
                            ? 'bg-[#1D4ED8] text-white border-[#0A0A0A]'
                            : 'bg-white text-[#0A0A0A] border-neutral-400 hover:border-[#0A0A0A]'
                        }`}
                      >
                        <Truck className="w-4 h-4 shrink-0 hidden sm:inline" aria-hidden="true" />
                        <span>Team on the way</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onUpdateStatus(req.id, 'resolved')}
                        aria-pressed={req.status === 'resolved'}
                        className={`min-h-[46px] px-3 sm:px-4 py-2 rounded-xl border-2 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                          req.status === 'resolved'
                            ? 'bg-[#4B5563] text-white border-[#0A0A0A]'
                            : 'bg-white text-[#0A0A0A] border-neutral-400 hover:border-[#0A0A0A]'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0 hidden sm:inline" aria-hidden="true" />
                        <span>Resolved</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
