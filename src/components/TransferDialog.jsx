import { useState } from 'react';
import { useI18n } from '../i18n.jsx';

// ds-allow-hardcode:start -- same inline values as the other desktop dialogs; the desktop app has no spacing tokens.
/** Moves an open order to a staff member the cashier picks; the server checks the name belongs to the team. */
export default function TransferDialog({ order, names, onPick, onClose }) {
  const { t } = useI18n();
  const choices = (names || []).filter(name => name !== order.server);
  const [picked, setPicked] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true); setError('');
    try {
      await onPick(picked);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 9999 }}>
      <form role="dialog" aria-modal="true" aria-labelledby="transfer-title" onSubmit={submit} className="glass-box" style={{ maxWidth: '420px', width: '100%', padding: '32px', display: 'grid', gap: '16px' }}>
        <h2 id="transfer-title" style={{ margin: 0 }}>{t.transfer.title} {order.table}</h2>
        {names === null && <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t.transfer.loading}</p>}
        {names !== null && choices.length === 0 && <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t.transfer.nobody}</p>}
        <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'grid', gap: '4px' }}>
          <legend style={{ marginBottom: '8px', color: 'var(--text-muted)' }}>{t.transfer.to}</legend>
          {choices.map(name => (
            <label key={name} style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '44px', cursor: 'pointer' }}>
              <input type="radio" name="transfer_to" value={name} checked={picked === name} onChange={() => setPicked(name)} />{name}
            </label>
          ))}
        </fieldset>
        {error && <p role="alert" style={{ margin: 0, color: 'var(--accent-error)' }}>{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
          <button type="button" className="btn-secondary" onClick={onClose} style={{ padding: '12px 18px', minHeight: '44px' }}>{t.transfer.cancel}</button>
          <button type="submit" className="btn-pos" disabled={!picked || saving} style={{ padding: '12px 18px', minHeight: '44px', opacity: picked ? 1 : 0.5 }}>{t.transfer.confirm}</button>
        </div>
      </form>
    </div>
  );
}
// ds-allow-hardcode:end
