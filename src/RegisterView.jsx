import React, { useState } from 'react';
import { money, withTax } from './money';
import { format, useI18n } from './i18n.jsx';

export default function RegisterView({ menuItems, session, onSettle }) {
  const { t } = useI18n();
  const [cart, setCart] = useState([]);
  const [cashTendered, setCashTendered] = useState(null);
  

  const addToCart = (item) => {
    const existing = cart.find(c => c.id === item.id);
    if (existing) {
      setCart(cart.map(c => c.id === item.id ? { ...c, qty: c.qty + 1 } : c));
    } else {
      setCart([...cart, { ...item, qty: 1 }]);
    }
  };

  const subtotal = cart.reduce((sum, item) => sum + (Number(item.price) * item.qty), 0);
  const { tax, total: cartTotal } = withTax(subtotal, session?.settings);

  const handlePay = (method) => {
    // ponytail: simple callback mapping to desktop's local/cloud API.
    onSettle({ items: cart, total: cartTotal, tax, method });
    setCart([]);
    setCashTendered(null);
  };

  return (
    <div style={{ display: 'flex', gap: '20px', height: '100%' }}>
      {/* Menu Area */}
      <div style={{ flex: 2, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '16px', alignContent: 'start' }}>
        {menuItems.map(item => (
          <div 
            key={item.id} 
            onClick={() => addToCart(item)}
            className="glass-box" 
            style={{ padding: '20px', cursor: 'pointer', borderTop: '3px solid var(--primary)', transition: 'transform 0.1s' }}
            onMouseDown={e => e.currentTarget.style.transform = 'scale(0.95)'}
            onMouseUp={e => e.currentTarget.style.transform = 'scale(1)'}
          >
            <div style={{ fontWeight: 800, marginBottom: '8px' }}>{item.name}</div>
            <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '8px' }}>{item.category}</div>
            <div style={{ color: 'var(--accent-success)', fontWeight: 800 }}>{money(Number(item.price))}</div>
          </div>
        ))}
        {menuItems.length === 0 && (
          <div style={{ gridColumn: '1 / -1', padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            {t.register.emptyMenu}
          </div>
        )}
      </div>

      {/* Cart Area */}
      <div className="glass-panel" style={{ flex: 1, padding: '24px', display: 'flex', flexDirection: 'column' }}>
        <h2 style={{ marginBottom: '16px' }}>{t.register.currentOrder}</h2>
        <div style={{ flex: 1, overflowY: 'auto', marginBottom: '16px' }}>
          {cart.map(item => (
            <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '12px', borderBottom: '1px solid var(--border-glass)' }}>
              <span>{item.qty}x {item.name}</span>
              <strong>{money((Number(item.price) * item.qty))}</strong>
            </div>
          ))}
          {cart.length === 0 && <div style={{ color: 'var(--text-muted)', marginTop: '20px' }}>{t.register.emptyCart}</div>}
        </div>
        
        <div style={{ padding: '20px', background: 'var(--bg-input)', borderRadius: '12px' }}>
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

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginBottom: '16px' }}>
             {[20, 50, 100].map(amt => (
               <button 
                 key={amt} 
                 onClick={() => setCashTendered(amt)}
                 style={{ padding: '10px', background: cashTendered === amt ? '#00cc52' : 'var(--glass-overlay)', color: cashTendered === amt ? '#000' : 'var(--text-main)', border: 'none', borderRadius: '8px', fontWeight: 800, cursor: 'pointer' }}
               >
                 ${amt}
               </button>
             ))}
          </div>
          {cashTendered !== null && cashTendered >= cartTotal && (
             <div style={{ color: 'var(--accent-success)', marginBottom: '16px', fontWeight: 700 }}>
               {format(t.register.change, { amount: money((cashTendered - cartTotal)) })}
             </div>
          )}

          <div style={{ display: 'flex', gap: '12px' }}>
            <button disabled={cart.length === 0} onClick={() => handlePay('CASH')} className="btn-staff" style={{ flex: 1, background: '#00cc52', color: '#000', padding: '14px', opacity: cart.length === 0 ? 0.5 : 1 }}>
              {t.register.cashPay}
            </button>
            {/* Card payments are taken on the restaurant's own terminal and recorded here; there is no terminal integration yet. */}
            <button disabled={cart.length === 0} onClick={() => handlePay('CARD')} className="btn-staff" style={{ flex: 1, background: '#635bff', padding: '14px', opacity: cart.length === 0 ? 0.5 : 1 }}>
              {t.register.recordCard}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
