import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const BUCKET = "clipdrop-files";
const MAX_FILE_BYTES = 52_428_800; // 50 MB
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-vault-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function getAdminClient() {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  let secretKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const rawSecrets = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (rawSecrets) {
    try {
      const parsed = JSON.parse(rawSecrets) as Record<string, string>;
      if (parsed?.default) {
        secretKey = parsed.default;
      }
    } catch {
      // Fallback to SUPABASE_SERVICE_ROLE_KEY
    }
  }
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secretHex: string): Promise<CryptoKey> {
  const keyBytes = new TextEncoder().encode(secretHex);
  return crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function signSessionToken(pinVersion: number, secretHex: string): Promise<string> {
  const payload = {
    v: pinVersion,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await importHmacKey(secretHex);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encodedPayload));
  return `${encodedPayload}.${toBase64Url(new Uint8Array(sig))}`;
}

async function verifySessionToken(
  token: string | null,
  expectedVersion: number,
  secretHex: string
): Promise<boolean> {
  if (!token || !token.includes(".")) return false;
  const [encodedPayload, encodedSig] = token.split(".", 2);
  if (!encodedPayload || !encodedSig) return false;

  try {
    const key = await importHmacKey(secretHex);
    const sigBytes = fromBase64Url(encodedSig);
    const validSig = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes,
      new TextEncoder().encode(encodedPayload)
    );
    if (!validSig) return false;

    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(encodedPayload))) as {
      v?: number;
      exp?: number;
    };
    return (
      payload.v === expectedVersion &&
      typeof payload.exp === "number" &&
      payload.exp > Date.now()
    );
  } catch {
    return false;
  }
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^_+|_+$/g, "");
  return (cleaned || "file").slice(0, 120);
}

interface VaultItem {
  id: string;
  kind: "text" | "file";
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

async function attachPreviewUrls(
  supabaseAdmin: ReturnType<typeof getAdminClient>,
  items: VaultItem[]
): Promise<VaultItem[]> {
  return Promise.all(
    items.map(async (item) => {
      if (
        item.kind === "file" &&
        item.file_path &&
        item.mime_type &&
        item.mime_type.startsWith("image/")
      ) {
        const { data } = await supabaseAdmin.storage
          .from(BUCKET)
          .createSignedUrl(item.file_path, 3600);
        return { ...item, preview_url: data?.signedUrl ?? null };
      }
      return item;
    })
  );
}

async function purgeExpiredStorage(supabaseAdmin: ReturnType<typeof getAdminClient>) {
  const { data: expiredRows } = await supabaseAdmin.rpc("vault_purge_expired");
  const paths = (Array.isArray(expiredRows) ? expiredRows : [])
    .map((r: { file_path?: string | null }) => r.file_path)
    .filter((p): p is string => Boolean(p));

  if (paths.length > 0) {
    await supabaseAdmin.storage.from(BUCKET).remove(paths);
  }
}

async function requireValidSession(
  req: Request,
  supabaseAdmin: ReturnType<typeof getAdminClient>
): Promise<boolean> {
  const token = req.headers.get("x-vault-token");
  if (!token) return false;

  const { data, error } = await supabaseAdmin.rpc("vault_get_auth_state");
  if (error) return false;

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.token_secret) return false;

  return verifySessionToken(token, row.pin_version, row.token_secret);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const supabaseAdmin = getAdminClient();

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid JSON payload" }, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";

  try {
    if (action === "status") {
      const { data, error } = await supabaseAdmin.rpc("vault_status");
      if (error) return json({ error: error.message }, 500);
      const row = Array.isArray(data) ? data[0] : data;
      return json(row ?? { initialized: false, locked_until: null, failed_attempts: 0 });
    }

    if (action === "setup_pin") {
      const pin = typeof body.pin === "string" ? body.pin.trim() : "";
      if (pin.length < 4 || pin.length > 64) {
        return json({ error: "PIN must be between 4 and 64 characters." }, 400);
      }

      const { data, error } = await supabaseAdmin.rpc("vault_setup_pin", { p_pin: pin });
      if (error) {
        const status = error.code === "23505" ? 409 : 400;
        return json({ error: error.message }, status);
      }
      const row = Array.isArray(data) ? data[0] : data;
      const token = await signSessionToken(row.pin_version, row.token_secret);
      return json({ token });
    }

    if (action === "unlock") {
      const pin = typeof body.pin === "string" ? body.pin.trim() : "";
      if (!pin) return json({ error: "PIN is required." }, 400);

      const { data, error } = await supabaseAdmin.rpc("vault_verify_pin", { p_pin: pin });
      if (error) return json({ error: error.message }, 400);

      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.ok) {
        const status = row?.locked_until ? 429 : 401;
        return json(
          {
            ok: false,
            locked_until: row?.locked_until ?? null,
            remaining_attempts: row?.remaining_attempts ?? 0,
            error: row?.locked_until
              ? "Too many incorrect PIN attempts. Vault temporarily locked."
              : `Incorrect PIN. ${row?.remaining_attempts ?? 0} attempts remaining.`,
          },
          status
        );
      }

      const token = await signSessionToken(row.pin_version, row.token_secret);
      return json({ ok: true, token });
    }

    // All remaining actions require a valid vault session token
    const authorized = await requireValidSession(req, supabaseAdmin);
    if (!authorized) {
      return json({ error: "Session expired or invalid. Please unlock with your PIN." }, 401);
    }

    if (action === "change_pin") {
      const currentPin = typeof body.currentPin === "string" ? body.currentPin.trim() : "";
      const newPin = typeof body.newPin === "string" ? body.newPin.trim() : "";
      if (newPin.length < 4 || newPin.length > 64) {
        return json({ error: "New PIN must be between 4 and 64 characters." }, 400);
      }

      const { data, error } = await supabaseAdmin.rpc("vault_change_pin", {
        p_current_pin: currentPin,
        p_new_pin: newPin,
      });
      if (error) return json({ error: error.message }, 400);

      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.ok) {
        return json(
          {
            ok: false,
            locked_until: row?.locked_until ?? null,
            remaining_attempts: row?.remaining_attempts ?? 0,
            error: row?.locked_until
              ? "Too many incorrect PIN attempts. Temporarily locked."
              : `Current PIN is incorrect (${row?.remaining_attempts ?? 0} attempts left).`,
          },
          row?.locked_until ? 429 : 401
        );
      }

      const token = await signSessionToken(row.pin_version, row.token_secret);
      return json({ ok: true, token });
    }

    if (action === "list") {
      await purgeExpiredStorage(supabaseAdmin);
      const { data, error } = await supabaseAdmin.rpc("vault_list_items");
      if (error) return json({ error: error.message }, 500);
      const items = await attachPreviewUrls(
        supabaseAdmin,
        (Array.isArray(data) ? data : []) as VaultItem[]
      );
      return json({ items });
    }

    if (action === "save_text") {
      await purgeExpiredStorage(supabaseAdmin);
      const title = typeof body.title === "string" ? body.title : "";
      const language = typeof body.language === "string" ? body.language : "plaintext";
      const content = typeof body.content === "string" ? body.content : "";
      const ttlMinutes = typeof body.ttlMinutes === "number" ? body.ttlMinutes : 1440;

      const { data, error } = await supabaseAdmin.rpc("vault_create_item", {
        p_kind: "text",
        p_title: title,
        p_language: language,
        p_content: content,
        p_ttl_minutes: ttlMinutes,
      });
      if (error) return json({ error: error.message }, 400);

      const item = Array.isArray(data) ? data[0] : data;
      return json({ item });
    }

    if (action === "prepare_upload") {
      const fileName = typeof body.fileName === "string" ? body.fileName : "file";
      const fileSize = typeof body.fileSize === "number" ? body.fileSize : 0;

      if (fileSize <= 0 || fileSize > MAX_FILE_BYTES) {
        return json({ error: "File size must be between 1 byte and 50 MB." }, 400);
      }

      const safeName = sanitizeFileName(fileName);
      const path = `items/${crypto.randomUUID()}/${safeName}`;

      const { data, error } = await supabaseAdmin.storage
        .from(BUCKET)
        .createSignedUploadUrl(path);

      if (error || !data) {
        return json({ error: error?.message || "Failed to prepare file upload" }, 500);
      }

      return json({ path: data.path, signedUrl: data.signedUrl, token: data.token });
    }

    if (action === "finalize_upload") {
      await purgeExpiredStorage(supabaseAdmin);
      const filePath = typeof body.filePath === "string" ? body.filePath : "";
      const fileName = typeof body.fileName === "string" ? body.fileName : "file";
      const mimeType =
        typeof body.mimeType === "string" && body.mimeType
          ? body.mimeType
          : "application/octet-stream";
      const fileSize = typeof body.fileSize === "number" ? body.fileSize : 0;
      const title = typeof body.title === "string" ? body.title : "";
      const ttlMinutes = typeof body.ttlMinutes === "number" ? body.ttlMinutes : 1440;

      if (!filePath.startsWith("items/")) {
        return json({ error: "Invalid file path" }, 400);
      }

      const { data, error } = await supabaseAdmin.rpc("vault_create_item", {
        p_kind: "file",
        p_title: title || fileName,
        p_language: "plaintext",
        p_content: "",
        p_file_path: filePath,
        p_file_name: fileName,
        p_mime_type: mimeType,
        p_file_size: fileSize,
        p_ttl_minutes: ttlMinutes,
      });

      if (error) return json({ error: error.message }, 400);

      const rawItem = (Array.isArray(data) ? data[0] : data) as VaultItem;
      const [item] = await attachPreviewUrls(supabaseAdmin, [rawItem]);
      return json({ item });
    }

    if (action === "download_url") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return json({ error: "Item id required" }, 400);

      const { data, error } = await supabaseAdmin.rpc("vault_get_item", { p_id: id });
      if (error) return json({ error: error.message }, 400);

      const item = (Array.isArray(data) ? data[0] : data) as VaultItem | undefined;
      if (!item || !item.file_path) {
        return json({ error: "File not found or expired" }, 404);
      }

      const { data: signed, error: signErr } = await supabaseAdmin.storage
        .from(BUCKET)
        .createSignedUrl(item.file_path, 300, {
          download: item.file_name || true,
        });

      if (signErr || !signed?.signedUrl) {
        return json({ error: signErr?.message || "Could not create download URL" }, 500);
      }

      return json({ url: signed.signedUrl, fileName: item.file_name });
    }

    if (action === "delete") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return json({ error: "Item id required" }, 400);

      const { data, error } = await supabaseAdmin.rpc("vault_delete_item", { p_id: id });
      if (error) return json({ error: error.message }, 400);

      const row = Array.isArray(data) ? data[0] : data;
      if (row?.file_path) {
        await supabaseAdmin.storage.from(BUCKET).remove([row.file_path]);
      }

      return json({ deleted: true });
    }

    if (action === "clear_all") {
      const { data, error } = await supabaseAdmin.rpc("vault_clear_all");
      if (error) return json({ error: error.message }, 500);

      const paths = (Array.isArray(data) ? data : [])
        .map((r: { file_path?: string | null }) => r.file_path)
        .filter((p): p is string => Boolean(p));

      if (paths.length > 0) {
        await supabaseAdmin.storage.from(BUCKET).remove(paths);
      }

      return json({ cleared: true });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      500
    );
  }
});
