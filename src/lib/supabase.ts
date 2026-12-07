import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://mvhqxvibfzucrsjmznvn.supabase.co';
const SUPABASE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_fUylWaLWlgdJPyYTP0q0wQ_BBnk2326';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const VAULT_ENDPOINT = `${SUPABASE_URL}/functions/v1/vault`;
const STORAGE_KEY = 'clipdrop.vault_token.v1';

export interface VaultStatus {
  initialized: boolean;
  locked_until: string | null;
  failed_attempts: number;
}

export interface VaultItem {
  id: string;
  kind: 'text' | 'file';
  title: string;
  language: string;
  content: string;
  file_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  file_size: number | null;
  expires_at: string | null;
  created_at: string;
  preview_url?: string | null;
}

export class UnauthorizedError extends Error {
  constructor(message = 'Session expired or invalid.') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export function getSavedToken(): string | null {
  return localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
}

export function saveToken(token: string, remember: boolean): void {
  localStorage.removeItem(STORAGE_KEY);
  sessionStorage.removeItem(STORAGE_KEY);
  if (remember) {
    localStorage.setItem(STORAGE_KEY, token);
  } else {
    sessionStorage.setItem(STORAGE_KEY, token);
  }
}

export function clearSavedToken(): void {
  localStorage.removeItem(STORAGE_KEY);
  sessionStorage.removeItem(STORAGE_KEY);
}

export function isRememberedDevice(): boolean {
  return Boolean(localStorage.getItem(STORAGE_KEY));
}

async function callVault<T>(
  body: Record<string, unknown>,
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    apikey: SUPABASE_KEY,
    'Content-Type': 'application/json',
  };

  if (token) {
    headers['x-vault-token'] = token;
  }

  const res = await fetch(VAULT_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (!res.ok) {
    const msg =
      typeof payload.error === 'string' ? payload.error : `Request failed (${res.status})`;
    if (res.status === 401 && token) {
      throw new UnauthorizedError(msg);
    }
    throw new Error(msg);
  }

  return payload as T;
}

export async function getVaultStatus(): Promise<VaultStatus> {
  return callVault<VaultStatus>({ action: 'status' });
}

export async function setupVaultPin(pin: string): Promise<{ token: string }> {
  return callVault<{ token: string }>({ action: 'setup_pin', pin });
}

export async function unlockVault(pin: string): Promise<{ ok: boolean; token: string }> {
  return callVault<{ ok: boolean; token: string }>({ action: 'unlock', pin });
}

export async function changeVaultPin(
  token: string,
  currentPin: string,
  newPin: string
): Promise<{ ok: boolean; token: string }> {
  return callVault<{ ok: boolean; token: string }>(
    { action: 'change_pin', currentPin, newPin },
    token
  );
}

export async function listVaultItems(token: string): Promise<VaultItem[]> {
  const data = await callVault<{ items: VaultItem[] }>({ action: 'list' }, token);
  return data.items ?? [];
}

export async function saveTextItem(
  token: string,
  params: { title: string; language: string; content: string; ttlMinutes: number }
): Promise<VaultItem> {
  const data = await callVault<{ item: VaultItem }>(
    { action: 'save_text', ...params },
    token
  );
  return data.item;
}

export async function uploadFileItem(
  token: string,
  file: File,
  ttlMinutes: number
): Promise<VaultItem> {
  const prep = await callVault<{ path: string; signedUrl: string; token: string }>(
    {
      action: 'prepare_upload',
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      fileSize: file.size,
    },
    token
  );

  const { error: uploadErr } = await supabase.storage
    .from('clipdrop-files')
    .uploadToSignedUrl(prep.path, prep.token, file, {
      contentType: file.type || 'application/octet-stream',
    });

  if (uploadErr) {
    throw new Error(uploadErr.message || `Failed to upload ${file.name}`);
  }

  const finalized = await callVault<{ item: VaultItem }>(
    {
      action: 'finalize_upload',
      filePath: prep.path,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      fileSize: file.size,
      title: file.name,
      ttlMinutes,
    },
    token
  );

  return finalized.item;
}

export async function getDownloadUrl(
  token: string,
  id: string
): Promise<{ url: string; fileName: string | null }> {
  return callVault<{ url: string; fileName: string | null }>(
    { action: 'download_url', id },
    token
  );
}

export async function deleteVaultItem(token: string, id: string): Promise<void> {
  await callVault<{ deleted: boolean }>({ action: 'delete', id }, token);
}

export async function clearAllVaultItems(token: string): Promise<void> {
  await callVault<{ cleared: boolean }>({ action: 'clear_all' }, token);
}
