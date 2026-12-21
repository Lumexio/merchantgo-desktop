import { useState } from 'react';
import { shownName } from '../names.js';
import { useI18n } from '../i18n.jsx';
import { Button, Dialog } from './ui/index.jsx';

// ds-allow-hardcode:start -- same inline field values as the setup wizard; the desktop app has no spacing tokens.

/** A manager discount on an open cloud order: an amount or a percent, with a required reason. The server checks the role. */
export default function DiscountDialog({ order, onApply, onClose }) {
  const { t } = useI18n();
  const [type, setType] = useState(order.discount?.type || 'PERCENT');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true); setError('');
    try {
      await onApply({ type, value: Number(value), reason: reason.trim() });
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Dialog as="form" onClose={onClose} aria-labelledby="discount-title" onSubmit={submit} className="glass-box" style={{ maxWidth: '420px', width: '100%', padding: '32px', display: 'grid', gap: '16px' }}>
        <h2 id="discount-title" style={{ margin: 0 }}>{t.discount.title} {shownName(order.table, t)}</h2>
        <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'flex', gap: '20px' }}>
          <legend style={{ marginBottom: '8px', color: 'var(--text-muted)' }}>{t.discount.type}</legend>
          {[['PERCENT', t.discount.percent], ['AMOUNT', t.discount.amount]].map(([key, label]) => (
            <label key={key} style={{ display: 'flex', gap: '8px', alignItems: 'center', minHeight: '48px' }}>
              <input type="radio" name="discount_type" value={key} checked={type === key} onChange={() => setType(key)} />{label}
            </label>
          ))}
        </fieldset>
        <label style={{ display: 'grid', gap: '6px' }}>{t.discount.value}{type === 'PERCENT' ? ' (%)' : ''}
          <input type="number" required min="0.01" max={type === 'PERCENT' ? 100 : undefined} step="any" value={value} onChange={e => setValue(e.target.value)} className="ui-input" />
        </label>
        <label style={{ display: 'grid', gap: '6px' }}>{t.discount.reason}
          <input required maxLength={200} value={reason} onChange={e => setReason(e.target.value)} className="ui-input" />
        </label>
        {error && <p role="alert" style={{ margin: 0, color: 'var(--accent-error)' }}>{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
          <Button variant="secondary" onClick={onClose}>{t.discount.cancel}</Button>
          <Button type="submit" disabled={saving || !reason.trim()}>{t.discount.apply}</Button>
        </div>
    </Dialog>
  );
}
// ds-allow-hardcode:end
