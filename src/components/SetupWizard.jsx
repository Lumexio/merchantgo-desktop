import { useState } from 'react';
import { useI18n } from '../i18n.jsx';
import { COMMON_CURRENCIES, setCurrency } from '../money.js';
import { addLocalMenuItem, getLocalCatalog, setLocalBusinessName } from '../localPos.js';
import { Button, Dialog } from './ui/index.jsx';

const DONE_KEY = 'merchantgo.setup_done';
const EMPTY_ITEMS = [{ name: '', price: '' }, { name: '', price: '' }, { name: '', price: '' }];

// ds-allow-hardcode:start -- same inline values as the start screen fields; the desktop app has no spacing tokens.

/** First run of an offline register: its currency and first menu items. Cloud restaurants set up in the web app. */
export default function SetupWizard({ session, onCatalogChange }) {
  const { t, lang } = useI18n();
  const [visible, setVisible] = useState(() => !localStorage.getItem(DONE_KEY));
  const [currency, setCode] = useState(() => localStorage.getItem('merchantgo.currency') || 'USD');
  const [business, setBusiness] = useState('');
  const [items, setItems] = useState(EMPTY_ITEMS);
  const [error, setError] = useState('');
  if (!visible || !session?.offline || !['OWNER', 'ADMIN'].includes(session.role)) return null;

  const names = new Intl.DisplayNames([lang], { type: 'currency' });
  const setItem = (index, key, value) => setItems(current => current.map((item, i) => (i === index ? { ...item, [key]: value } : item)));
  const close = () => {
    localStorage.setItem(DONE_KEY, '1');
    setVisible(false);
    onCatalogChange(getLocalCatalog()); // re-renders the register in the new currency
  };

  const finish = (event) => {
    event.preventDefault();
    setError('');
    let pending = items.filter(item => item.name.trim() && item.price !== '');
    try {
      while (pending.length) {
        addLocalMenuItem(pending[0].name, t.setup.category, Number(pending[0].price));
        pending = pending.slice(1);
      }
    } catch (err) {
      // Keep only the items not saved yet, so a retry does not add any twice.
      setItems([...pending, ...EMPTY_ITEMS].slice(0, 3));
      setError(err.message);
      return;
    }
    if (business.trim()) setLocalBusinessName(business);
    localStorage.setItem('merchantgo.currency', currency);
    setCurrency(currency);
    close();
  };

  return (
    <Dialog as="form" onClose={close} aria-labelledby="setup-title" onSubmit={finish} className="glass-box" style={{ maxWidth: '480px', width: '100%', padding: '32px', display: 'grid', gap: '16px' }}>
        <div>
          <h2 id="setup-title" style={{ margin: '0 0 6px' }}>{t.setup.title}</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t.setup.intro}</p>
        </div>
        <label style={{ display: 'grid', gap: '6px' }}>{t.setup.businessName}
          <input value={business} maxLength={120} onChange={e => setBusiness(e.target.value)} className="ui-input" />
        </label>
        <label style={{ display: 'grid', gap: '6px' }}>{t.setup.currency}
          {/* ds-allow-native-select: the desktop app has no custom select; the start screen uses native ones too */}
          <select value={currency} onChange={e => setCode(e.target.value)} className="ui-input">
            {[...new Set([currency, ...COMMON_CURRENCIES])].map(code => <option key={code} value={code}>{code} · {names.of(code)}</option>)}
          </select>
        </label>
        <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'grid', gap: '8px' }}>
          <legend style={{ fontWeight: 700, marginBottom: '8px' }}>{t.setup.items}</legend>
          {items.map((item, index) => (
            <div key={index} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '8px' }}>
              <input aria-label={`${t.setup.itemName} ${index + 1}`} placeholder={t.setup.itemName} value={item.name} maxLength={120} onChange={e => setItem(index, 'name', e.target.value)} className="ui-input" />
              <input aria-label={`${t.setup.price} ${index + 1}`} placeholder={t.setup.price} type="number" min="0" step="any" value={item.price} onChange={e => setItem(index, 'price', e.target.value)} className="ui-input" />
            </div>
          ))}
        </fieldset>
        {error && <p role="alert" style={{ margin: 0, color: 'var(--accent-error)' }}>{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
          <Button variant="secondary" onClick={close}>{t.setup.skip}</Button>
          <Button type="submit">{t.setup.finish}</Button>
        </div>
    </Dialog>
  );
}
// ds-allow-hardcode:end
