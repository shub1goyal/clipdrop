import React, { useRef, useState } from 'react';
import {
  ClipboardPaste,
  Clock,
  FileUp,
  Loader2,
  Send,
  Upload,
} from 'lucide-react';
import { detectLanguage, LANGUAGES, getLanguageLabel } from '../lib/languages';
import { VaultItem, saveTextItem, uploadFileItem } from '../lib/supabase';

interface ComposerCardProps {
  token: string;
  onItemAdded: (item: VaultItem) => void;
  onUnauthorized: () => void;
}

const TTL_OPTIONS = [
  { minutes: 60, label: '1 hour' },
  { minutes: 1440, label: '24 hours' },
  { minutes: 10080, label: '7 days' },
  { minutes: 43200, label: '30 days' },
  { minutes: 0, label: 'Keep' },
];

export function ComposerCard({ token, onItemAdded, onUnauthorized }: ComposerCardProps) {
  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('auto');
  const [ttlMinutes, setTtlMinutes] = useState(1440);

  const [isSavingText, setIsSavingText] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState<string[]>([]);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const resolvedLanguage = language === 'auto' ? detectLanguage(content) : language;
  const lineCount = content ? content.split('\n').length : 0;

  function handleError(err: unknown) {
    if (err instanceof Error && err.name === 'UnauthorizedError') {
      onUnauthorized();
      return;
    }
    setError(err instanceof Error ? err.message : 'Something went wrong.');
  }

  async function handleSaveText(e?: React.FormEvent) {
    e?.preventDefault();
    if (!content.trim() || isSavingText) return;

    setIsSavingText(true);
    setError(null);
    try {
      const item = await saveTextItem(token, {
        title: title.trim(),
        language: resolvedLanguage,
        content,
        ttlMinutes,
      });
      onItemAdded(item);
      setContent('');
      setTitle('');
      requestAnimationFrame(() => textareaRef.current?.focus());
    } catch (err) {
      handleError(err);
    } finally {
      setIsSavingText(false);
    }
  }

  async function handleFilesUpload(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setError(null);
    for (const file of files) {
      if (file.size > 52_428_800) {
        setError(`"${file.name}" exceeds the 50 MB file limit.`);
        continue;
      }

      setUploadingFiles((prev) => [...prev, file.name]);
      try {
        const item = await uploadFileItem(token, file, ttlMinutes);
        onItemAdded(item);
      } catch (err) {
        handleError(err);
      } finally {
        setUploadingFiles((prev) => prev.filter((name) => name !== file.name));
      }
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
      setError('Clipboard read blocked by browser — paste directly with Ctrl/Cmd+V.');
      textareaRef.current?.focus();
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSaveText();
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

  return (
    <section
      className={`card editor-card ${isDraggingOver ? 'is-card-dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDraggingOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files?.length) {
          void handleFilesUpload(e.dataTransfer.files);
        }
      }}
    >
      <form onSubmit={handleSaveText}>
        <div className="editor-toolbar">
          <input
            type="text"
            className="title-input"
            placeholder="Optional label (e.g. auth-fix.ts, .env snippet)"
            maxLength={160}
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

        <div className="textarea-wrap">
          <textarea
            ref={textareaRef}
            className="code-textarea compact-textarea"
            placeholder="Paste code or text here (Ctrl/Cmd + Enter to save) — or drag & drop any files anywhere on this card..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={200000}
            spellCheck={false}
          />
          {isDraggingOver && (
            <div className="drop-overlay">
              <Upload size={28} />
              <span>Drop file(s) to upload to your ClipDrop Vault</span>
            </div>
          )}
        </div>

        <div className="dropzone-bar">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleFilesUpload(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            className="dropzone-trigger"
            onClick={() => fileInputRef.current?.click()}
          >
            <FileUp size={16} />
            <span>
              Drag &amp; drop any files here (PDF, images, ZIP, code — up to 50 MB) or{' '}
              <strong>browse files</strong>
            </span>
          </button>

          {uploadingFiles.length > 0 && (
            <div className="upload-status">
              <Loader2 size={15} className="spin-icon" />
              <span>Uploading {uploadingFiles.join(', ')}...</span>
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

            <div className="submit-inline">
              <span className="stats-text">
                {lineCount} {lineCount === 1 ? 'line' : 'lines'} · {content.length.toLocaleString()} chars
              </span>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!content.trim() || isSavingText}
              >
                <Send size={16} />
                {isSavingText ? 'Saving...' : 'Save Clip'}
              </button>
            </div>
          </div>
        </div>
      </form>

      {error && <p className="error-banner m-error">{error}</p>}
    </section>
  );
}
