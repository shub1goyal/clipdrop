import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  Eye,
  FileText,
  Flame,
  Search,
} from 'lucide-react';
import { formatTimeRemaining } from '../lib/history';
import { getFileExtension, getLanguageLabel, highlightCode } from '../lib/languages';
import { RetrievedClip } from '../lib/supabase';

interface RetrieveClipPanelProps {
  clip: RetrievedClip | null;
  isLoading: boolean;
  error: string | null;
  activeCode: string;
  onRetrieve: (codeOrUrl: string) => void;
  onNewClip: () => void;
}

export function RetrieveClipPanel({
  clip,
  isLoading,
  error,
  activeCode,
  onRetrieve,
  onNewClip,
}: RetrieveClipPanelProps) {
  const [inputCode, setInputCode] = useState(activeCode);
  const [copied, setCopied] = useState(false);
  const [rawView, setRawView] = useState(false);

  const lines = useMemo(() => (clip ? clip.content.split('\n') : []), [clip]);
  const highlightedHtml = useMemo(
    () => (clip && !rawView ? highlightCode(clip.content, clip.language) : ''),
    [clip, rawView]
  );

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!inputCode.trim()) return;
    onRetrieve(inputCode);
  }

  async function handleCopy() {
    if (!clip) return;
    try {
      await navigator.clipboard.writeText(clip.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: ignore if browser blocks clipboard
    }
  }

  function handleDownload() {
    if (!clip) return;
    const ext = getFileExtension(clip.language);
    const safeBase = (clip.title || `clip-${clip.code}`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/\.+$/, '');
    const filename = safeBase.includes('.') ? safeBase : `${safeBase}.${ext}`;

    const blob = new Blob([clip.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="retrieve-stack">
      {!clip && (
        <form className="card lookup-card" onSubmit={handleSubmit}>
          <h2>Retrieve a Clip</h2>
          <p className="muted">
            Enter the 6-character code or paste the full share link from your other laptop.
          </p>
          <div className="lookup-row">
            <input
              type="text"
              className="lookup-input"
              placeholder="e.g. K7M2P9 or https://.../clipdrop/?c=K7M2P9"
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btn btn-primary" disabled={isLoading || !inputCode.trim()}>
              <Search size={16} />
              {isLoading ? 'Loading...' : 'Retrieve'}
            </button>
          </div>
          {error && <p className="error-banner">{error}</p>}
        </form>
      )}

      {isLoading && (
        <div className="card loading-card">
          <div className="spinner" aria-hidden="true" />
          <span>Fetching clip...</span>
        </div>
      )}

      {clip && !isLoading && (
        <div className="card viewer-card">
          {clip.burn_after_read && (
            <div className="burn-banner" role="status">
              <AlertTriangle size={18} />
              <div>
                <strong>Burned after reading:</strong> This snippet has now been permanently deleted
                from the server. Copy or download it before closing this tab.
              </div>
            </div>
          )}

          <div className="viewer-header">
            <div className="viewer-title-group">
              <button type="button" className="btn btn-ghost btn-sm" onClick={onNewClip}>
                <ArrowLeft size={15} />
                New Clip
              </button>
              <div className="viewer-meta">
                <div className="viewer-heading">
                  <span className="code-pill">{clip.code}</span>
                  {clip.title && <h2>{clip.title}</h2>}
                </div>
                <div className="meta-pills">
                  <span className="pill">{getLanguageLabel(clip.language)}</span>
                  <span className="pill">
                    <Eye size={13} />
                    {clip.views} {clip.views === 1 ? 'view' : 'views'}
                  </span>
                  {!clip.burn_after_read && (
                    <span className="pill">
                      <Clock size={13} />
                      {formatTimeRemaining(clip.expires_at)}
                    </span>
                  )}
                  {clip.burn_after_read && (
                    <span className="pill pill-warn">
                      <Flame size={13} />
                      One-time clip
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="viewer-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRawView((v) => !v)}
              >
                {rawView ? <Code2 size={15} /> : <FileText size={15} />}
                {rawView ? 'Highlighted' : 'Raw'}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownload}>
                <Download size={15} />
                Download
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleCopy}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Copied!' : 'Copy Code'}
              </button>
            </div>
          </div>

          {rawView ? (
            <textarea
              className="raw-viewer"
              readOnly
              value={clip.content}
              aria-label="Raw clip content"
              onFocus={(e) => e.currentTarget.select()}
            />
          ) : (
            <div className="code-viewer-wrap">
              <div className="line-numbers" aria-hidden="true">
                {lines.map((_, idx) => (
                  <span key={idx}>{idx + 1}</span>
                ))}
              </div>
              <pre className="hljs-pre">
                <code
                  className="hljs"
                  dangerouslySetInnerHTML={{ __html: highlightedHtml }}
                />
              </pre>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
