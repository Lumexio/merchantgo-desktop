import { useState } from 'react';
import { money } from '../money.js';
import { useI18n } from '../i18n.jsx';

// ds-allow-hardcode:start -- same inline field values as the other desktop dialogs; the desktop app has no spacing tokens.
const field = { padding: '10px', minHeight: '44px', minWidth: 0, borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)' };
const hidden = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' };
const cents = value => Math.round((Number(value) || 0) * 100);

/** Pays one cloud order in parts, cash and card mixed. The parts must add up to the total; the server checks it again. */
export default function SplitPaymentDialog({ title, total, onPay, onClose }) {
  const { t } = useI18n();
  const [parts, setParts] = useState([{ method: 'CASH', amount: '', tip: '' }, { method: 'CARD', amount: '', tip: '' }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const left = (cents(total) - parts.reduce((sum, part) => sum + cents(part.amount), 0)) / 100;
  const ready = left === 0 && parts.every(part => cents(part.amount) > 0);

  const setPart = (index, key, value) => setParts(current => current.map((part, i) => (i === index ? { ...part, [key]: value } : part)));
  const splitEvenly = () => {
    const share = Math.floor(cents(total) / parts.length);
    // The last part takes the leftover cents so the parts add up exactly.
    setParts(current => current.map((part, i) => ({ ...part, amount: ((i === current.length - 1 ? cents(total) - share * (current.length - 1) : share) / 100).toFixed(2) })));
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true); setError('');
    try {
      await onPay(parts.map(part => ({ method: part.method, amount: cents(part.amount) / 100, ...(cents(part.tip) > 0 ? { tip: cents(part.tip) / 100 } : {}) })));
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 9999, overflowY: 'auto' }}>
      <form role="dialog" aria-modal="true" aria-labelledby="split-title" onSubmit={submit} className="glass-box" style={{ maxWidth: '560px', width: '100%', padding: '32px', display: 'grid', gap: '16px' }}>
        <h2 id="split-title" style={{ margin: 0 }}>{t.split.title} {title} · {money(total)}</h2>
        {parts.map((part, index) => (
          <fieldset key={index} style={{ border: 'none', padding: 0, margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr 1fr auto', gap: '8px', alignItems: 'center' }}>
            <legend style={hidden}>{t.split.part} {index + 1}</legend>
            <div role="radiogroup" aria-label={`${t.split.method} ${index + 1}`} style={{ display: 'flex', gap: '4px' }}>
              {[['CASH', t.split.cash], ['CARD', t.split.card]].map(([method, label]) => (
                <button key={method} type="button" role="radio" aria-checked={part.method === method} onClick={() => setPart(index, 'method', method)} className={part.method === method ? 'btn-pos' : 'btn-secondary'} style={{ padding: '10px 12px', minHeight: '44px' }}>{label}</button>
              ))}
            </div>
            <input aria-label={`${t.split.amount} ${index + 1}`} placeholder={t.split.amount} type="number" min="0" step="any" value={part.amount} onChange={e => setPart(index, 'amount', e.target.value)} style={field} />
            <input aria-label={`${t.split.tip} ${index + 1}`} placeholder={t.split.tip} type="number" min="0" step="any" value={part.tip} onChange={e => setPart(index, 'tip', e.target.value)} style={field} />
            <button type="button" aria-label={`${t.split.remove} ${index + 1}`} disabled={parts.length <= 2} onClick={() => setParts(current => current.filter((_, i) => i !== index))} className="btn-secondary" style={{ padding: '10px 14px', minHeight: '44px', opacity: parts.length <= 2 ? 0.4 : 1 }}>×</button>
          </fieldset>
        ))}
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary" disabled={parts.length >= 10} onClick={() => setParts(current => [...current, { method: 'CARD', amount: '', tip: '' }])} style={{ padding: '10px 14px', minHeight: '44px' }}>{t.split.addPart}</button>
          <button type="button" className="btn-secondary" onClick={splitEvenly} style={{ padding: '10px 14px', minHeight: '44px' }}>{t.split.evenly}</button>
        </div>
        <div aria-live="polite" style={{ fontWeight: 700, color: left === 0 ? 'var(--accent-success)' : 'var(--text-main)' }}>{t.split.left}: {money(left)}</div>
        {error && <p role="alert" style={{ margin: 0, color: 'var(--accent-error)' }}>{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
          <button type="button" className="btn-secondary" onClick={onClose} style={{ padding: '12px 18px', minHeight: '44px' }}>{t.split.cancel}</button>
          <button type="submit" className="btn-pos" disabled={!ready || saving} style={{ padding: '12px 18px', minHeight: '44px', opacity: ready ? 1 : 0.5 }}>{t.split.pay}</button>
        </div>
      </form>
    </div>
  );
}
// ds-allow-hardcode:end
