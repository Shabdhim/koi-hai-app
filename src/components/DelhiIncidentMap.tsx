import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowDown, MapPin } from 'lucide-react';
import { DashboardRequest, NEED_CATEGORIES } from '../types/emergency';

interface DelhiIncidentMapProps {
  requests: DashboardRequest[];
  selectedId: string | null;
  onSelectRequest: (id: string) => void;
  onJumpToCard: (id: string) => void;
}

const DELHI_CENTER: L.LatLngExpression = [28.6139, 77.209];
const DELHI_DEFAULT_ZOOM = 11;

function getPinPalette(request: DashboardRequest): {
  bg: string;
  text: string;
  border: string;
  zIndexOffset: number;
} {
  if (request.status === 'resolved') {
    return { bg: '#6B7280', text: '#FFFFFF', border: '#374151', zIndexOffset: 10 };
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
  const label = request.status === 'resolved' ? '✓' : String(request.urgencyScore);
  const borderColor = isSelected ? '#0A0A0A' : palette.border;
  const scale = isSelected ? 'scale(1.22)' : 'scale(1)';
  const ringShadow = isSelected
    ? '0 0 0 4px rgba(10,10,10,0.28), 0 3px 8px rgba(0,0,0,0.35)'
    : '0 2px 6px rgba(0,0,0,0.32)';

  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;transform:${scale};transform-origin:bottom center;transition:transform 150ms ease;">
      <div style="width:32px;height:32px;border-radius:9999px;background:${palette.bg};color:${palette.text};border:2.5px solid ${borderColor};display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;font-variant-numeric:tabular-nums;box-shadow:${ringShadow};">
        ${label}
      </div>
      <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid ${borderColor};margin-top:-1px;"></div>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'koi-hai-leaflet-pin',
    iconSize: [32, 40],
    iconAnchor: [16, 40],
    popupAnchor: [0, -40],
  });
}

function buildSafePopupElement(
  request: DashboardRequest,
  onJumpToCard: (id: string) => void,
): HTMLElement {
  const category = NEED_CATEGORIES[request.needType];
  const container = document.createElement('div');
  container.style.minWidth = '200px';
  container.style.maxWidth = '250px';
  container.style.fontFamily = 'inherit';

  const header = document.createElement('div');
  header.style.fontWeight = '800';
  header.style.fontSize = '13px';
  header.style.color = '#0A0A0A';
  header.textContent = `${request.referenceId} · ${category.hindi} / ${category.english}`;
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

export function DelhiIncidentMap({
  requests,
  selectedId,
  onSelectRequest,
  onJumpToCard,
}: DelhiIncidentMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Record<string, L.Marker>>({});

  const onSelectRef = useRef(onSelectRequest);
  const onJumpRef = useRef(onJumpToCard);

  useEffect(() => {
    onSelectRef.current = onSelectRequest;
  }, [onSelectRequest]);

  useEffect(() => {
    onJumpRef.current = onJumpToCard;
  }, [onJumpToCard]);

  // Initialize Leaflet + OpenStreetMap once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: DELHI_CENTER,
      zoom: DELHI_DEFAULT_ZOOM,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markersLayerRef.current = layerGroup;

    // Ensure tiles size cleanly once mounted inside layout
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      markersByIdRef.current = {};
    };
  }, []);

  // Sync urgency-coloured pins whenever requests or selection change
  useEffect(() => {
    const layerGroup = markersLayerRef.current;
    if (!layerGroup) return;

    layerGroup.clearLayers();
    const nextMarkers: Record<string, L.Marker> = {};

    for (const req of requests) {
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
    }

    markersByIdRef.current = nextMarkers;
  }, [requests, selectedId]);

  // Smoothly pan to and open popup for the currently selected request
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedId) return;

    const selected = requests.find((r) => r.id === selectedId);
    const marker = markersByIdRef.current[selectedId];
    if (!selected || !marker) return;

    map.panTo([selected.coords.lat, selected.coords.lng], { animate: true });
    marker.openPopup();
  }, [requests, selectedId]);

  const selectedRequest = requests.find((r) => r.id === selectedId) ?? null;

  return (
    <section
      aria-label="Delhi Emergency Pin Map"
      className="bg-white border-2 border-[#0A0A0A] rounded-3xl overflow-hidden"
    >
      {/* Map Header + Urgency Legend */}
      <div className="px-4 py-3.5 sm:px-6 bg-[#F5F5F2] border-b-2 border-[#0A0A0A] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MapPin className="w-5 h-5 text-[#0A0A0A] shrink-0" aria-hidden="true" />
          <h2 className="text-lg sm:text-xl font-extrabold text-[#0A0A0A]">
            दिल्ली मानचित्र / Delhi Relief Map
          </h2>
          <span className="text-sm font-bold text-[#334155] tabular-nums">
            · {requests.length} {requests.length === 1 ? 'pin' : 'pins'}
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

      {/* Interactive Leaflet / OpenStreetMap Canvas (isolated stacking context below sticky header) */}
      <div className="relative isolate z-0 w-full h-[320px] sm:h-[380px] lg:h-[420px] bg-[#E5E7EB]">
        <div
          ref={mapContainerRef}
          className="w-full h-full"
          aria-label={`OpenStreetMap of Delhi showing ${requests.length} emergency requests`}
        />

        {requests.length === 0 && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-[450] bg-white/95 border-2 border-[#0A0A0A] rounded-2xl px-4 py-2 shadow-sm">
            <p className="text-sm sm:text-base font-extrabold text-[#0A0A0A] whitespace-nowrap">
              इस फ़िल्टर में कोई पिन नहीं है / No pins for this filter yet
            </p>
          </div>
        )}
      </div>

      {/* Selected Pin Quick Summary Strip */}
      {selectedRequest && (
        <div className="px-4 py-3.5 sm:px-6 bg-white border-t-2 border-[#0A0A0A] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#334155]">
              <span className="text-[#0A0A0A] tabular-nums">{selectedRequest.referenceId}</span>
              <span aria-hidden="true">·</span>
              <span>
                {NEED_CATEGORIES[selectedRequest.needType].hindi} /{' '}
                {NEED_CATEGORIES[selectedRequest.needType].english}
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
