import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Clock,
  Copy,
  Flame,
  Link2,
  Plus,
  QrCode,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import QRCode from 'qrcode';
import { formatTimeRemaining } from '../lib/history';
import { detectLanguage, LANGUAGES, getLanguageLabel } from '../lib/languages';
import { CreatedClip, createClip, deleteClip, getShareUrl } from '../lib/supabase';

interface CreateClipPanelProps {
  onClipCreated: (clip: CreatedClip) => void;
  onClipDeleted: (code: string) => void;
  onOpenClip: (code: string) => void;
}

const TTL_OPTIONS = [
  { minutes: 15, label: '15 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: 1440, label: '24 hours' },
  { minutes: 10080, label: '7 days' },
];

export function CreateClipPanel({
  onClipCreated,
  onClipDeleted,
  onOpenClip,
}: CreateClipPanelProps) {
  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('auto');
  const [ttlMinutes, setTtlMinutes] = useState(1440);
  const [burnAfterRead, setBurnAfterRead] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedClip | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(true);
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const resolvedLanguage = language === 'auto' ? detectLanguage(content) : language;
  const lineCount = content ? content.split('\n').length : 0;
  const charCount = content.length;

  useEffect(() => {
    if (!created) {
      setQrDataUrl(null);
      return;
    }

    const shareUrl = getShareUrl(created.code);
    QRCode.toDataURL(shareUrl, {
      width: 176,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(null));
  }, [created]);

  async function handleSave(e?: React.FormEvent) {
    e?.preventDefault();
    if (!content.trim() || isSaving) return;

    setIsSaving(true);
    setError(null);
    try {
      const result = await createClip({
        content,
        language: resolvedLanguage,
        title: title.trim(),
        ttlMinutes,
        burnAfterRead,
      });
      setCreated(result);
      onClipCreated(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save clip.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handlePasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setContent(text);
        setError(null);
        textareaRef.current?.focus();
      }
    } catch {
      setError('Clipboard read blocked by browser — paste directly into the editor with Ctrl/Cmd+V.');
      textareaRef.current?.focus();
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSave();
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const updated = content.slice(0, start) + '  ' + content.slice(end);
      setContent(updated);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  }

  async function handleFileDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    if (file.size > 200_000) {
      setError('File exceeds the 200,000-character limit.');
      return;
    }

    const text = await file.text();
    setContent(text);
    if (!title) {
      setTitle(file.name.slice(0, 120));
    }
    setError(null);
  }

  async function copyValue(value: string, field: 'code' | 'link') {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      setError('Could not access clipboard. Please copy manually.');
    }
  }

  async function handleDeleteEarly() {
    if (!created || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteClip(created.code, created.delete_token);
      onClipDeleted(created.code);
      setCreated(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete clip.');
    } finally {
      setIsDeleting(false);
    }
  }

  function handleReset() {
    setCreated(null);
    setContent('');
    setTitle('');
    setError(null);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  if (created) {
    const shareUrl = getShareUrl(created.code);
    return (
      <section className="card result-card" aria-live="polite">
        <div className="result-header">
          <div>
            <span className="badge badge-success">Ready to retrieve</span>
            <h2>Your clip is live</h2>
            <p className="muted">
              Open this site on your personal laptop and enter the code below — or open the direct
              link.
            </p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={handleReset}>
            <Plus size={16} />
            New Clip
          </button>
        </div>

        <div className="result-grid">
          <div className="result-main">
            <div className="code-box">
              <span className="code-label">UNIQUE RETRIEVAL CODE</span>
              <div className="code-row">
                <strong className="big-code" data-testid="generated-code">
                  {created.code}
                </strong>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => copyValue(created.code, 'code')}
                >
                  {copiedField === 'code' ? <Check size={16} /> : <Copy size={16} />}
                  {copiedField === 'code' ? 'Copied Code' : 'Copy Code'}
                </button>
              </div>
            </div>

            <div className="link-box">
              <span className="code-label">DIRECT LINK</span>
              <div className="link-row">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label="Direct share link"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => copyValue(shareUrl, 'link')}
                >
                  {copiedField === 'link' ? <Check size={16} /> : <Link2 size={16} />}
                  {copiedField === 'link' ? 'Copied' : 'Copy Link'}
                </button>
              </div>
            </div>

            <div className="meta-pills">
              <span className="pill">
                <Clock size={14} />
                {formatTimeRemaining(created.expires_at)}
              </span>
              <span className="pill">{getLanguageLabel(created.language)}</span>
              {created.title && <span className="pill">{created.title}</span>}
              {created.burn_after_read && (
                <span className="pill pill-warn">
                  <Flame size={14} />
                  Burns after 1st view
                </span>
              )}
            </div>

            <div className="result-actions">
              {!created.burn_after_read && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => onOpenClip(created.code)}
                >
                  Preview Clip
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowQr((v) => !v)}
              >
                <QrCode size={16} />
                {showQr ? 'Hide QR' : 'Show QR'}
              </button>
              <button
                type="button"
                className="btn btn-danger-ghost"
                onClick={handleDeleteEarly}
                disabled={isDeleting}
              >
                <Trash2 size={16} />
                {isDeleting ? 'Deleting...' : 'Delete Now'}
              </button>
            </div>
          </div>

          {showQr && qrDataUrl && (
            <div className="qr-card">
              <img src={qrDataUrl} alt={`QR code for clip ${created.code}`} width={176} height={176} />
              <span>Scan to open on another device</span>
            </div>
          )}
        </div>

        {error && <p className="error-banner">{error}</p>}
      </section>
    );
  }

  return (
    <form className="card editor-card" onSubmit={handleSave}>
      <div className="editor-toolbar">
        <input
          type="text"
          className="title-input"
          placeholder="Optional label (e.g. auth-fix.ts, .env snippet)"
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <div className="toolbar-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={handlePasteFromClipboard}
            title="Paste from system clipboard"
          >
            <ClipboardPaste size={15} />
            Paste
          </button>

          <select
            aria-label="Syntax highlighting language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="select-input"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.id === 'auto' && content.trim()
                  ? `Auto (${getLanguageLabel(resolvedLanguage)})`
                  : lang.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        className={`textarea-wrap ${isDragging ? 'is-dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleFileDrop}
      >
        <textarea
          ref={textareaRef}
          className="code-textarea"
          placeholder="Paste your code, command, JSON, or notes here... (or drop a text file)"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={200000}
          spellCheck={false}
          autoFocus
        />
        {isDragging && (
          <div className="drop-overlay">
            <Upload size={24} />
            <span>Drop file to load its text</span>
          </div>
        )}
      </div>

      <div className="editor-footer">
        <div className="options-row">
          <div className="ttl-group" role="group" aria-label="Expiration time">
            <span className="opt-label">
              <Clock size={14} />
              Expires:
            </span>
            {TTL_OPTIONS.map((opt) => (
              <button
                key={opt.minutes}
                type="button"
                className={`chip ${ttlMinutes === opt.minutes ? 'chip-active' : ''}`}
                onClick={() => setTtlMinutes(opt.minutes)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="toggle-pill" title="Permanently delete clip after the first retrieval">
            <input
              type="checkbox"
              checked={burnAfterRead}
              onChange={(e) => setBurnAfterRead(e.target.checked)}
            />
            <Flame size={14} />
            <span>Burn after reading</span>
          </label>
        </div>

        <div className="submit-row">
          <span className="stats-text">
            {lineCount} {lineCount === 1 ? 'line' : 'lines'} · {charCount.toLocaleString()} / 200,000
            chars
          </span>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!content.trim() || isSaving}
          >
            <Send size={16} />
            {isSaving ? 'Saving...' : 'Save & Get Code'}
          </button>
        </div>
      </div>

      {error && <p className="error-banner">{error}</p>}
    </form>
  );
}
