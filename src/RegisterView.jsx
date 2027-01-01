import React, { useEffect, useRef, useState } from 'react';
import { money, withTax } from './money';
import { format, useI18n } from './i18n.jsx';
import SplitPaymentDialog from './components/SplitPaymentDialog.jsx';
import OptionPicker from './components/OptionPicker.jsx';
import { approvedCharges, keepCharges } from './components/TerminalPayment.jsx';
import { Button, ask, notify } from './components/ui/index.jsx';

export default function RegisterView({ menuItems, session, onSettle }) {
  const { t } = useI18n();
  const [cart, setCart] = useState([]);
  // Each cart is one sale: a retry keeps its id, so a refused sale's card charge is reused, and a new cart never shares
  // it. An emptied or closed cart ends the sale; a charge it still holds was never recorded and needs a refund.
  const saleId = useRef(`express:${crypto.randomUUID()}`);
  const endSale = () => {
    const kept = approvedCharges(saleId.current);
    if (kept.length) notify(format(t.terminal.charged, { amounts: kept.map(charge => money(charge.amount)).join(', ') }), 'error');
    keepCharges(saleId.current, []);
    saleId.current = `express:${crypto.randomUUID()}`;
  };
  useEffect(() => { if (!cart.length) endSale(); }, [cart.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => endSale, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [cashTendered, setCashTendered] = useState(null);
  const [tip, setTip] = useState('');
  const [splitting, setSplitting] = useState(false);
  

  const [picking, setPicking] = useState(null);

  // One cart line per item and add-on combination; its price and name include the add-ons.
  const addLine = (item, options = []) => {
    const key = [item.id, ...options.map(choice => `${choice.group}:${choice.option}`)].join('|');
    const existing = cart.find(c => c.key === key);
    if (existing) {
      setCart(cart.map(c => c.key === key ? { ...c, qty: c.qty + 1 } : c));
    } else {
      const name = options.length ? `${item.name} (${options.map(choice => choice.option).join(', ')})` : item.name;
      const price = Number(item.price) + options.reduce((sum, choice) => sum + choice.price, 0);
      setCart([...cart, { ...item, key, name, price, options, qty: 1 }]);
    }
  };

  // stock_servings comes from StockMachine (null: not tracked). Counts can lag a minute, so the cashier decides.
  const inCart = (item) => cart.filter(line => line.id === item.id).reduce((sum, line) => sum + line.qty, 0);
  const addToCart = async (item) => {
    if (item.stock_servings != null && inCart(item) >= item.stock_servings
      && !(await ask(format(t.register.soldOutConfirm, { name: item.name }), { confirmLabel: t.register.sellAnyway }))) return;
    if (item.option_groups?.length) setPicking(item);
    else addLine(item);
  };

  const subtotal = cart.reduce((sum, item) => sum + (Number(item.price) * item.qty), 0);
  const { tax, total: cartTotal } = withTax(subtotal, session?.settings);

  // Tips are recorded by the server apart from sales, so only cloud registers take them.
  const tipAmount = session?.token ? Math.max(0, Math.round((Number(tip) || 0) * 100) / 100) : 0;
  const due = cartTotal + tipAmount;

  // The cart stays when the sale did not go through (a card cancelled on the terminal, an error), so it can be retried.
  const handlePay = async (method) => {
    if (await onSettle({ items: cart, total: cartTotal, tax, tip: tipAmount, method, saleId: saleId.current }) === false) return;
    setCart([]);
    setCashTendered(null);
    setTip('');
  };

  const handleSplit = async (payments) => {
    if (await onSettle({ items: cart, total: cartTotal, tax, payments, saleId: saleId.current }) === false) return setSplitting(false);
    setCart([]);
    setCashTendered(null);
    setTip('');
    setSplitting(false);
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px', height: '100%' }}>
      <h1 className="sr-only">{t.header.register}</h1>
      {/* Menu Area */}
      <div style={{ flex: '2 1 320px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '16px', alignContent: 'start' }}>
        {menuItems.map(item => (
          // A button, so keyboards and USB keypads can ring items up (Enter or Space), and the name is read out.
          <button
            type="button"
            key={item.id}
            onClick={() => addToCart(item)}
            className="glass-box ui-card-button"
            style={{ padding: '20px', borderTop: `3px solid ${item.stock_servings === 0 ? 'var(--accent-error)' : 'var(--primary)'}` }}
          >
            <span style={{ display: 'block', fontWeight: 800, marginBottom: '8px' }}>{item.name}</span>
            <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '8px' }}>{item.category}</span>
            <span style={{ display: 'block', color: 'var(--accent-success)', fontWeight: 800 }}>{money(Number(item.price))}</span>
            {item.stock_servings === 0 && <span data-test="sold-out" style={{ display: 'block', marginTop: '8px', color: 'var(--accent-error)', fontWeight: 700, fontSize: '0.85rem' }}>{t.register.soldOut}</span>}
            {item.stock_servings > 0 && <span data-test="servings-left" style={{ display: 'block', marginTop: '8px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{format(t.register.left, { count: item.stock_servings })}</span>}
          </button>
        ))}
        {menuItems.length === 0 && (
          <div style={{ gridColumn: '1 / -1', padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            {t.register.emptyMenu}
          </div>
        )}
      </div>

      {/* Cart Area */}
      <div className="glass-panel" style={{ flex: '1 1 300px', padding: '24px', display: 'flex', flexDirection: 'column' }}>
        <h2 style={{ marginBottom: '16px' }}>{t.register.currentOrder}</h2>
        <div style={{ flex: 1, overflowY: 'auto', marginBottom: '16px' }}>
          {cart.map(item => (
            <div key={item.key || item.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '12px', borderBottom: '1px solid var(--border-glass)' }}>
              <span>{item.qty}x {item.name}</span>
              <strong>{money((Number(item.price) * item.qty))}</strong>
            </div>
          ))}
          {cart.length === 0 && <div style={{ color: 'var(--text-muted)', marginTop: '20px' }}>{t.register.emptyCart}</div>}
        </div>
        
        <div style={{ padding: '20px', background: 'var(--bg-input)', borderRadius: 0 }}>
          {tax > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)', marginBottom: '8px' }}>
              <span>{t.register.tax}</span>
              <span>{money(tax)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.4rem', fontWeight: 800, marginBottom: '16px' }}>
            <span>{t.register.total}</span>
            <span>{money(cartTotal)}</span>
          </div>

          {session?.token && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '16px' }}>
              <label style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: '1 1 140px' }}>{t.register.tip}
                <input type="number" min="0" step="any" value={tip} onChange={e => setTip(e.target.value)} className="ui-input" />
              </label>
              {[10, 15, 20].map(percent => (
                <button key={percent} type="button" onClick={() => setTip((Math.round(cartTotal * percent) / 100).toFixed(2))} className="ui-chip" aria-pressed={tip !== '' && Number(tip) === Math.round(cartTotal * percent) / 100}>{percent}%</button>
              ))}
            </div>
          )}
          {tipAmount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginBottom: '16px' }}>
              <span>{t.register.due}</span>
              <span>{money(due)}</span>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginBottom: '16px' }}>
             {/* Amounts a customer is likely to hand over, in the restaurant's currency (they were fixed "$20 $50 $100"). */}
             {[...new Set([Math.ceil(due), Math.ceil(due / 5) * 5, Math.ceil(due / 10) * 10, Math.ceil(due / 20) * 20, Math.ceil(due / 50) * 50, Math.ceil(due / 100) * 100])].filter(amt => amt > 0).slice(0, 3).map(amt => (
               <button 
                 key={amt} 
                 type="button"
                 onClick={() => setCashTendered(amt)}
                 className="ui-chip ui-chip-lg"
                 aria-pressed={cashTendered === amt}
               >
                 {money(amt)}
               </button>
             ))}
          </div>
          {cashTendered !== null && cashTendered >= due && (
             <div style={{ color: 'var(--accent-success)', marginBottom: '16px', fontWeight: 700 }}>
               {format(t.register.change, { amount: money((cashTendered - due)) })}
             </div>
          )}

          <div style={{ display: 'flex', gap: '12px' }}>
            <Button variant="success" size="lg" disabled={cart.length === 0} onClick={() => handlePay('CASH')} style={{ flex: 1 }}>
              {t.register.cashPay}
            </Button>
            {/* Card payments are taken on the restaurant's own terminal and recorded here; there is no terminal integration yet. */}
            <Button size="lg" disabled={cart.length === 0} onClick={() => handlePay('CARD')} style={{ flex: 1 }}>
              {t.register.recordCard}
            </Button>
          </div>
          {/* Split payments are recorded by the server, so only cloud registers offer them; per-part tips replace the tip above. */}
          {session?.token && (
            <Button variant="secondary" block disabled={cart.length === 0} onClick={() => setSplitting(true)} style={{ marginTop: '12px' }}>
              {t.split.action}
            </Button>
          )}
          {picking && <OptionPicker item={picking} onAdd={options => { addLine(picking, options); setPicking(null); }} onClose={() => setPicking(null)} />}
          {splitting && <SplitPaymentDialog title={t.register.currentOrder} total={cartTotal} onPay={handleSplit} onClose={() => setSplitting(false)} />}
        </div>
      </div>
    </div>
  );
}
