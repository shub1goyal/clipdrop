import React, { useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { changeVaultPin, isRememberedDevice, saveToken } from '../lib/supabase';

interface ChangePinModalProps {
  token: string;
  onClose: () => void;
  onPinChanged: (newToken: string) => void;
  onUnauthorized: () => void;
}

export function ChangePinModal({
  token,
  onClose,
  onPinChanged,
  onUnauthorized,
}: ChangePinModalProps) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedNew = newPin.trim();
    if (trimmedNew.length < 4) {
      setError('New PIN must be at least 4 characters.');
      return;
    }
    if (trimmedNew !== confirmPin.trim()) {
      setError('New PINs do not match.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await changeVaultPin(token, currentPin.trim(), trimmedNew);
      saveToken(res.token, isRememberedDevice());
      onPinChanged(res.token);
      onClose();
    } catch (err) {
      if (err instanceof Error && err.name === 'UnauthorizedError') {
        onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not update PIN.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="change-pin-title">
      <form className="card modal-card" onSubmit={handleSubmit}>
        <div className="modal-header">
          <div className="modal-title-row">
            <KeyRound size={18} />
            <h2 id="change-pin-title">Change Vault PIN</h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <p className="muted">
          Updating your PIN signs out any other browsers until you enter the new PIN there.
        </p>

        <div className="pin-field-group">
          <label className="field-label" htmlFor="cur-pin">
            Current PIN
          </label>
          <input
            id="cur-pin"
            type="password"
            className="modal-input"
            value={currentPin}
            onChange={(e) => setCurrentPin(e.target.value)}
            autoFocus
            required
          />
        </div>

        <div className="pin-field-group">
          <label className="field-label" htmlFor="new-pin">
            New PIN (4–64 characters)
          </label>
          <input
            id="new-pin"
            type="password"
            className="modal-input"
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            minLength={4}
            maxLength={64}
            required
          />
        </div>

        <div className="pin-field-group">
          <label className="field-label" htmlFor="conf-pin">
            Confirm New PIN
          </label>
          <input
            id="conf-pin"
            type="password"
            className="modal-input"
            value={confirmPin}
            onChange={(e) => setConfirmPin(e.target.value)}
            minLength={4}
            maxLength={64}
            required
          />
        </div>

        {error && <p className="error-banner">{error}</p>}

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Updating...' : 'Update PIN'}
          </button>
        </div>
      </form>
    </div>
  );
}
