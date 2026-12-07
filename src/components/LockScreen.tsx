import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import {
  VaultStatus,
  getVaultStatus,
  saveToken,
  setupVaultPin,
  unlockVault,
} from '../lib/supabase';

interface LockScreenProps {
  onUnlocked: (token: string, remember: boolean) => void;
  initialMessage?: string | null;
}

export function LockScreen({ onUnlocked, initialMessage }: LockScreenProps) {
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [remember, setRemember] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialMessage ?? null);

  useEffect(() => {
    let active = true;
    getVaultStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to reach ClipDrop backend.');
        }
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!status || submitting) return;

    const trimmed = pin.trim();
    if (trimmed.length < 4) {
      setError('PIN must be at least 4 characters.');
      return;
    }

    if (!status.initialized && trimmed !== confirmPin.trim()) {
      setError('PINs do not match.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = status.initialized
        ? await unlockVault(trimmed)
        : await setupVaultPin(trimmed);

      saveToken(res.token, remember);
      onUnlocked(res.token, remember);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
      getVaultStatus().then(setStatus).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingStatus) {
    return (
      <section className="lock-wrap">
        <div className="card lock-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <span>Checking vault status...</span>
        </div>
      </section>
    );
  }

  const isSetup = status && !status.initialized;
  const lockedUntil = status?.locked_until ? new Date(status.locked_until) : null;
  const isLockedOut = lockedUntil !== null && lockedUntil.getTime() > Date.now();

  return (
    <section className="lock-wrap">
      <form className="card lock-card" onSubmit={handleSubmit}>
        <div className="lock-icon-badge">
          {isSetup ? <ShieldCheck size={24} /> : <Lock size={24} />}
        </div>

        <div className="lock-copy">
          <h1>{isSetup ? 'Set Your Single Vault PIN' : 'Unlock Your ClipDrop Vault'}</h1>
          <p className="muted">
            {isSetup
              ? 'Choose one personal PIN to sync code snippets and dropped files between all your laptops.'
              : 'Enter your personal PIN to view, copy, paste, and drop files across your devices.'}
          </p>
        </div>

        <div className="pin-field-group">
          <label className="field-label" htmlFor="vault-pin-input">
            {isSetup ? 'Create PIN (4–64 characters)' : 'Personal PIN'}
          </label>
          <div className="pin-input-wrap">
            <KeyRound size={16} className="pin-prefix-icon" />
            <input
              id="vault-pin-input"
              type={showPin ? 'text' : 'password'}
              className="pin-input"
              placeholder={isSetup ? 'e.g. 482910 or your secret passphrase' : 'Enter your PIN...'}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              maxLength={64}
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              autoFocus
              disabled={isLockedOut}
            />
            <button
              type="button"
              className="pin-eye-btn"
              onClick={() => setShowPin((v) => !v)}
              aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
            >
              {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        {isSetup && (
          <div className="pin-field-group">
            <label className="field-label" htmlFor="vault-pin-confirm">
              Confirm PIN
            </label>
            <div className="pin-input-wrap">
              <KeyRound size={16} className="pin-prefix-icon" />
              <input
                id="vault-pin-confirm"
                type={showPin ? 'text' : 'password'}
                className="pin-input"
                placeholder="Re-enter your PIN..."
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                maxLength={64}
                autoComplete="new-password"
              />
            </div>
          </div>
        )}

        <label className="remember-row">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          <span>Keep unlocked on this browser</span>
        </label>

        {isLockedOut && lockedUntil && (
          <p className="error-banner">
            Too many failed attempts. Try again after {lockedUntil.toLocaleTimeString()}.
          </p>
        )}

        {error && !isLockedOut && <p className="error-banner">{error}</p>}

        <button
          type="submit"
          className="btn btn-primary btn-block"
          disabled={submitting || isLockedOut || !pin.trim()}
        >
          {submitting
            ? isSetup
              ? 'Creating PIN...'
              : 'Unlocking...'
            : isSetup
              ? 'Set PIN & Open Vault'
              : 'Unlock Vault'}
        </button>
      </form>
    </section>
  );
}
