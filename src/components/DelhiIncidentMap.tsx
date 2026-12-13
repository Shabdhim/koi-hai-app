import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowDown, MapPin } from 'lucide-react';
import {
  EmergencyFacility,
  FACILITIES_DATA_DISCLAIMER,
  FACILITY_TYPE_META,
  findNearestHelp,
  formatDistanceKm,
} from '../data/emergencyFacilities';
import { DashboardRequest, DelhiCoords, NEED_CATEGORIES } from '../types/emergency';

interface DelhiIncidentMapProps {
  requests: DashboardRequest[];
  selectedId: string | null;
  onSelectRequest: (id: string) => void;
  onJumpToCard: (id: string) => void;
}

type PinnedRequest = DashboardRequest & { coords: DelhiCoords };

const DELHI_CENTER: L.LatLngExpression = [28.6139, 77.209];
const DEFAULT_ZOOM = 11;
const AREA_FOCUS_ZOOM = 12;

function getPinPalette(request: DashboardRequest): {
  bg: string;
  text: string;
  border: string;
  zIndexOffset: number;
} {
  if (request.status === 'resolved') {
    return { bg: '#6B7280', text: '#FFFFFF', border: '#374151', zIndexOffset: 10 };
  }
  if (request.isSos) {
    return { bg: '#DC2626', text: '#FFFFFF', border: '#0A0A0A', zIndexOffset: 700 };
  }
  if (request.urgencyScore >= 5) {
    return { bg: '#DC2626', text: '#FFFFFF', border: '#7F1D1D', zIndexOffset: 500 };
  }
  if (request.urgencyScore === 4) {
    return { bg: '#EA580C', text: '#FFFFFF', border: '#7C2D12', zIndexOffset: 400 };
  }
  if (request.urgencyScore === 3) {
    return { bg: '#FACC15', text: '#0A0A0A', border: '#0A0A0A', zIndexOffset: 300 };
  }
  return { bg: '#16A34A', text: '#FFFFFF', border: '#14532D', zIndexOffset: 200 };
}

function createUrgencyDivIcon(request: DashboardRequest, isSelected: boolean): L.DivIcon {
  const palette = getPinPalette(request);
  const isActiveSos = Boolean(request.isSos && request.status !== 'resolved');
  const label = request.status === 'resolved' ? '✓' : isActiveSos ? 'SOS' : String(request.urgencyScore);
  const fontSize = isActiveSos ? '10px' : '13px';
  const size = isActiveSos ? 36 : 32;
  const borderColor = isSelected ? '#0A0A0A' : palette.border;
  const scale = isSelected ? 'scale(1.22)' : 'scale(1)';
  const ringShadow = isSelected
    ? '0 0 0 4px rgba(10,10,10,0.28), 0 3px 8px rgba(0,0,0,0.35)'
    : isActiveSos
      ? '0 0 0 3px rgba(220,38,38,0.45), 0 3px 8px rgba(0,0,0,0.38)'
      : '0 2px 6px rgba(0,0,0,0.32)';

  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;transform:${scale};transform-origin:bottom center;transition:transform 150ms ease;">
      <div style="width:${size}px;height:${size}px;border-radius:9999px;background:${palette.bg};color:${palette.text};border:2.5px solid ${borderColor};display:flex;align-items:center;justify-content:center;font-weight:900;font-size:${fontSize};font-variant-numeric:tabular-nums;box-shadow:${ringShadow};">
        ${label}
      </div>
      <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid ${borderColor};margin-top:-1px;"></div>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'koi-hai-leaflet-pin',
    iconSize: [size, size + 8],
    iconAnchor: [size / 2, size + 8],
    popupAnchor: [0, -(size + 8)],
  });
}

function createFacilityDivIcon(facility: EmergencyFacility, isPrimaryHighlighted: boolean): L.DivIcon {
  const meta = FACILITY_TYPE_META[facility.type];
  const size = isPrimaryHighlighted ? 30 : 24;
  const borderColor = isPrimaryHighlighted ? '#0A0A0A' : meta.pinBorder;
  const ringShadow = isPrimaryHighlighted
    ? '0 0 0 3px rgba(250,204,21,0.9), 0 3px 8px rgba(0,0,0,0.35)'
    : '0 2px 5px rgba(0,0,0,0.28)';

  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;">
      <div style="width:${size}px;height:${size}px;border-radius:7px;background:${meta.pinColor};color:#FFFFFF;border:2.5px solid ${borderColor};display:flex;align-items:center;justify-content:center;font-weight:900;font-size:${isPrimaryHighlighted ? 13 : 11}px;box-shadow:${ringShadow};">
        ${meta.shortBadge}
      </div>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'koi-hai-facility-pin',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2 + 4)],
  });
}

function buildSafePopupElement(
  request: PinnedRequest,
  onJumpToCard: (id: string) => void,
): HTMLElement {
  const category = NEED_CATEGORIES[request.needType];
  const nearest = findNearestHelp(request.coords, request);
  const container = document.createElement('div');
  container.style.minWidth = '210px';
  container.style.maxWidth = '265px';
  container.style.fontFamily = 'inherit';

  const header = document.createElement('div');
  header.style.fontWeight = '800';
  header.style.fontSize = '13px';
  header.style.color = request.isSos ? '#B91C1C' : '#0A0A0A';
  header.textContent = request.isSos
    ? `SOS · ${request.referenceId} · ${request.sosTypeLabel || 'Rescue – Trapped (SOS)'}`
    : `${request.referenceId} · ${category.hindi} / ${category.english}`;
  container.appendChild(header);

  const meta = document.createElement('div');
  meta.style.fontWeight = '700';
  meta.style.fontSize = '12px';
  meta.style.color = '#334155';
  meta.style.marginTop = '2px';
  meta.textContent = `Urgency ${request.urgencyScore}/5 · ${request.peopleCount} लोग / people`;
  container.appendChild(meta);

  const loc = document.createElement('div');
  loc.style.fontWeight = '700';
  loc.style.fontSize = '13px';
  loc.style.color = '#0A0A0A';
  loc.style.marginTop = '6px';
  loc.style.lineHeight = '1.3';
  loc.textContent = request.location;
  container.appendChild(loc);

  const nearestBox = document.createElement('div');
  nearestBox.style.marginTop = '6px';
  nearestBox.style.padding = '5px 7px';
  nearestBox.style.borderRadius = '6px';
  nearestBox.style.background = '#F8FAFC';
  nearestBox.style.border = '1px solid #CBD5E1';
  nearestBox.style.fontSize = '11px';
  nearestBox.style.fontWeight = '700';
  nearestBox.style.color = '#0F172A';
  nearestBox.textContent = `नज़दीकी / Nearest: ${nearest.primary.facility.name} (${formatDistanceKm(nearest.primary.distanceKm)} km)`;
  container.appendChild(nearestBox);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'कार्ड देखें / View Card ↓';
  btn.style.marginTop = '8px';
  btn.style.width = '100%';
  btn.style.padding = '7px 10px';
  btn.style.borderRadius = '8px';
  btn.style.background = '#0A0A0A';
  btn.style.color = '#FFFFFF';
  btn.style.fontWeight = '800';
  btn.style.fontSize = '12px';
  btn.style.border = 'none';
  btn.style.cursor = 'pointer';
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onJumpToCard(request.id);
  });
  container.appendChild(btn);

  return container;
}

function buildSafeFacilityPopupElement(
  facility: EmergencyFacility,
  distanceKm: number,
  referenceId: string,
  isPrimary: boolean,
): HTMLElement {
  const typeMeta = FACILITY_TYPE_META[facility.type];
  const container = document.createElement('div');
  container.style.minWidth = '195px';
  container.style.maxWidth = '250px';
  container.style.fontFamily = 'inherit';

  const typeBadge = document.createElement('div');
  typeBadge.style.fontWeight = '800';
  typeBadge.style.fontSize = '11px';
  typeBadge.style.color = typeMeta.pinColor;
  typeBadge.textContent = `${typeMeta.hindi} / ${typeMeta.english}${isPrimary ? ' · ★ Primary' : ''}`;
  container.appendChild(typeBadge);

  const title = document.createElement('div');
  title.style.fontWeight = '800';
  title.style.fontSize = '13px';
  title.style.color = '#0A0A0A';
  title.style.marginTop = '2px';
  title.textContent = facility.name;
  container.appendChild(title);

  const area = document.createElement('div');
  area.style.fontWeight = '600';
  area.style.fontSize = '12px';
  area.style.color = '#334155';
  area.style.marginTop = '2px';
  area.textContent = `${facility.area}, ${facility.city}`;
  container.appendChild(area);

  const dist = document.createElement('div');
  dist.style.fontWeight = '800';
  dist.style.fontSize = '12px';
  dist.style.color = '#0F172A';
  dist.style.marginTop = '5px';
  dist.textContent = `${formatDistanceKm(distanceKm)} km from ${referenceId} · Tel: ${facility.phone}`;
  container.appendChild(dist);

  const disclaimer = document.createElement('div');
  disclaimer.style.fontWeight = '600';
  disclaimer.style.fontSize = '10px';
  disclaimer.style.color = '#64748B';
  disclaimer.style.marginTop = '5px';
  disclaimer.textContent = 'Approximate sample data for demo';
  container.appendChild(disclaimer);

  return container;
}

export function DelhiIncidentMap({
  requests,
  selectedId,
  onSelectRequest,
  onJumpToCard,
}: DelhiIncidentMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const facilitiesLayerRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Record<string, L.Marker>>({});
  const lastAutoFocusedIdRef = useRef<string | null>(null);

  const onSelectRef = useRef(onSelectRequest);
  const onJumpRef = useRef(onJumpToCard);

  useEffect(() => {
    onSelectRef.current = onSelectRequest;
  }, [onSelectRequest]);

  useEffect(() => {
    onJumpRef.current = onJumpToCard;
  }, [onJumpToCard]);

  const pinnedRequests = useMemo(
    () => requests.filter((r): r is PinnedRequest => r.coords !== null),
    [requests],
  );

  const unconfirmedCount = requests.length - pinnedRequests.length;

  // Identify newest report with a confirmed location so the map zooms to its area (Delhi, Bengaluru, or India GPS)
  const newestPinnedRequest = useMemo(() => {
    if (pinnedRequests.length === 0) return null;
    return pinnedRequests.reduce((newest, candidate) => {
      const newestTime = new Date(newest.createdAt).getTime() || 0;
      const candidateTime = new Date(candidate.createdAt).getTime() || 0;
      return candidateTime > newestTime ? candidate : newest;
    }, pinnedRequests[0]);
  }, [pinnedRequests]);

  // Initialize Leaflet + OpenStreetMap once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const initialCenter: L.LatLngExpression = newestPinnedRequest
      ? [newestPinnedRequest.coords.lat, newestPinnedRequest.coords.lng]
      : DELHI_CENTER;
    const initialZoom = newestPinnedRequest ? AREA_FOCUS_ZOOM : DEFAULT_ZOOM;

    const map = L.map(container, {
      center: initialCenter,
      zoom: initialZoom,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const facilitiesLayer = L.layerGroup().addTo(map);
    const markersLayer = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    facilitiesLayerRef.current = facilitiesLayer;
    markersLayerRef.current = markersLayer;

    if (newestPinnedRequest) {
      lastAutoFocusedIdRef.current = newestPinnedRequest.id;
    }

    // Ensure tiles size cleanly once mounted inside layout
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      facilitiesLayerRef.current = null;
      markersByIdRef.current = {};
      lastAutoFocusedIdRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-zoom map to the area of the newest report (Delhi, Bengaluru, or anywhere in India)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !newestPinnedRequest) return;
    if (lastAutoFocusedIdRef.current === newestPinnedRequest.id) return;

    lastAutoFocusedIdRef.current = newestPinnedRequest.id;
    map.setView(
      [newestPinnedRequest.coords.lat, newestPinnedRequest.coords.lng],
      AREA_FOCUS_ZOOM,
      { animate: true },
    );
  }, [newestPinnedRequest]);

  // Sync urgency-coloured incident pins + nearest-help facility pins whenever requests or selection change
  useEffect(() => {
    const layerGroup = markersLayerRef.current;
    const facilitiesLayer = facilitiesLayerRef.current;
    if (!layerGroup || !facilitiesLayer) return;

    layerGroup.clearLayers();
    facilitiesLayer.clearLayers();
    const nextMarkers: Record<string, L.Marker> = {};

    // Deduplicated nearest facilities to plot as distinct-coloured square pins
    const facilityPins = new Map<
      string,
      {
        facility: EmergencyFacility;
        distanceKm: number;
        referenceId: string;
        isPrimaryForFocus: boolean;
      }
    >();

    const focusRequest =
      (selectedId ? pinnedRequests.find((r) => r.id === selectedId) : null) ?? newestPinnedRequest;

    for (const req of pinnedRequests) {
      const isSelected = req.id === selectedId;
      const palette = getPinPalette(req);
      const category = NEED_CATEGORIES[req.needType];

      const marker = L.marker([req.coords.lat, req.coords.lng], {
        icon: createUrgencyDivIcon(req, isSelected),
        zIndexOffset: isSelected ? 1000 : palette.zIndexOffset,
        title: `${req.referenceId} · ${category.english} · Urgency ${req.urgencyScore}/5`,
      });

      marker.bindPopup(
        buildSafePopupElement(req, (id) => onJumpRef.current(id)),
        { closeButton: true, autoPan: true },
      );

      marker.on('click', () => {
        onSelectRef.current(req.id);
      });

      marker.addTo(layerGroup);
      nextMarkers[req.id] = marker;

      // Register nearest hospital, police, and fire station for this report
      const nearest = findNearestHelp(req.coords, req);
      const isFocus = focusRequest?.id === req.id;
      const entries = [nearest.hospital, nearest.police, nearest.fire];

      for (const item of entries) {
        const isPrimaryForFocus = isFocus && item.facility.type === nearest.primaryType;
        const existing = facilityPins.get(item.facility.id);
        if (
          !existing ||
          isPrimaryForFocus ||
          (isFocus && !existing.isPrimaryForFocus) ||
          (!isFocus && !existing.isPrimaryForFocus && item.distanceKm < existing.distanceKm)
        ) {
          facilityPins.set(item.facility.id, {
            facility: item.facility,
            distanceKm: item.distanceKm,
            referenceId: req.referenceId,
            isPrimaryForFocus: existing?.isPrimaryForFocus || isPrimaryForFocus,
          });
        }
      }
    }

    // Draw dashed line from focused report to its highlighted primary nearest facility (when reasonably local)
    if (focusRequest) {
      const focusNearest = findNearestHelp(focusRequest.coords, focusRequest);
      if (focusNearest.primary.distanceKm <= 80) {
        const primaryMeta = FACILITY_TYPE_META[focusNearest.primaryType];
        L.polyline(
          [
            [focusRequest.coords.lat, focusRequest.coords.lng],
            [focusNearest.primary.facility.lat, focusNearest.primary.facility.lng],
          ],
          {
            color: primaryMeta.pinColor,
            weight: 3,
            opacity: 0.85,
            dashArray: '6 6',
          },
        ).addTo(facilitiesLayer);
      }
    }

    // Add distinct-coloured pins for nearest hospitals, police stations, and fire stations
    for (const entry of facilityPins.values()) {
      const { facility, distanceKm, referenceId, isPrimaryForFocus } = entry;
      const fMarker = L.marker([facility.lat, facility.lng], {
        icon: createFacilityDivIcon(facility, isPrimaryForFocus),
        zIndexOffset: isPrimaryForFocus ? 650 : 120,
        title: `${facility.name} (${FACILITY_TYPE_META[facility.type].english}, ${formatDistanceKm(distanceKm)} km)`,
      });

      fMarker.bindPopup(
        buildSafeFacilityPopupElement(facility, distanceKm, referenceId, isPrimaryForFocus),
        { closeButton: true, autoPan: true },
      );

      fMarker.addTo(facilitiesLayer);
    }

    markersByIdRef.current = nextMarkers;
  }, [pinnedRequests, selectedId, newestPinnedRequest]);

  // Smoothly pan/zoom to and open popup for the currently selected request (if it has a map pin)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedId) return;

    const selected = pinnedRequests.find((r) => r.id === selectedId);
    const marker = markersByIdRef.current[selectedId];
    if (!selected || !marker) return;

    const nextZoom = Math.max(map.getZoom(), AREA_FOCUS_ZOOM);
    map.setView([selected.coords.lat, selected.coords.lng], nextZoom, { animate: true });
    marker.openPopup();
  }, [pinnedRequests, selectedId]);

  const selectedRequest = pinnedRequests.find((r) => r.id === selectedId) ?? null;

  return (
    <section
      aria-label="Emergency Relief Pin Map"
      className="bg-white border-2 border-[#0A0A0A] rounded-3xl overflow-hidden"
    >
      {/* Map Header + Urgency & Facility Legend */}
      <div className="px-4 py-3.5 sm:px-6 bg-[#F5F5F2] border-b-2 border-[#0A0A0A] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="w-5 h-5 text-[#0A0A0A] shrink-0" aria-hidden="true" />
            <h2 className="text-lg sm:text-xl font-extrabold text-[#0A0A0A]">
              राहत मानचित्र / Relief Map
            </h2>
            <span className="text-sm font-bold text-[#334155] tabular-nums">
              · {pinnedRequests.length} {pinnedRequests.length === 1 ? 'pin' : 'pins'}
              {unconfirmedCount > 0 && ` · ${unconfirmedCount} unconfirmed`}
            </span>
          </div>

          {/* Clean Urgency Colour Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm font-bold text-[#0A0A0A]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded-full bg-[#DC2626] border border-[#0A0A0A] inline-block" />
              5 Red
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded-full bg-[#EA580C] border border-[#0A0A0A] inline-block" />
              4 Orange
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded-full bg-[#FACC15] border border-[#0A0A0A] inline-block" />
              3 Yellow
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded-full bg-[#16A34A] border border-[#0A0A0A] inline-block" />
              1–2 Green
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded-full bg-[#6B7280] border border-[#0A0A0A] inline-block" />
              Resolved
            </span>
          </div>
        </div>

        {/* Nearest Help Facility Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-neutral-300 text-xs font-bold text-[#334155]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#0A0A0A]">
            <span className="text-[#334155]">नज़दीकी मदद / Nearest Help:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 rounded bg-[#0D9488] text-white text-[10px] font-extrabold inline-flex items-center justify-center border border-[#0A0A0A]">
                H
              </span>
              अस्पताल / Hospital
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 rounded bg-[#1D4ED8] text-white text-[10px] font-extrabold inline-flex items-center justify-center border border-[#0A0A0A]">
                P
              </span>
              पुलिस / Police
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 rounded bg-[#BE185D] text-white text-[10px] font-extrabold inline-flex items-center justify-center border border-[#0A0A0A]">
                F
              </span>
              अग्निशमन / Fire
            </span>
          </div>
          <span className="text-[11px] font-semibold text-[#475569]">
            {FACILITIES_DATA_DISCLAIMER}
          </span>
        </div>
      </div>

      {/* Interactive Leaflet / OpenStreetMap Canvas (isolated stacking context below sticky header) */}
      <div className="relative isolate z-0 w-full h-[320px] sm:h-[380px] lg:h-[420px] bg-[#E5E7EB]">
        <div
          ref={mapContainerRef}
          className="w-full h-full"
          aria-label={`OpenStreetMap showing ${pinnedRequests.length} emergency requests and nearest help facilities`}
        />

        {pinnedRequests.length === 0 && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-[450] bg-white/95 border-2 border-[#0A0A0A] rounded-2xl px-4 py-2 shadow-sm">
            <p className="text-sm sm:text-base font-extrabold text-[#0A0A0A] whitespace-nowrap">
              {requests.length > 0
                ? 'स्थान अपुष्ट / Location unconfirmed (no map pins)'
                : 'इस फ़िल्टर में कोई पिन नहीं है / No pins for this filter yet'}
            </p>
          </div>
        )}
      </div>

      {/* Selected Pin Quick Summary Strip */}
      {selectedRequest && (
        <div className="px-4 py-3.5 sm:px-6 bg-white border-t-2 border-[#0A0A0A] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#334155]">
              {selectedRequest.isSos && (
                <span className="px-2 py-0.5 rounded bg-[#DC2626] text-white text-xs font-black">
                  SOS
                </span>
              )}
              <span className="text-[#0A0A0A] tabular-nums">{selectedRequest.referenceId}</span>
              <span aria-hidden="true">·</span>
              <span>
                {selectedRequest.isSos
                  ? selectedRequest.sosTypeLabel || 'Rescue – Trapped (SOS)'
                  : `${NEED_CATEGORIES[selectedRequest.needType].hindi} / ${NEED_CATEGORIES[selectedRequest.needType].english}`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Urgency {selectedRequest.urgencyScore}/5</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{selectedRequest.peopleCount} लोग / people</span>
            </div>
            <p className="text-base font-extrabold text-[#0A0A0A] truncate mt-0.5">
              {selectedRequest.location}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onJumpToCard(selectedRequest.id)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 text-white text-sm font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>कार्ड देखें / View Card</span>
            <ArrowDown className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}
