import { useState } from 'react';
import { money } from '../money.js';
import { useI18n } from '../i18n.jsx';

// ds-allow-hardcode:start -- same inline values as the other desktop dialogs; the desktop app has no spacing tokens.
/** Picks a menu item's priced add-ons (one per single-choice group, any number otherwise). The server prices them again. */
export default function OptionPicker({ item, onAdd, onClose }) {
  const { t } = useI18n();
  const groups = item.option_groups || [];
  const [picked, setPicked] = useState([]);
  const isPicked = (group, option) => picked.some(choice => choice.group === group.name && choice.option === option.name);
  const missing = groups.filter(group => group.required && !picked.some(choice => choice.group === group.name));
  const price = (Number(item.price) || 0) + picked.reduce((sum, choice) => sum + choice.price, 0);

  const toggle = (group, option) => setPicked(current => {
    const choice = { group: group.name, option: option.name, price: Number(option.price) || 0 };
    if (isPicked(group, option)) return current.filter(entry => !(entry.group === group.name && entry.option === option.name));
    return group.multiple ? [...current, choice] : [...current.filter(entry => entry.group !== group.name), choice];
  });
  // Keep the menu's group order so the same picks always make the same cart line.
  const ordered = () => groups.flatMap(group => group.options.filter(option => isPicked(group, option)).map(option => ({ group: group.name, option: option.name, price: Number(option.price) || 0 })));

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 9999, overflowY: 'auto' }}>
      <form role="dialog" aria-modal="true" aria-labelledby="options-title" onSubmit={event => { event.preventDefault(); onAdd(ordered()); }} className="glass-box" style={{ maxWidth: '480px', width: '100%', padding: '32px', display: 'grid', gap: '18px' }}>
        <h2 id="options-title" style={{ margin: 0 }}>{item.name}</h2>
        {groups.map(group => (
          <fieldset key={group.name} style={{ border: 'none', padding: 0, margin: 0, display: 'grid', gap: '6px' }}>
            <legend style={{ fontWeight: 700, marginBottom: '6px' }}>{group.name} <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>({group.required ? t.options.required : t.options.optional})</span></legend>
            {group.options.map(option => (
              <label key={option.name} style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '44px', cursor: 'pointer' }}>
                <input type={group.multiple ? 'checkbox' : 'radio'} name={group.name} checked={isPicked(group, option)} onChange={() => toggle(group, option)} onClick={() => !group.multiple && !group.required && isPicked(group, option) && toggle(group, option)} />
                <span style={{ flex: 1 }}>{option.name}</span>
                {Number(option.price) > 0 && <span style={{ color: 'var(--text-muted)' }}>+{money(Number(option.price))}</span>}
              </label>
            ))}
          </fieldset>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <strong style={{ fontSize: '1.4rem' }}>{money(price)}</strong>
          <div style={{ display: 'flex', gap: '12px' }}>
            <button type="button" className="btn-secondary" onClick={onClose} style={{ padding: '12px 18px', minHeight: '44px' }}>{t.options.cancel}</button>
            <button type="submit" className="btn-pos" disabled={missing.length > 0} style={{ padding: '12px 18px', minHeight: '44px', opacity: missing.length ? 0.5 : 1 }}>{t.options.add}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
// ds-allow-hardcode:end
