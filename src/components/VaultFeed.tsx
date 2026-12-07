import { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  FileImage,
  FileText,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { formatBytes, formatRelativeTime, formatTimeRemaining } from '../lib/format';
import { getFileExtension, getLanguageLabel, highlightCode } from '../lib/languages';
import {
  VaultItem,
  clearAllVaultItems,
  deleteVaultItem,
  getDownloadUrl,
} from '../lib/supabase';

interface VaultFeedProps {
  token: string;
  items: VaultItem[];
  loading: boolean;
  onRefresh: () => void;
  onItemDeleted: (id: string) => void;
  onCleared: () => void;
  onUnauthorized: () => void;
}

export function VaultFeed({
  token,
  items,
  loading,
  onRefresh,
  onItemDeleted,
  onCleared,
  onUnauthorized,
}: VaultFeedProps) {
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rawIds, setRawIds] = useState<Record<string, boolean>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.file_name ?? '').toLowerCase().includes(q) ||
        item.language.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q)
    );
  }, [items, query]);

  function handleErr(err: unknown) {
    if (err instanceof Error && err.name === 'UnauthorizedError') {
      onUnauthorized();
      return;
    }
    setError(err instanceof Error ? err.message : 'Action failed.');
  }

  async function handleCopyText(item: VaultItem) {
    try {
      await navigator.clipboard.writeText(item.content);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 2000);
    } catch {
      setError('Clipboard copy blocked — switch to Raw view and copy manually.');
    }
  }

  function handleDownloadText(item: VaultItem) {
    const ext = getFileExtension(item.language);
    const base = (item.title || `snippet-${item.id.slice(0, 6)}`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/\.+$/, '');
    const filename = base.includes('.') ? base : `${base}.${ext}`;
    const blob = new Blob([item.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleDownloadFile(item: VaultItem) {
    setBusyId(item.id);
    setError(null);
    try {
      const { url } = await getDownloadUrl(token, item.id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      handleErr(err);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: VaultItem) {
    setBusyId(item.id);
    setError(null);
    try {
      await deleteVaultItem(token, item.id);
      onItemDeleted(item.id);
    } catch (err) {
      handleErr(err);
    } finally {
      setBusyId(null);
    }
  }

  async function handleClearAll() {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 4000);
      return;
    }

    setClearing(true);
    setError(null);
    try {
      await clearAllVaultItems(token);
      onCleared();
      setConfirmClear(false);
    } catch (err) {
      handleErr(err);
    } finally {
      setClearing(false);
    }
  }

  return (
    <section className="feed-section">
      <div className="feed-toolbar">
        <div className="feed-heading">
          <h2>Shared Clipboard &amp; Files</h2>
          <span className="count-badge">{items.length}</span>
        </div>

        <div className="feed-controls">
          <div className="feed-search">
            <Search size={14} className="quick-icon" />
            <input
              type="text"
              placeholder="Filter clips or files..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onRefresh}
            disabled={loading}
            title="Sync latest items from Supabase"
          >
            <RefreshCw size={14} className={loading ? 'spin-icon' : ''} />
            Sync
          </button>

          {items.length > 0 && (
            <button
              type="button"
              className="btn btn-danger-ghost btn-sm"
              onClick={handleClearAll}
              disabled={clearing}
            >
              <Trash2 size={14} />
              {clearing ? 'Clearing...' : confirmClear ? 'Confirm Clear All' : 'Clear All'}
            </button>
          )}
        </div>
      </div>

      {error && <p className="error-banner">{error}</p>}

      {loading && items.length === 0 ? (
        <div className="card loading-card">
          <div className="spinner" aria-hidden="true" />
          <span>Loading your vault...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card empty-card">
          <p>
            {items.length === 0
              ? 'Your vault is empty. Paste code or drop files above — they will appear here and on your other laptop.'
              : `No items match "${query}".`}
          </p>
        </div>
      ) : (
        <div className="feed-list">
          {filtered.map((item) => {
            if (item.kind === 'file') {
              return (
                <article key={item.id} className="card item-card file-item-card">
                  <div className="item-header">
                    <div className="item-title-block">
                      <span className="file-icon-box">{pickFileIcon(item.mime_type)}</span>
                      <div>
                        <strong className="item-title">
                          {item.file_name || item.title || 'Uploaded file'}
                        </strong>
                        <div className="meta-pills">
                          <span className="pill">{formatBytes(item.file_size)}</span>
                          <span className="pill">{item.mime_type || 'application/octet-stream'}</span>
                          <span className="pill">{formatRelativeTime(item.created_at)}</span>
                          <span className="pill">
                            <Clock size={12} />
                            {formatTimeRemaining(item.expires_at)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="item-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleDownloadFile(item)}
                        disabled={busyId === item.id}
                      >
                        <Download size={15} />
                        Download
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-sm"
                        onClick={() => handleDelete(item)}
                        disabled={busyId === item.id}
                        aria-label={`Delete ${item.file_name || 'file'}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {item.preview_url && (
                    <div className="image-preview-wrap">
                      <img
                        src={item.preview_url}
                        alt={item.file_name || 'Uploaded image preview'}
                        loading="lazy"
                      />
                    </div>
                  )}
                </article>
              );
            }

            const lines = item.content.split('\n');
            const isLong = lines.length > 14;
            const isExpanded = Boolean(expandedIds[item.id]);
            const isRaw = Boolean(rawIds[item.id]);
            const shownLines = isLong && !isExpanded ? lines.slice(0, 14) : lines;
            const shownContent = shownLines.join('\n');

            return (
              <article key={item.id} className="card item-card">
                <div className="item-header">
                  <div className="item-title-block">
                    <div>
                      <strong className="item-title">
                        {item.title || `${getLanguageLabel(item.language)} snippet`}
                      </strong>
                      <div className="meta-pills">
                        <span className="pill">{getLanguageLabel(item.language)}</span>
                        <span className="pill">{lines.length} lines</span>
                        <span className="pill">{formatRelativeTime(item.created_at)}</span>
                        <span className="pill">
                          <Clock size={12} />
                          {formatTimeRemaining(item.expires_at)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="item-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setRawIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                      }
                    >
                      {isRaw ? <Code2 size={14} /> : <FileText size={14} />}
                      {isRaw ? 'Highlighted' : 'Raw'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleDownloadText(item)}
                      title="Download snippet as file"
                    >
                      <Download size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleCopyText(item)}
                    >
                      {copiedId === item.id ? <Check size={14} /> : <Copy size={14} />}
                      {copiedId === item.id ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-sm"
                      onClick={() => handleDelete(item)}
                      disabled={busyId === item.id}
                      aria-label={`Delete ${item.title || 'snippet'}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {isRaw ? (
                  <textarea
                    className="raw-viewer compact-raw"
                    readOnly
                    value={item.content}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                ) : (
                  <div className="code-viewer-wrap compact-code-wrap">
                    <div className="line-numbers" aria-hidden="true">
                      {shownLines.map((_, idx) => (
                        <span key={idx}>{idx + 1}</span>
                      ))}
                    </div>
                    <pre className="hljs-pre">
                      <code
                        className="hljs"
                        dangerouslySetInnerHTML={{
                          __html: highlightCode(shownContent, item.language),
                        }}
                      />
                    </pre>
                  </div>
                )}

                {isLong && (
                  <button
                    type="button"
                    className="expand-bar"
                    onClick={() =>
                      setExpandedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                    }
                  >
                    {isExpanded
                      ? 'Collapse snippet'
                      : `Show all ${lines.length} lines (${lines.length - 14} more)`}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function pickFileIcon(mimeType: string | null) {
  if (!mimeType) return <FileText size={20} />;
  if (mimeType.startsWith('image/')) return <FileImage size={20} />;
  if (mimeType.includes('zip') || mimeType.includes('tar') || mimeType.includes('gzip')) {
    return <FileArchive size={20} />;
  }
  if (
    mimeType.startsWith('text/') ||
    mimeType.includes('json') ||
    mimeType.includes('javascript') ||
    mimeType.includes('xml')
  ) {
    return <FileCode2 size={20} />;
  }
  return <FileText size={20} />;
}
