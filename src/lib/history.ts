export interface LocalClipEntry {
  code: string;
  title: string;
  language: string;
  burnAfterRead: boolean;
  expiresAt: string;
  createdAt: string;
  deleteToken: string;
}

const STORAGE_KEY = 'clipdrop.recent_clips.v1';
const MAX_ENTRIES = 12;

export function loadRecentClips(): LocalClipEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LocalClipEntry[];
    const now = Date.now();
    const active = parsed.filter((item) => new Date(item.expiresAt).getTime() > now);
    if (active.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(active));
    }
    return active;
  } catch {
    return [];
  }
}

export function saveRecentClip(entry: LocalClipEntry): LocalClipEntry[] {
  const existing = loadRecentClips().filter((item) => item.code !== entry.code);
  const updated = [entry, ...existing].slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function removeRecentClip(code: string): LocalClipEntry[] {
  const updated = loadRecentClips().filter((item) => item.code !== code);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function formatTimeRemaining(expiresAtIso: string, nowMs = Date.now()): string {
  const diffMs = new Date(expiresAtIso).getTime() - nowMs;
  if (diffMs <= 0) return 'Expired';

  const totalMinutes = Math.ceil(diffMs / 60000);
  if (totalMinutes < 60) return `${totalMinutes}m left`;

  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 24) {
    return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
  }

  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h left` : `${days}d left`;
}
