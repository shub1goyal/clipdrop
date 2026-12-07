import React, { useCallback, useEffect, useState } from 'react';
import {
  Clipboard,
  Clock,
  Flame,
  History,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
} from 'lucide-react';
import { CreateClipPanel } from './components/CreateClipPanel';
import { RetrieveClipPanel } from './components/RetrieveClipPanel';
import {
  LocalClipEntry,
  formatTimeRemaining,
  loadRecentClips,
  removeRecentClip,
  saveRecentClip,
} from './lib/history';
import {
  CreatedClip,
  RetrievedClip,
  deleteClip,
  getClip,
  parseClipCode,
} from './lib/supabase';

type TabMode = 'create' | 'retrieve';

function readInitialCodeFromLocation(): string {
  const params = new URLSearchParams(window.location.search);
  const queryCode = params.get('c') || params.get('code');
  if (queryCode) return parseClipCode(queryCode);
  if (window.location.hash) return parseClipCode(window.location.hash);
  return '';
}

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('clipdrop.theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [mode, setMode] = useState<TabMode>(() =>
    readInitialCodeFromLocation() ? 'retrieve' : 'create'
  );
  const [quickCode, setQuickCode] = useState('');
  const [activeCode, setActiveCode] = useState(() => readInitialCodeFromLocation());
  const [retrievedClip, setRetrievedClip] = useState<RetrievedClip | null>(null);
  const [isLoadingClip, setIsLoadingClip] = useState(false);
  const [retrieveError, setRetrieveError] = useState<string | null>(null);
  const [recentClips, setRecentClips] = useState<LocalClipEntry[]>(() => loadRecentClips());
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('clipdrop.theme', theme);
  }, [theme]);

  const handleRetrieve = useCallback(async (rawInput: string, updateUrl = true) => {
    const code = parseClipCode(rawInput);
    if (code.length < 4) {
      setMode('retrieve');
      setRetrievedClip(null);
      setRetrieveError('Please enter a valid 6-character clip code.');
      return;
    }

    setMode('retrieve');
    setActiveCode(code);
    setQuickCode(code);
    setIsLoadingClip(true);
    setRetrieveError(null);
    setRetrievedClip(null);

    if (updateUrl) {
      const nextUrl = new URL(window.location.href);
      nextUrl.search = `?c=${encodeURIComponent(code)}`;
      nextUrl.hash = '';
      window.history.pushState({ code }, '', nextUrl.toString());
    }

    try {
      const data = await getClip(code);
      if (!data) {
        setRetrieveError(
          `No active clip found for code "${code}". It may have expired, been deleted, or already burned.`
        );
      } else {
        setRetrievedClip(data);
        if (data.burn_after_read) {
          setRecentClips(removeRecentClip(code));
        }
      }
    } catch (err) {
      setRetrieveError(err instanceof Error ? err.message : 'Failed to load clip.');
    } finally {
      setIsLoadingClip(false);
    }
  }, []);

  useEffect(() => {
    const initial = readInitialCodeFromLocation();
    if (initial) {
      void handleRetrieve(initial, false);
    }

    function onPopState() {
      const nextCode = readInitialCodeFromLocation();
      if (nextCode) {
        void handleRetrieve(nextCode, false);
      } else {
        setMode('create');
        setRetrievedClip(null);
        setRetrieveError(null);
        setActiveCode('');
        setQuickCode('');
      }
    }

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [handleRetrieve]);

  function switchToCreate() {
    setMode('create');
    setRetrievedClip(null);
    setRetrieveError(null);
    setActiveCode('');
    setQuickCode('');
    const cleanUrl = new URL(window.location.href);
    cleanUrl.search = '';
    cleanUrl.hash = '';
    window.history.pushState({}, '', cleanUrl.toString());
  }

  function handleClipCreated(created: CreatedClip) {
    const updated = saveRecentClip({
      code: created.code,
      title: created.title,
      language: created.language,
      burnAfterRead: created.burn_after_read,
      expiresAt: created.expires_at,
      createdAt: created.created_at,
      deleteToken: created.delete_token,
    });
    setRecentClips(updated);
  }

  function handleClipDeleted(code: string) {
    setRecentClips(removeRecentClip(code));
  }

  async function handleDeleteHistoryItem(entry: LocalClipEntry) {
    try {
      await deleteClip(entry.code, entry.deleteToken);
    } catch {
      // Even if already expired/burned, remove from local history
    }
    setRecentClips(removeRecentClip(entry.code));
  }

  function handleQuickSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!quickCode.trim()) return;
    void handleRetrieve(quickCode);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="brand" onClick={switchToCreate}>
            <span className="brand-icon">
              <Clipboard size={18} />
            </span>
            <span className="brand-text">
              <strong>ClipDrop</strong>
              <small>Temp Code & Text Clipboard</small>
            </span>
          </button>

          <form className="quick-lookup" onSubmit={handleQuickSearch}>
            <Search size={15} className="quick-icon" />
            <input
              type="text"
              placeholder="Enter code or paste link..."
              aria-label="Retrieve clip by code"
              value={quickCode}
              onChange={(e) => setQuickCode(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-xs">
              Open
            </button>
          </form>

          <div className="header-actions">
            <div className="mode-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'create'}
                className={`tab-btn ${mode === 'create' ? 'is-active' : ''}`}
                onClick={switchToCreate}
              >
                <Plus size={15} />
                New
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'retrieve'}
                className={`tab-btn ${mode === 'retrieve' ? 'is-active' : ''}`}
                onClick={() => setMode('retrieve')}
              >
                <Search size={15} />
                Retrieve
              </button>
            </div>

            {recentClips.length > 0 && (
              <button
                type="button"
                className={`btn btn-ghost btn-sm ${showHistory ? 'is-active-ghost' : ''}`}
                onClick={() => setShowHistory((v) => !v)}
                title="Clips created from this browser"
              >
                <History size={16} />
                <span className="hide-mobile">Recent ({recentClips.length})</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {showHistory && recentClips.length > 0 && (
          <aside className="card history-drawer">
            <div className="history-header">
              <h3>Recent clips created on this device</h3>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setShowHistory(false)}
              >
                Close
              </button>
            </div>
            <div className="history-list">
              {recentClips.map((item) => (
                <div key={item.code} className="history-item">
                  <button
                    type="button"
                    className="history-open"
                    onClick={() => {
                      setShowHistory(false);
                      void handleRetrieve(item.code);
                    }}
                  >
                    <span className="code-pill">{item.code}</span>
                    <span className="history-title">
                      {item.title || 'Untitled snippet'}
                    </span>
                    <span className="history-meta">
                      <Clock size={12} />
                      {formatTimeRemaining(item.expiresAt)}
                      {item.burnAfterRead && <Flame size={12} className="warn-icon" />}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-xs"
                    onClick={() => handleDeleteHistoryItem(item)}
                    title="Delete clip from server"
                    aria-label={`Delete clip ${item.code}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </aside>
        )}

        {mode === 'create' ? (
          <CreateClipPanel
            onClipCreated={handleClipCreated}
            onClipDeleted={handleClipDeleted}
            onOpenClip={(code) => void handleRetrieve(code)}
          />
        ) : (
          <RetrieveClipPanel
            clip={retrievedClip}
            isLoading={isLoadingClip}
            error={retrieveError}
            activeCode={activeCode}
            onRetrieve={(code) => void handleRetrieve(code)}
            onNewClip={switchToCreate}
          />
        )}
      </main>

      <footer className="footer">
        <span>
          Paste on one laptop → share 6-character code or link → copy on another. Auto-expires
          automatically.
        </span>
      </footer>
    </div>
  );
}
export default App;
