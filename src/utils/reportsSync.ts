import { resolveDelhiCoords } from '../data/delhiDemoData';
import type { DashboardRequest, DelhiCoords, RequestStatus } from '../types/emergency';

const OFFLINE_QUEUE_KEY = 'koi_hai_offline_sync_v1';
const REQUEST_TIMEOUT_MS = 5000;

export interface PendingReportPatch {
  id: string;
  status?: RequestStatus;
  translation_hi?: string;
  translation_en?: string;
  location?: string;
  locationNeedsConfirmation?: boolean;
  specialCases?: string;
  coords?: DelhiCoords | null;
  gpsUpdatedAt?: string;
}

export interface OfflineSyncQueue {
  reports: DashboardRequest[];
  patches: PendingReportPatch[];
}

function emptyQueue(): OfflineSyncQueue {
  return { reports: [], patches: [] };
}

export function loadOfflineQueue(): OfflineSyncQueue {
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return emptyQueue();
    const parsed = JSON.parse(raw) as Partial<OfflineSyncQueue>;
    return {
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      patches: Array.isArray(parsed.patches) ? parsed.patches : [],
    };
  } catch {
    return emptyQueue();
  }
}

export function saveOfflineQueue(queue: OfflineSyncQueue): void {
  try {
    if (queue.reports.length === 0 && queue.patches.length === 0) {
      window.localStorage.removeItem(OFFLINE_QUEUE_KEY);
      return;
    }
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}

export function clearOfflineQueue(): void {
  saveOfflineQueue(emptyQueue());
}

export function getPendingSyncIds(queue: OfflineSyncQueue): string[] {
  const ids = new Set<string>();
  for (const r of queue.reports) ids.add(r.id);
  for (const p of queue.patches) ids.add(p.id);
  return Array.from(ids);
}

export function enqueueOfflineReport(report: DashboardRequest): OfflineSyncQueue {
  const queue = loadOfflineQueue();
  const idx = queue.reports.findIndex((item) => item.id === report.id);
  const nextReports = [...queue.reports];
  if (idx >= 0) {
    nextReports[idx] = report;
  } else {
    nextReports.unshift(report);
  }
  const nextQueue: OfflineSyncQueue = { ...queue, reports: nextReports };
  saveOfflineQueue(nextQueue);
  return nextQueue;
}

export function removeOfflineReport(id: string): OfflineSyncQueue {
  const queue = loadOfflineQueue();
  const nextQueue: OfflineSyncQueue = {
    ...queue,
    reports: queue.reports.filter((item) => item.id !== id),
  };
  saveOfflineQueue(nextQueue);
  return nextQueue;
}

export function enqueueOfflinePatch(patch: PendingReportPatch): OfflineSyncQueue {
  const queue = loadOfflineQueue();
  // If the report itself is still queued locally, fold the patch directly into it
  const reportIdx = queue.reports.findIndex((item) => item.id === patch.id);
  if (reportIdx >= 0) {
    const existing = queue.reports[reportIdx];
    const nextReports = [...queue.reports];
    nextReports[reportIdx] = {
      ...existing,
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.translation_hi ? { translation_hi: patch.translation_hi } : {}),
      ...(patch.translation_en ? { translation_en: patch.translation_en } : {}),
      ...(patch.location ? { location: patch.location } : {}),
      ...(typeof patch.locationNeedsConfirmation === 'boolean'
        ? { locationNeedsConfirmation: patch.locationNeedsConfirmation }
        : {}),
      ...(patch.specialCases ? { specialCases: patch.specialCases } : {}),
      ...(patch.coords !== undefined ? { coords: patch.coords } : {}),
      ...(patch.gpsUpdatedAt ? { gpsUpdatedAt: patch.gpsUpdatedAt } : {}),
    };
    const nextQueue: OfflineSyncQueue = { ...queue, reports: nextReports };
    saveOfflineQueue(nextQueue);
    return nextQueue;
  }

  const patchIdx = queue.patches.findIndex((item) => item.id === patch.id);
  const nextPatches = [...queue.patches];
  if (patchIdx >= 0) {
    nextPatches[patchIdx] = { ...nextPatches[patchIdx], ...patch };
  } else {
    nextPatches.push(patch);
  }
  const nextQueue: OfflineSyncQueue = { ...queue, patches: nextPatches };
  saveOfflineQueue(nextQueue);
  return nextQueue;
}

export function mergeServerAndOfflineReports(
  serverReports: DashboardRequest[],
  queue: OfflineSyncQueue,
): DashboardRequest[] {
  const patchMap = new Map<string, PendingReportPatch>();
  for (const p of queue.patches) {
    patchMap.set(p.id, p);
  }

  const serverIds = new Set<string>();
  const mergedServer = serverReports.map((item) => {
    serverIds.add(item.id);
    const patch = patchMap.get(item.id);
    if (!patch) return item;
    return {
      ...item,
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.translation_hi ? { translation_hi: patch.translation_hi } : {}),
      ...(patch.translation_en ? { translation_en: patch.translation_en } : {}),
      ...(patch.location ? { location: patch.location } : {}),
      ...(typeof patch.locationNeedsConfirmation === 'boolean'
        ? { locationNeedsConfirmation: patch.locationNeedsConfirmation }
        : {}),
      ...(patch.specialCases ? { specialCases: patch.specialCases } : {}),
      ...(patch.coords !== undefined ? { coords: patch.coords } : {}),
      ...(patch.gpsUpdatedAt ? { gpsUpdatedAt: patch.gpsUpdatedAt } : {}),
    };
  });

  const unsyncedOnly = queue.reports.filter((item) => !serverIds.has(item.id));
  return [...unsyncedOnly, ...mergedServer];
}

async function fetchWithTimeout(input: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function normalizeServerReport(raw: DashboardRequest): DashboardRequest {
  const rawCoords = raw.coords;
  let coords: DelhiCoords | null = null;
  if (
    rawCoords &&
    typeof rawCoords.lat === 'number' &&
    typeof rawCoords.lng === 'number' &&
    !rawCoords.approximate
  ) {
    coords = rawCoords;
  } else if (raw.location) {
    coords = resolveDelhiCoords(raw.location);
  }
  return { ...raw, coords };
}

export async function fetchReportsFromServer(): Promise<DashboardRequest[]> {
  const res = await fetchWithTimeout('/api/reports', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`GET /api/reports failed (${res.status})`);
  }
  const data = (await res.json()) as { reports?: DashboardRequest[] };
  if (!Array.isArray(data.reports)) {
    throw new Error('Malformed /api/reports response');
  }
  return data.reports.map(normalizeServerReport);
}

export async function postReportToServer(report: DashboardRequest): Promise<DashboardRequest> {
  const res = await fetchWithTimeout('/api/reports', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(report),
  });
  if (!res.ok) {
    throw new Error(`POST /api/reports failed (${res.status})`);
  }
  const data = (await res.json()) as { report?: DashboardRequest };
  return data.report ? normalizeServerReport(data.report) : report;
}

export async function patchReportOnServer(
  id: string,
  patch: Omit<PendingReportPatch, 'id'>,
): Promise<{ ok: boolean; notFound?: boolean; report?: DashboardRequest }> {
  const res = await fetchWithTimeout(`/api/reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(patch),
  });
  if (res.status === 404) {
    return { ok: false, notFound: true };
  }
  if (!res.ok) {
    throw new Error(`PATCH /api/reports/${id} failed (${res.status})`);
  }
  const data = (await res.json()) as { report?: DashboardRequest };
  return { ok: true, report: data.report ? normalizeServerReport(data.report) : undefined };
}

export async function loadDemoReportsOnServer(): Promise<DashboardRequest[]> {
  const res = await fetchWithTimeout('/api/reports/load-demo', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`POST /api/reports/load-demo failed (${res.status})`);
  }
  const data = (await res.json()) as { reports?: DashboardRequest[] };
  return Array.isArray(data.reports) ? data.reports.map(normalizeServerReport) : [];
}

export async function clearReportsOnServer(): Promise<void> {
  const res = await fetchWithTimeout('/api/reports', {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`DELETE /api/reports failed (${res.status})`);
  }
}

export async function flushOfflineQueue(): Promise<{
  queue: OfflineSyncQueue;
  syncedAny: boolean;
}> {
  const current = loadOfflineQueue();
  if (current.reports.length === 0 && current.patches.length === 0) {
    return { queue: current, syncedAny: false };
  }

  let syncedAny = false;
  const remainingReports: DashboardRequest[] = [];
  for (const report of current.reports) {
    try {
      await postReportToServer(report);
      syncedAny = true;
    } catch {
      remainingReports.push(report);
    }
  }

  const remainingPatches: PendingReportPatch[] = [];
  for (const patch of current.patches) {
    const { id, ...fields } = patch;
    try {
      const result = await patchReportOnServer(id, fields);
      if (result.ok || result.notFound) {
        syncedAny = true;
      } else {
        remainingPatches.push(patch);
      }
    } catch {
      remainingPatches.push(patch);
    }
  }

  const nextQueue: OfflineSyncQueue = {
    reports: remainingReports,
    patches: remainingPatches,
  };
  saveOfflineQueue(nextQueue);
  return { queue: nextQueue, syncedAny };
}
