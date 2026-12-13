import { CloudOff, Home, MapPin, PhoneCall, Square, Volume2 } from 'lucide-react';
import type { DelhiCoords } from '../types/emergency';

export type SosGpsStatus = 'acquiring' | 'found' | 'failed';

interface SosTrappedLocatorProps {
  referenceId: string;
  isSirenActive: boolean;
  gpsStatus: SosGpsStatus;
  coords: DelhiCoords | null;
  locationLabel: string;
  lastGpsUpdatedAt: string | null;
  isPendingOfflineSync: boolean;
  onStopSiren: () => void;
  onRestartSiren: () => void;
  onExitSosMode: () => void;
}

function formatClockTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function SosTrappedLocator({
  referenceId,
  isSirenActive,
  gpsStatus,
  coords,
  locationLabel,
  lastGpsUpdatedAt,
  isPendingOfflineSync,
  onStopSiren,
  onRestartSiren,
  onExitSosMode,
}: SosTrappedLocatorProps) {
  const lastUpdatedStr = formatClockTime(lastGpsUpdatedAt);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="SOS Trapped Emergency Locator"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-between p-4 sm:p-8 overflow-y-auto ${
        isSirenActive ? 'animate-sos-flash' : 'bg-[#7F1D1D]'
      }`}
    >
      {/* Top Status Strip */}
      <div className="w-full max-w-2xl flex flex-wrap items-center justify-between gap-2 bg-[#0A0A0A] text-white border-4 border-white rounded-2xl px-4 py-3 shadow-lg">
        <div className="flex items-center gap-2.5">
          <span className="px-3 py-1 rounded-lg bg-[#DC2626] text-white font-black text-base sm:text-lg tracking-wider border-2 border-white">
            🆘 SOS
          </span>
          <span className="text-base sm:text-lg font-extrabold tabular-nums">
            {referenceId}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-extrabold">
          <span className="px-2.5 py-1 rounded-lg bg-white text-[#0A0A0A]">
            Rescue – Trapped (SOS)
          </span>
          {isPendingOfflineSync && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FEF08A] text-[#0A0A0A]">
              <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Offline – will sync</span>
            </span>
          )}
        </div>
      </div>

      {/* Main High-Contrast Locator Message Card */}
      <div className="w-full max-w-2xl my-auto py-4">
        <div className="bg-white/95 text-[#0A0A0A] border-4 border-[#0A0A0A] rounded-3xl p-6 sm:p-8 text-center space-y-5 shadow-2xl">
          <div className="inline-flex items-center justify-center gap-2 px-4 py-1.5 rounded-xl bg-[#DC2626] text-white font-extrabold text-sm sm:text-base border-2 border-[#0A0A0A]">
            <Volume2
              className={`w-5 h-5 shrink-0 ${isSirenActive ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            <span>
              {isSirenActive
                ? 'सायरन चालू है / SIREN ACTIVE · SOS – no voice'
                : gpsStatus === 'acquiring'
                  ? 'SOS भेजा जा रहा है... / SENDING SOS · SOS – no voice'
                  : 'सायरन बंद है / SIREN STOPPED · SOS – no voice'}
            </span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-[#0A0A0A] leading-tight">
            मदद आ रही है – आवाज़ से आपको ढूँढा जाएगा
          </h1>
          <p className="text-lg sm:text-2xl font-extrabold text-[#991B1B] leading-snug">
            Help is coming – rescuers will find you by this sound
          </p>

          {/* Live GPS Status Box */}
          <div className="rounded-2xl bg-[#F5F5F2] border-2 border-[#0A0A0A] px-4 py-3.5 text-left space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-extrabold text-[#334155]">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#DC2626] shrink-0" aria-hidden="true" />
                <span>GPS स्थान / Location</span>
              </span>
              {isSirenActive && (
                <span className="text-[#0A0A0A]">
                  हर 60 सेकंड में अपडेट / Updates every 60s
                </span>
              )}
            </div>

            {gpsStatus === 'acquiring' ? (
              <p className="text-base sm:text-lg font-extrabold text-[#0A0A0A]">
                GPS स्थान प्राप्त किया जा रहा है... / Acquiring GPS location...
              </p>
            ) : coords ? (
              <p className="text-base sm:text-lg font-extrabold text-[#0A0A0A] tabular-nums">
                {locationLabel}
              </p>
            ) : (
              <p className="text-base sm:text-lg font-extrabold text-[#991B1B]">
                स्थान अपुष्ट / Location unconfirmed
              </p>
            )}

            {lastUpdatedStr && (
              <p className="text-xs font-bold text-[#475569] tabular-nums">
                अंतिम अपडेट / Last sent: {lastUpdatedStr}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Giant Stop Button (or Stopped Controls) */}
      <div className="w-full max-w-2xl space-y-3 pb-2">
        {isSirenActive || gpsStatus === 'acquiring' ? (
          <button
            type="button"
            onClick={onStopSiren}
            className="w-full min-h-[84px] sm:min-h-[96px] px-6 py-5 rounded-3xl bg-[#0A0A0A] hover:bg-neutral-800 text-[#FEF08A] border-4 border-white font-black text-2xl sm:text-3xl flex items-center justify-center gap-3.5 shadow-2xl cursor-pointer active:scale-[0.98] transition-transform"
          >
            <Square className="w-8 h-8 fill-[#FEF08A] shrink-0" aria-hidden="true" />
            <span>बंद करें / Stop</span>
          </button>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onRestartSiren}
              className="w-full min-h-[68px] px-6 py-4 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] text-white border-4 border-white font-extrabold text-xl sm:text-2xl flex items-center justify-center gap-3 cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Volume2 className="w-7 h-7 shrink-0" aria-hidden="true" />
              <span>सायरन फिर चलाएं / Restart Siren</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <a
                href="tel:112"
                className="min-h-[60px] px-5 py-3.5 rounded-2xl bg-[#FEF08A] hover:bg-[#FDE047] text-[#0A0A0A] border-2 border-[#0A0A0A] font-extrabold text-lg flex items-center justify-center gap-2"
              >
                <PhoneCall className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>112 पर कॉल करें / Call 112</span>
              </a>

              <button
                type="button"
                onClick={onExitSosMode}
                className="min-h-[60px] px-5 py-3.5 rounded-2xl bg-white hover:bg-neutral-100 text-[#0A0A0A] border-2 border-[#0A0A0A] font-extrabold text-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <Home className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>मुख्य स्क्रीन / Back to Home</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
