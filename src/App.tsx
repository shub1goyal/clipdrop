import { useCallback, useEffect, useState } from 'react';
import { Clipboard, KeyRound, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { ChangePinModal } from './components/ChangePinModal';
import { ComposerCard } from './components/ComposerCard';
import { LockScreen } from './components/LockScreen';
import { VaultFeed } from './components/VaultFeed';
import {
  VaultItem,
  clearSavedToken,
  getSavedToken,
  listVaultItems,
} from './lib/supabase';

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('clipdrop.theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [token, setToken] = useState<string | null>(() => getSavedToken());
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  const [items, setItems] = useState<VaultItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [showChangePin, setShowChangePin] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('clipdrop.theme', theme);
  }, [theme]);

  const handleUnauthorized = useCallback((message?: string) => {
    clearSavedToken();
    setToken(null);
    setItems([]);
    setShowChangePin(false);
    setLockMessage(message ?? 'Session expired or PIN changed. Please unlock again.');
  }, []);

  const fetchItems = useCallback(
    async (activeToken: string) => {
      setLoadingItems(true);
      try {
        const list = await listVaultItems(activeToken);
        setItems(list);
      } catch (err) {
        if (err instanceof Error && err.name === 'UnauthorizedError') {
          handleUnauthorized(err.message);
        }
      } finally {
        setLoadingItems(false);
      }
    },
    [handleUnauthorized]
  );

  useEffect(() => {
    if (token) {
      void fetchItems(token);
    }
  }, [token, fetchItems]);

  function handleLock() {
    clearSavedToken();
    setToken(null);
    setItems([]);
    setLockMessage(null);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-icon">
              <Clipboard size={18} />
            </span>
            <span className="brand-text">
              <strong>ClipDrop</strong>
              <small>Single-PIN Clipboard &amp; File Vault</small>
            </span>
          </div>

          <div className="header-actions">
            {token && (
              <>
                <span className="pill pill-unlocked">
                  <ShieldCheck size={14} />
                  <span className="hide-mobile">Unlocked</span>
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowChangePin(true)}
                >
                  <KeyRound size={15} />
                  <span className="hide-mobile">Change PIN</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleLock}
                >
                  <Lock size={15} />
                  Lock
                </button>
              </>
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
        {!token ? (
          <LockScreen
            initialMessage={lockMessage}
            onUnlocked={(newToken) => {
              setLockMessage(null);
              setToken(newToken);
            }}
          />
        ) : (
          <>
            <ComposerCard
              token={token}
              onItemAdded={(item) => setItems((prev) => [item, ...prev])}
              onUnauthorized={() => handleUnauthorized()}
            />

            <VaultFeed
              token={token}
              items={items}
              loading={loadingItems}
              onRefresh={() => void fetchItems(token)}
              onItemDeleted={(id) =>
                setItems((prev) => prev.filter((item) => item.id !== id))
              }
              onCleared={() => setItems([])}
              onUnauthorized={() => handleUnauthorized()}
            />
          </>
        )}
      </main>

      {showChangePin && token && (
        <ChangePinModal
          token={token}
          onClose={() => setShowChangePin(false)}
          onPinChanged={(newToken) => setToken(newToken)}
          onUnauthorized={() => handleUnauthorized()}
        />
      )}

      <footer className="footer">
        <span>
          One personal PIN across all your devices · Paste code or drag &amp; drop any file up to 50
          MB.
        </span>
      </footer>
    </div>
  );
}

export default App;
