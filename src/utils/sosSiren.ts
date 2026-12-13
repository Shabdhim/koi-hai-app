export interface GpsFix {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
}

const SOS_ONLY_PHRASES = [
  'bachao',
  'bachaao',
  'bachavo',
  'बचाओ',
  'बचाओं',
  'help',
  'हेल्प',
  'koi hai',
  'कोई है',
  'sos',
  's o s',
  'एसओएस',
  'एस ओ एस',
];

/**
 * Returns true ONLY if the caller said solely "bachao", "help", "koi hai", or "SOS"
 * (in Latin or Devanagari, optionally repeated) with nothing else.
 */
export function isSosOnlyUtterance(rawText: string): boolean {
  const normalized = (rawText || '')
    .toLowerCase()
    .replace(/[.,!?।|"'“”()\-–—_:/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return false;

  // Iteratively strip any of the allowed SOS phrases from the string; if nothing remains, it was SOS-only
  let remaining = normalized;
  let changed = true;
  while (changed && remaining.length > 0) {
    changed = false;
    for (const phrase of SOS_ONLY_PHRASES) {
      if (remaining === phrase) {
        remaining = '';
        changed = true;
        break;
      }
      if (remaining.startsWith(`${phrase} `)) {
        remaining = remaining.slice(phrase.length + 1).trim();
        changed = true;
        break;
      }
    }
  }

  return remaining.length === 0;
}

export function formatGpsLocationLabel(fix: GpsFix): string {
  const latStr = fix.lat.toFixed(5);
  const lngStr = fix.lng.toFixed(5);
  if (fix.accuracyMeters !== null && Number.isFinite(fix.accuracyMeters) && fix.accuracyMeters > 0) {
    return `GPS: ${latStr}, ${lngStr} (±${Math.round(fix.accuracyMeters)}m)`;
  }
  return `GPS: ${latStr}, ${lngStr}`;
}

export function getCurrentGpsPosition(timeoutMs = 10000): Promise<GpsFix | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }

    let settled = false;
    const finish = (result: GpsFix | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(safetyTimer);
      resolve(result);
    };

    const safetyTimer = window.setTimeout(() => {
      finish(null);
    }, timeoutMs + 1500);

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            finish(null);
            return;
          }
          const acc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
          finish({ lat, lng, accuracyMeters: acc });
        },
        () => {
          finish(null);
        },
        {
          enableHighAccuracy: true,
          timeout: timeoutMs,
          maximumAge: 0,
        },
      );
    } catch {
      finish(null);
    }
  });
}

// --- Web Audio API loud repeating emergency locator siren ---

let sirenAudioCtx: AudioContext | null = null;
let sirenMasterGain: GainNode | null = null;
let sirenIntervalId: number | null = null;
let sirenRunning = false;
const activeOscillators = new Set<OscillatorNode>();

function getOrCreateSirenContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sirenAudioCtx || sirenAudioCtx.state === 'closed') {
    sirenAudioCtx = new AudioCtx();
    sirenMasterGain = null;
  }
  return sirenAudioCtx;
}

/**
 * Must be called inside a user interaction (tap/click) so mobile & desktop browsers
 * permit loud Web Audio playback immediately.
 */
export function unlockSosSirenAudio(): void {
  const ctx = getOrCreateSirenContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {
      // Ignore autoplay resume errors
    });
  }
}

function playSirenCycle(ctx: AudioContext, destination: AudioNode): void {
  const now = ctx.currentTime;

  const schedulePulse = (startOffset: number, duration: number, startFreq: number, endFreq: number) => {
    const osc = ctx.createOscillator();
    const toneGain = ctx.createGain();

    // Sawtooth + triangle richness cuts through ambient noise clearly on phone speakers
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(startFreq, now + startOffset);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOffset + duration * 0.85);

    toneGain.gain.setValueAtTime(0.001, now + startOffset);
    toneGain.gain.linearRampToValueAtTime(0.95, now + startOffset + 0.03);
    toneGain.gain.setValueAtTime(0.95, now + startOffset + duration - 0.04);
    toneGain.gain.linearRampToValueAtTime(0.001, now + startOffset + duration);

    // Subtle bandpass/lowpass keeps the siren loud without harsh clipping distortion
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3400, now + startOffset);

    osc.connect(filter);
    filter.connect(toneGain);
    toneGain.connect(destination);

    activeOscillators.add(osc);
    osc.onended = () => {
      activeOscillators.delete(osc);
      try {
        osc.disconnect();
        filter.disconnect();
        toneGain.disconnect();
      } catch {
        // Already disconnected
      }
    };

    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.02);
  };

  // Classic two-tone high-visibility emergency locator siren (repeats every 1.4s)
  schedulePulse(0.0, 0.48, 880, 1760);
  schedulePulse(0.56, 0.48, 1760, 1046);
}

export function startSosSiren(): void {
  stopSosSiren();
  const ctx = getOrCreateSirenContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {
      // Ignore if still suspended
    });
  }

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-12, ctx.currentTime);
  compressor.knee.setValueAtTime(10, ctx.currentTime);
  compressor.ratio.setValueAtTime(8, ctx.currentTime);
  compressor.connect(ctx.destination);

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.9, ctx.currentTime);
  master.connect(compressor);
  sirenMasterGain = master;
  sirenRunning = true;

  playSirenCycle(ctx, master);
  sirenIntervalId = window.setInterval(() => {
    if (!sirenRunning || !sirenAudioCtx || !sirenMasterGain) return;
    if (sirenAudioCtx.state === 'suspended') {
      void sirenAudioCtx.resume().catch(() => {});
    }
    playSirenCycle(sirenAudioCtx, sirenMasterGain);
  }, 1350);
}

export function stopSosSiren(): void {
  sirenRunning = false;
  if (sirenIntervalId !== null) {
    window.clearInterval(sirenIntervalId);
    sirenIntervalId = null;
  }

  for (const osc of Array.from(activeOscillators)) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // Ignore already stopped oscillators
    }
  }
  activeOscillators.clear();

  if (sirenMasterGain && sirenAudioCtx) {
    try {
      sirenMasterGain.gain.cancelScheduledValues(sirenAudioCtx.currentTime);
      sirenMasterGain.gain.setValueAtTime(0, sirenAudioCtx.currentTime);
      sirenMasterGain.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    sirenMasterGain = null;
  }
}

export function isSosSirenRunning(): boolean {
  return sirenRunning;
}
