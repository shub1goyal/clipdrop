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

export interface CreatedClip {
  code: string;
  title: string;
  language: string;
  burn_after_read: boolean;
  expires_at: string;
  created_at: string;
  delete_token: string;
}

export interface RetrievedClip {
  code: string;
  title: string;
  language: string;
  content: string;
  burn_after_read: boolean;
  views: number;
  expires_at: string;
  created_at: string;
}

/**
 * Extracts a normalized 4-16 character clip code from either a raw code or a shared URL.
 */
export function parseClipCode(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  try {
    if (trimmed.includes('://') || trimmed.includes('?c=') || trimmed.includes('#')) {
      const normalizedUrl = trimmed.includes('://') ? trimmed : `https://example.com/${trimmed}`;
      const url = new URL(normalizedUrl);
      const queryCode = url.searchParams.get('c') || url.searchParams.get('code');
      if (queryCode) {
        return queryCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      }
      if (url.hash) {
        return url.hash.replace(/^#\/?/, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      }
    }
  } catch {
    // Fall back to direct character normalization
  }

  return trimmed.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/**
 * Builds a clean shareable link preserving the current base path (works on GitHub Pages subpaths).
 */
export function getShareUrl(code: string): string {
  const url = new URL(window.location.href);
  url.search = `?c=${encodeURIComponent(code)}`;
  url.hash = '';
  return url.toString();
}

export async function createClip(params: {
  content: string;
  language: string;
  title: string;
  ttlMinutes: number;
  burnAfterRead: boolean;
}): Promise<CreatedClip> {
  const { data, error } = await supabase.rpc('create_clip', {
    p_content: params.content,
    p_language: params.language,
    p_title: params.title,
    p_ttl_minutes: params.ttlMinutes,
    p_burn_after_read: params.burnAfterRead,
  });

  if (error) {
    throw new Error(error.message || 'Failed to save clip');
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.code) {
    throw new Error('Unexpected response from server while creating clip');
  }

  return row as CreatedClip;
}

export async function getClip(rawCode: string): Promise<RetrievedClip | null> {
  const code = parseClipCode(rawCode);
  if (code.length < 4) {
    return null;
  }

  const { data, error } = await supabase.rpc('get_clip', {
    p_code: code,
  });

  if (error) {
    throw new Error(error.message || 'Failed to retrieve clip');
  }

  const row = Array.isArray(data) ? data[0] : data;
  return (row as RetrievedClip | undefined) ?? null;
}

export async function deleteClip(code: string, deleteToken: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('delete_clip', {
    p_code: code,
    p_delete_token: deleteToken,
  });

  if (error) {
    throw new Error(error.message || 'Failed to delete clip');
  }

  return Boolean(data);
}
