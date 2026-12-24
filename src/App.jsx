import React, { useState, useEffect } from 'react';
import { money, setCurrency } from './money';
import { Printer, ArrowLeftRight } from 'lucide-react';
import './index.css';
import {
  authenticatePin,
  executeCashout,
  fetchActiveOrders,
  fetchMenuItems,
  expressOrderPayload,
  voidCloudOrder,
  flushDesktopQueue,
  enqueueDesktopOperation,
  readDesktopQueue,
  loginMerchantGoAccount,
  settleCloudOrder,
  transferCloudOrder,
  discountCloudOrder,
  editCloudOrder,
  fetchStaffNames,
  BRANCH_KEY,
} from './api/kdsService';
import { TerminalPicker, approvedCharges, keepCharges, payByCardFor, payCardParts } from './components/TerminalPayment.jsx';
import RegisterView from './RegisterView';
import {
  appendAuditLog,
  addLocalMenuItem,
  authenticateLocalPin,
  closeLocalShift,
  createLocalAdmin,
  getLocalCatalog,
  getLocalShift,
  getLocalShiftStats,
  hasLocalRegister,
  listLocalOrders,
  listSettledLocalOrders,
  removeLocalMenuItem,
  settleLocalOrder,
  startLocalShift,
  createLocalOrder,
  updateLocalOrder,
  refundLocalOrder,
  isSoloBusiness,
  getLocalBusinessName,
  listLocalStaffNames,
} from './localPos';
import SetupWizard from './components/SetupWizard.jsx';
import Receipt from './components/Receipt.jsx';
import DiscountDialog from './components/DiscountDialog.jsx';
import SplitPaymentDialog from './components/SplitPaymentDialog.jsx';
import TransferDialog from './components/TransferDialog.jsx';
import BranchSwitcher from './components/BranchSwitcher.jsx';
import { Dialog, ask, askText, notify } from './components/ui/index.jsx';
import { LanguageSelect, format, useI18n } from './i18n.jsx';
import { planName, shownName } from './names.js';

// A free kitchen note on a ticket line; the menu has no priced extras.
const DesktopModifierModal = ({ item, onClose, onConfirm }) => {
  const { t } = useI18n();
  const [note, setNote] = useState('');
  const save = () => {
    const trimmed = note.trim().slice(0, 80);
    onConfirm(trimmed ? `${item.name} (${trimmed})` : item.name, trimmed);
  };

  return (
    <Dialog onClose={onClose} aria-labelledby="note-title" className="glass-panel" style={{ width: '480px', padding: '32px', position: 'relative' }}>
        <h2 id="note-title" style={{ fontSize: '1.8rem', marginBottom: '16px', color: 'var(--text-main)' }}>{t.note.title}</h2>
        <span style={{ fontSize: '1.2rem', color: 'var(--primary)', fontWeight: 800, marginBottom: '24px', display: 'block' }}>{item.name}</span>
        <input autoFocus type="text" maxLength={80} aria-label={t.note.label} placeholder={t.note.label} value={note} onChange={event => setNote(event.target.value)} onKeyDown={event => event.key === 'Enter' && save()} style={{ width: '100%', padding: '14px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)', marginBottom: '28px' }} />
        <div style={{ display: 'flex', gap: '12px' }}>
          <button onClick={onClose} className="btn-secondary" style={{ flex: 1, padding: '14px' }}>{t.note.cancel}</button>
          <button onClick={save} className="btn-pos" style={{ flex: 2, padding: '14px' }}>{t.note.save}</button>
        </div>
    </Dialog>
  );
};

const LocalPinGate = ({ onAuthenticate }) => {
  const { t } = useI18n();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const unlock = async (pinAttempt) => {
    try {
      onAuthenticate(await authenticateLocalPin(pinAttempt));
    } catch (caught) {
      setError(caught.message || t.lock.invalidPin);
      setPin('');
    }
  };
  return (
    <main style={{ minHeight: '100vh', background: 'var(--bg-dark)', display: 'grid', placeItems: 'center', color: 'var(--text-main)' }}>
      <div className="glass-panel" style={{ width: '380px', padding: '36px', textAlign: 'center' }}>
        <h1 style={{ marginBottom: '8px' }}>{t.lock.title}</h1>
        <p style={{ color: 'var(--text-muted)', marginBottom: '20px' }}>{t.lock.body}</p>
        <input 
          autoFocus 
          type="password" 
          inputMode="numeric" 
          value={pin} 
          onChange={event => {
            const newPin = event.target.value.replace(/\D/g, '').slice(0, 4);
            setPin(newPin);
            if (newPin.length === 4) unlock(newPin);
          }} 
          onKeyDown={event => event.key === 'Enter' && unlock(pin)} 
          placeholder={t.start.staffPin} 
          aria-label={t.start.staffPin} 
          style={{ width: '100%', padding: '14px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)', marginBottom: '12px', textAlign: 'center', fontSize: '1.5rem', letterSpacing: '8px' }} 
        />
        {error && <p style={{ color: 'var(--accent-error)', marginBottom: '12px' }}>{error}</p>}
      </div>
    </main>
  );
};

const STATION_CODE_KEY = 'merchantgo.desktop.stationCode';

export default function App() {
  const { t, lang } = useI18n();
  const [isFirstLaunch, setIsFirstLaunch] = useState(() => !hasLocalRegister());
  const [isSettingUpOffline, setIsSettingUpOffline] = useState(false);
  const [localAdminName, setLocalAdminName] = useState('');
  const [localAdminPin, setLocalAdminPin] = useState('');
  const [localMode, setLocalMode] = useState('SOLO_FOOD_TRUCK');
  const [cloudPin, setCloudPin] = useState('');
  const [stationCode, setStationCode] = useState(() => localStorage.getItem(STATION_CODE_KEY) || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [session, setSession] = useState(null);
  // Every money() call below uses the signed-in restaurant's currency (or the offline register's).
  setCurrency(session?.settings?.currency);
  const [connectionError, setConnectionError] = useState(null);
  const [kdsWarning, setKdsWarning] = useState(false);
  
  const [activeDesktopMod, setActiveDesktopMod] = useState(null);
  
  const [activeTab, setActiveTab] = useState('register');
  const [lastZReport, setLastZReport] = useState(null);
  const [localShift, setLocalShift] = useState(() => getLocalShift());
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [shiftPin, setShiftPin] = useState('');
  const [shiftError, setShiftError] = useState('');
  const [shiftStats, setShiftStats] = useState(() => getLocalShiftStats());
  const [transactionHistory, setTransactionHistory] = useState([]);
  const [receipt, setReceipt] = useState(null);
  const [discounting, setDiscounting] = useState(null);
  const [splitting, setSplitting] = useState(null);
  const [transferring, setTransferring] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [selectedStaffForOrders, setSelectedStaffForOrders] = useState(null);
  // Bumped by F5 to fetch the orders again.
  const [refreshTick, setRefreshTick] = useState(0);
  const [menuItems, setMenuItems] = useState(() => getLocalCatalog());
  const [menuName, setMenuName] = useState('');
  const [menuCategory, setMenuCategory] = useState('');
  const [menuPrice, setMenuPrice] = useState('');
  const [isIngredient, setIsIngredient] = useState(false);


  useEffect(() => {
    const handleKeydown = (e) => {
      // F1=Help, F2=New Order, F5=Refresh, Esc=Cancel (partial US-8.2 implementation)
      if (e.key === 'F2') { e.preventDefault(); setActiveTab('register'); }
      // Reloading would sign the cashier out and drop an open card payment; F5 only fetches the orders again.
      if (e.key === 'F5') { e.preventDefault(); setRefreshTick(tick => tick + 1); }
      if (e.key === 'Escape') setActiveDesktopMod(null);
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, []);

  useEffect(() => {
    if (session?.offline) {
      setAccounts(listLocalOrders().map(order => ({
        ...order,
        server: order.operatorName,
        time: 'Local',
        items: order.items || [],
      })));
      setShiftStats(getLocalShiftStats());
      setTransactionHistory(listSettledLocalOrders());
      return;
    }
    if (!session?.token) return;
    if (session.plan && session.plan !== 'FREE') {
      fetchMenuItems(session.token).then(setMenuItems).catch(error => setConnectionError(error.message));
    }
    const refresh = () => fetchActiveOrders(session.token)
      .then(cloudOrders => setAccounts(cloudOrders))
      .catch(error => setConnectionError(error.message));
    refresh();
    // Picks up waiter orders, voids and transfers made on other devices.
    const interval = setInterval(refresh, 10000);
    return () => clearInterval(interval);
  }, [session, refreshTick]);

  useEffect(() => {
    if (!session?.token || session?.offline) return;
    // Anything the server refused is gone from the queue; say what, and that a card charged for it needs a refund.
    // The audit log keeps which sale and card charges were dropped, after the notice is gone.
    const flush = () => flushDesktopQueue(session.token).then(result => (result?.dropped || []).forEach(({ operation, reason }) => {
      const why = reason === 'cashout' ? t.alerts.cashoutOffline : reason;
      const payload = operation.payload || {};
      const chargeIds = [payload.terminalChargeId, ...(payload.payments || []).map(part => part.terminal_charge_id)].filter(Boolean);
      appendAuditLog('SYNC_REFUSED', { kind: operation.kind, reason: why, orderId: payload.orderId?.id || payload.orderId, total: payload.orderId?.total, chargeIds });
      notify(`${format(t.alerts.syncRefused, { reason: why })}${chargeIds.length ? ` ${t.alerts.syncRefusedCard} (${chargeIds.join(', ')})` : ''}`, 'error');
    })).catch(() => null);
    flush();

    // US-7.2 Background sync queue loop
    const interval = setInterval(() => {
      if (navigator.onLine) flush();
    }, 30000);

    const handleOnline = () => flush();
    window.addEventListener('online', handleOnline);
    
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', handleOnline);
    };
  }, [session?.token, session?.offline]);

  useEffect(() => {
    if (!session) return;
    let timer = window.setTimeout(() => setSession(null), 5 * 60 * 1000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setSession(null), 5 * 60 * 1000);
    };
    const events = ['pointerdown', 'keydown'];
    events.forEach(event => window.addEventListener(event, reset));
    return () => {
      window.clearTimeout(timer);
      events.forEach(event => window.removeEventListener(event, reset));
    };
  }, [session]);

  // The window asks the page before closing (see public/electron.cjs): sales still waiting to sync only go up the next
  // time someone signs in, so closing with some left asks first. Electron would cancel a blocked close without a word.
  useEffect(() => window.merchantGoDesktop?.onCloseRequested(async () => {
    if (!readDesktopQueue().length || await ask(t.alerts.unsynced, { danger: true, confirmLabel: t.alerts.closeAnyway })) {
      window.merchantGoDesktop.closeWindow();
    }
  }), [t]);

  // The system print dialog: pick a receipt printer or save as PDF. Only the .print-area card prints (see index.css).
  const handlePrintTicket = () => window.print();

  const executeCorte = async (type) => {
    if (session?.token) {
      try {
        let result; try { result = await executeCashout(session.token, type); } catch(e) { if(e.message.includes('fetch') || e.message.includes('Network')) { return notify(t.alerts.cashoutOffline, 'error'); } else throw e; } // replayed later it would close a later shift
        const report = result.z_report_ticket;
        setLastZReport({
          id: `Z-${Date.now().toString(36).toUpperCase()}`,
          type: report.type,
          time: report.generated_at,
          gross_sales: money(report.gross_revenue),
          cash_collected: money(report.payment_breakdown.cash),
          card_settled: money(report.payment_breakdown.card),
          discounts: money(report.discounts?.total || 0),
          tips: money(report.tips?.total || 0),
          status: report.status,
        });
      } catch (error) {
        setConnectionError(error.message);
      }
      return;
    }
    try {
      const report = closeLocalShift();
      setLastZReport(report);
      setLocalShift(null);
      notify(format(t.alerts.shiftClosed, { id: report.id }), 'success');
      setSession(null);
    } catch (error) {
      setConnectionError(error.message);
    }
  };

  const connectCloudStation = async () => {
    try {
      setConnectionError(null);
      const staffSession = await authenticatePin(stationCode, cloudPin);
      // The station code identifies this restaurant; keep it so staff only type their PIN next time.
      localStorage.setItem(STATION_CODE_KEY, stationCode);
      setCloudPin('');
      setSession(staffSession);
      setIsFirstLaunch(false);
    } catch (error) {
      setConnectionError(error.message);
    }
  };

  const connectAccount = async () => {
    try {
      setConnectionError(null);
      setSession(await loginMerchantGoAccount(email, password));
      setIsFirstLaunch(false);
    } catch (error) {
      setConnectionError(error.message);
    }
  };

  const can = (feature) => session?.entitlements?.features?.includes(feature);

  const settleAccount = async (id, method) => {
    if (!can('SETTLE_ORDER')) return;
    
    const targetAccount = accounts.find(a => a.id === id);
    if (!targetAccount) return;

    let amountStr = await askText(format(t.alerts.settlePrompt, { table: targetAccount.table, total: money(targetAccount.total) }), { defaultValue: targetAccount.total.toFixed(2), inputMode: 'decimal' });
    if (amountStr === null) return;
    const amount = Number(amountStr);
    if (isNaN(amount) || amount <= 0 || amount > targetAccount.total) return notify(t.alerts.invalidAmount, 'error');
    const isPartial = amount < targetAccount.total;
    let tip = 0;
    if (session?.token && !isPartial) {
      const tipStr = await askText(format(t.alerts.tipPrompt, { total: money(amount) }), { defaultValue: '0', inputMode: 'decimal' });
      if (tipStr === null) return;
      tip = Math.round(Number(tipStr) * 100) / 100;
      if (!Number.isFinite(tip) || tip < 0) return notify(t.alerts.invalidAmount, 'error');
    }

    // Checked before any card is charged: cloud orders are paid in full.
    if (session?.token && isPartial) return setConnectionError(t.alerts.noPartial);
    // A terminal chosen on this register takes the card; otherwise the cashier confirms the terminal approved it.
    let terminalChargeId;
    if (method === 'CARD') {
      const card = await payByCardFor(id, { token: session?.token, amount: amount + tip, confirmMessage: format(t.alerts.cardPrompt, { amount: money(amount + tip) }) });
      if (!card.ok) return;
      warnCharged(card.unused);
      terminalChargeId = card.terminalChargeId;
    }

    try {
      if (session?.token) {
        let settled = null;
        try { settled = (await settleCloudOrder(session.token, id, method, tip, undefined, terminalChargeId))?.order; } catch(e) { if(e.message.includes('fetch') || e.message.includes('Network')) enqueueDesktopOperation({ kind: 'settle_order', payload: { orderId: id, paymentMethod: method, tip, terminalChargeId } }); else throw e; }
        settleCharges(id, [terminalChargeId]);
        setAccounts(current => current.filter(account => account.id !== id));
        setReceipt(settled || { ...targetAccount, tip, payment_method: method, settled_at: new Date().toISOString() });
      }
      else if (session?.offline) {
        if (!localShift) throw new Error(t.alerts.startShiftFirst);
        const remainder = settleLocalOrder(id, method, amount);
        setShiftStats(getLocalShiftStats());
        setTransactionHistory(listSettledLocalOrders());
        
        if (isPartial) {
          setAccounts(current => current.map(account => account.id === id ? { ...account, total: remainder } : account));
        } else {
          setAccounts(current => current.filter(account => account.id !== id));
          setReceipt({ id, items: targetAccount.items, total: targetAccount.total, payment_method: method, settled_at: new Date().toISOString() });
        }
      }
          } catch (error) {
      setConnectionError(refusedMessage(error, id));
    }
  };

  // Charges approved on the terminal that no recorded sale holds: they must be refunded in Mercado Pago.
  const chargedNote = charges => format(t.terminal.charged, { amounts: charges.map(charge => money(charge.amount)).join(', ') });
  const warnCharged = charges => {
    if (charges.length) notify(chargedNote(charges), 'error');
  };
  // The customer has paid but the server refused the sale: say so, or they are charged again or leave unrecorded.
  // A recorded sale used some kept charges (none for cash); any other was paid but holds no sale: refund it.
  const settleCharges = (saleKey, used) => {
    warnCharged(approvedCharges(saleKey).filter(charge => !used.includes(charge.id)));
    keepCharges(saleKey, []);
  };
  const refusedMessage = (error, saleKey) => {
    const kept = approvedCharges(saleKey);
    return kept.length ? `${error.message} ${chargedNote(kept)}` : error.message;
  };

  const paySplitAccount = async (account, payments) => {
    // Card parts go to this register's terminal one by one, or the cashier confirms the terminal approved them.
    const paid = await payCardParts({ token: session.token, payments, confirmMessage: total => format(t.alerts.cardPrompt, { amount: money(total) }), approved: approvedCharges(account.id) });
    keepCharges(account.id, paid.charges);
    if (!paid.payments) return warnCharged(paid.charges);
    payments = paid.payments;
    let settled = null;
    try { settled = (await settleCloudOrder(session.token, account.id, undefined, 0, payments))?.order; } catch (e) { if (!(e.message.includes('fetch') || e.message.includes('Network'))) throw new Error(refusedMessage(e, account.id)); if (e.message.includes('fetch') || e.message.includes('Network')) enqueueDesktopOperation({ kind: 'settle_order', payload: { orderId: account.id, payments } }); else throw e; }
    settleCharges(account.id, payments.map(part => part.terminal_charge_id));
    setAccounts(current => current.filter(entry => entry.id !== account.id));
    setSplitting(null);
    setReceipt(settled || { ...account, payments, tip: payments.reduce((sum, part) => sum + (part.tip || 0), 0), settled_at: new Date().toISOString() });
  };

  const voidAccount = async (id) => {
    const reason = await askText(t.alerts.voidPrompt, { confirmLabel: t.accounts.voidOrder });
    if (!reason) return;
    try {
      await voidCloudOrder(session.token, id, reason);
      setAccounts(current => current.filter(account => account.id !== id));
    } catch (error) {
      setConnectionError(error.message);
    }
  };

  const transferAccount = async (id) => {
    if (!can('TRANSFER_ORDER')) return;
    const order = accounts.find(account => account.id === id);
    if (!order) return;
    setTransferring({ order, names: null });
    try {
      const names = session?.token ? await fetchStaffNames(session.token) : listLocalStaffNames();
      setTransferring(current => current && { ...current, names });
    } catch (error) {
      setTransferring(null);
      setConnectionError(error.message);
    }
  };

  const completeTransfer = async (order, staffName) => {
    if (session?.token) { try { await transferCloudOrder(session.token, order.id, staffName); } catch(e) { if(e.message.includes('fetch') || e.message.includes('Network')) enqueueDesktopOperation({ kind: 'transfer_order', payload: { orderId: order.id, staffName } }); else throw e; } }
    setAccounts(current => current.map(account => account.id === order.id ? { ...account, server: staffName, waiter: staffName } : account));
    setTransferring(null);
  };

  // Removing an item from a cloud order is a manager action on the server; the change stays in the order's history.
  // Cloud order lines are changed on the server, which reprices them and keeps the change in the order's history.
  const saveCloudLines = async (account, lines) => {
    try {
      const { order } = await editCloudOrder(session.token, account.id, lines.map(({ menu_item_id, qty, note, options }) => ({
        menu_item_id, qty, ...(note ? { note } : {}), ...(options?.length ? { options: options.map(({ group, option }) => ({ group, option })) } : {}),
      })));
      setAccounts(current => current.map(entry => entry.id === order.id ? { ...entry, ...order, server: order.waiter } : entry));
    } catch (error) {
      setConnectionError(error.message);
    }
  };

  const removeCloudLine = (account, index) => {
    const lines = account.lines.filter((_, i) => i !== index);
    if (!lines.length) return setConnectionError(t.alerts.voidInstead);
    return saveCloudLines(account, lines);
  };

  const saveNote = async ({ accId, itemIdx }, label, note) => {
    const account = accounts.find(a => a.id === accId);
    setActiveDesktopMod(null);
    if (!account) return;
    if (!session?.offline && account.lines?.length) {
      return saveCloudLines(account, account.lines.map((line, i) => (i === itemIdx ? { ...line, note } : line)));
    }
    const items = account.items.map((item, i) => (i === itemIdx ? label : item));
    if (session?.offline) updateLocalOrder(account.id, items, account.total);
    setAccounts(current => current.map(a => (a.id === accId ? { ...a, items } : a)));
  };

  const handleAdjustTotal = async (id) => {
    const targetAccount = accounts.find(a => a.id === id);
    if (!targetAccount) return;

    let newTotalStr = await askText(format(t.alerts.adjustPrompt, { table: targetAccount.table, total: money(targetAccount.total) }), { defaultValue: targetAccount.total.toFixed(2), inputMode: 'decimal' });
    if (newTotalStr === null) return;
    const newTotal = Number(newTotalStr);
    if (isNaN(newTotal) || newTotal < 0) return notify(t.alerts.invalidAmount, 'error');
    
    // ponytail: Minimal offline override. Log it to the ticket so it shows on the receipt. Cloud orders use Discount.
    const updatedItems = [...targetAccount.items, `[MANUAL ADJUSTMENT: ${money(newTotal)}]`];
    updateLocalOrder(id, updatedItems, newTotal);
    setAccounts(current => current.map(a => a.id === id ? { ...a, total: newTotal, items: updatedItems } : a));
  };

  const handleRefund = async (id) => {
    if (!can('SETTLE_ORDER')) return;
    if (!await ask(t.alerts.refundConfirm, { danger: true })) return;
    
    if (session?.offline) {
      try {
        refundLocalOrder(id);
        setShiftStats(getLocalShiftStats());
        setTransactionHistory(listSettledLocalOrders());
      } catch (e) {
        notify(e.message, 'error');
      }
    } else {
      notify(t.alerts.cloudRefundsWeb);
    }
  };

  if (isFirstLaunch) {
    return (
      <main style={{ minHeight: '100vh', backgroundColor: 'var(--bg-dark)', color: 'var(--text-main)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="glass-box" style={{ padding: '40px', width: '100%', maxWidth: '400px', textAlign: 'center' }}>
          <h1 style={{ fontSize: '2.4rem', marginBottom: '8px', color: 'var(--text-main)' }}>MerchantGo</h1>
          <p style={{ color: 'var(--text-muted)', marginBottom: '32px' }}>{t.start.tagline}</p>
          <LanguageSelect style={{ marginBottom: '24px', padding: '8px 12px', borderRadius: 0, background: 'var(--bg-input)', color: 'var(--text-main)', border: '1px solid var(--border-glass)' }} />
          {connectionError && <p role="alert" style={{ color: 'var(--accent-error)', marginBottom: '16px' }}>{connectionError}</p>}
          
          {!isSettingUpOffline ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <input type="email" autoComplete="email" placeholder={t.start.ownerEmail} aria-label={t.start.ownerEmail} value={email} onChange={event => setEmail(event.target.value)} style={{ padding: '14px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)' }} />
              <input type="password" autoComplete="current-password" placeholder={t.start.password} aria-label={t.start.password} value={password} onChange={event => setPassword(event.target.value)} style={{ padding: '14px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)' }} />
              <button className="btn-pos" style={{ padding: '14px', fontWeight: 700 }} onClick={connectAccount}>
                {t.start.signIn}
              </button>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.start.staffHint}</div>
              <input type="text" autoCapitalize="characters" placeholder={t.start.stationCode} aria-label={t.start.stationCode} value={stationCode} onChange={event => setStationCode(event.target.value.toUpperCase())} style={{ padding: '14px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)' }} />
              <input type="password" inputMode="numeric" placeholder={t.start.staffPin} aria-label={t.start.staffPin} value={cloudPin} onChange={event => setCloudPin(event.target.value.replace(/\D/g, '').slice(0, 4))} onKeyDown={event => event.key === 'Enter' && connectCloudStation()} style={{ padding: '14px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)' }} />
              <button className="btn-secondary" style={{ padding: '14px' }} onClick={connectCloudStation}>
                {t.start.connectStation}
              </button>
              <div style={{ height: '1px', background: 'var(--border-glass)', margin: '8px 0' }} />
              <button className="btn-pos" style={{ padding: '14px', fontWeight: 600, cursor: 'pointer' }} onClick={() => setIsSettingUpOffline(true)}>
                {t.start.continueOffline}
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <h2 style={{ fontSize: '1.2rem', marginBottom: '8px' }}>{t.start.createAdmin}</h2>
              <input type="text" placeholder={t.start.adminName} aria-label={t.start.adminName} value={localAdminName} onChange={e => setLocalAdminName(e.target.value)} style={{ padding: '12px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)' }} />
              <select value={localMode} onChange={event => setLocalMode(event.target.value)} style={{ padding: '12px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)' }}>
                <option value="SOLO_FOOD_TRUCK">{t.start.soloFoodTruck}</option>
                <option value="MULTI_STATION_BAR">{t.start.multiStation}</option>
              </select>
              <input type="password" inputMode="numeric" placeholder={t.start.adminPin} aria-label={t.start.adminPin} value={localAdminPin} onChange={event => setLocalAdminPin(event.target.value.replace(/\D/g, '').slice(0, 4))} style={{ padding: '12px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)' }} />
              <button className="btn-pos" style={{ padding: '14px', fontWeight: 600, marginTop: '8px', cursor: 'pointer' }} onClick={async () => {
                try {
                  setConnectionError(null);
                  setSession(await createLocalAdmin(localAdminName, localAdminPin, localMode));
                  setIsFirstLaunch(false);
                } catch (error) {
                  setConnectionError(error.message);
                }
              }}>
                {t.start.initTerminal}
              </button>
            </div>
          )}
        </div>
      </main>
    );
  }

  const menuInputStyle = {
    padding: '12px',
    borderRadius: 0,
    border: '1px solid var(--border-glass)',
    background: 'var(--bg-input)',
    color: 'var(--text-main)',
  };

  if (!session && hasLocalRegister()) {
    return <LocalPinGate onAuthenticate={next => {
      setActiveTab('accounts');
      setSession(next);
    }} />;
  }

  const soloCounter = isSoloBusiness(session);
  // A solo counter has one operator, so its open accounts skip the per-staff grouping.
  const visibleAccounts = soloCounter
    ? accounts
    : accounts.filter(a => a.server === (['CASHIER', 'MANAGER', 'ADMIN', 'OWNER'].includes(session?.role?.toUpperCase()) ? selectedStaffForOrders : session?.name));

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      
      {/* TERMINAL HEADER */}
      <header style={{ borderBottom: '1px solid var(--border-glass)', padding: '16px 24px', backgroundColor: 'var(--header-bg)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '44px', height: '44px', borderRadius: 0, background: 'var(--action)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--on-action)', fontWeight: 800, fontSize: '1.4rem', boxShadow: '0 4px 15px rgba(var(--primary-rgb, 255, 107, 0), 0.4)' }}>
            D
          </div>
          <div>
            <span style={{ fontSize: '1.35rem', fontWeight: 800, fontFamily: 'var(--font-mono)', display: 'block' }}>
              MERCHANT<span style={{ color: 'var(--primary)' }}>GO</span> <span style={{ fontSize: '0.65rem', backgroundColor: 'rgba(var(--primary-rgb, 255, 107, 0), 0.15)', color: 'var(--primary)', padding: '3px 8px', borderRadius: 0 }}>{t.header.badge}</span>
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.header.consoleUser} <strong>{session?.name}</strong> ({t.roles[session?.role] || session?.role}) • {t.header.plan}: <strong>{planName(session?.plan)}</strong></span>
          </div>
        </div>

        <nav style={{ display: 'flex', gap: '12px' }}>
          <button onClick={() => setActiveTab('register')} className={activeTab === 'register' ? 'btn-pos' : 'btn-secondary'} style={{ padding: '10px 20px', fontSize: '0.9rem' }}>
            {t.header.register}
          </button>
          <button onClick={() => setActiveTab('accounts')} className={activeTab === 'accounts' ? 'btn-pos' : 'btn-secondary'} style={{ padding: '10px 20px', fontSize: '0.9rem' }}>
            {format(t.header.accounts, { count: accounts.length })}
          </button>
          <button onClick={() => setActiveTab('zreport')} className={activeTab === 'zreport' ? 'btn-pos' : 'btn-secondary'} style={{ padding: '10px 20px', fontSize: '0.9rem', backgroundColor: activeTab === 'zreport' ? 'var(--accent-success)' : '', color: activeTab === 'zreport' ? 'var(--on-success)' : '' }}>
            {t.header.zreport}
          </button>
          {session?.offline && ['ADMIN', 'OWNER'].includes(session?.role) && (
            <button onClick={() => setActiveTab('menu')} className={activeTab === 'menu' ? 'btn-pos' : 'btn-secondary'} style={{ padding: '10px 20px', fontSize: '0.9rem' }}>
              {format(t.header.menu, { count: menuItems.length })}
            </button>
          )}
        </nav>

        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          {session?.token && <TerminalPicker token={session.token} />}
          {['CASHIER', 'MANAGER', 'ADMIN', 'OWNER'].includes(session?.role?.toUpperCase()) && (
            <select
              defaultValue={document.documentElement.dataset.theme || 'light-default'}
              onChange={(e) => document.documentElement.setAttribute('data-theme', e.target.value)}
              style={{ background: 'var(--border-glass)', border: '1px solid var(--border-glass)', color: 'var(--text-main)', padding: '8px 14px', borderRadius: 0, fontSize: '0.85rem', outline: 'none' }}
              title={t.header.theme}
              aria-label={t.header.theme}
            >
              <option value="dark-default">{t.header.themeDark}</option>
              <option value="light-default">{t.header.themeLight}</option>
              <option value="dark-ocean">{t.header.themeOcean}</option>
              <option value="light-warm">{t.header.themeWarm}</option>
            </select>
          )}
          {session?.offline && (
            <button onClick={() => setShiftModalOpen(true)} className="btn-secondary" style={{ padding: '8px 14px', color: localShift ? 'var(--accent-success)' : 'var(--accent-warning)' }}>
              {localShift ? format(t.header.shiftActive, { name: localShift.staffName }) : t.header.startShift}
            </button>
          )}
          <button onClick={() => setSession(null)} className="btn-secondary" style={{ padding: '8px 14px' }}>{t.header.lock}</button>
          {/* A new session object makes the menu and accounts load again from the picked location. */}
          <BranchSwitcher session={session} onChange={() => setSession(current => current && { ...current })} />
          <LanguageSelect style={{ background: 'var(--border-glass)', border: '1px solid var(--border-glass)', color: 'var(--text-main)', padding: '8px 14px', borderRadius: 0, fontSize: '0.85rem' }} />
        </div>
      </header>

      {/* STATUS BANNER */}
      {kdsWarning && (
        <div style={{ backgroundColor: 'rgba(255, 193, 7, 0.2)', borderBottom: '1px solid var(--border-glass)', padding: '12px 24px', textAlign: 'center', fontWeight: 800, fontSize: '0.95rem', color: 'var(--accent-warning)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
          {t.header.kdsWarning}
        </div>
      )}
      {connectionError && (
        <div role="alert" style={{ padding: '10px 24px', background: 'rgba(var(--accent-error-rgb, 255, 77, 77),.15)', color: 'var(--accent-error)', textAlign: 'center' }}>
          {connectionError}
        </div>
      )}

      {/* MAIN VIEW CONTENT */}
      <main style={{ flex: 1, padding: '40px 32px', maxWidth: '1440px', width: '100%', margin: '0 auto' }}>
        
        {/* TAB 0: REGISTER */}
        {activeTab === 'register' && (
          <RegisterView 
            key={localStorage.getItem(BRANCH_KEY) || 'own-location'} // a new location starts with an empty cart: its menu differs
            menuItems={menuItems} 
            session={session}
            onSettle={async ({ items, total, tax, tip = 0, method, payments, saleId }) => {
              try {
                let settled = null;
                if (session?.offline) {
                  const order = createLocalOrder('Express Counter', total, items.map(i => `${i.name} x${i.qty}`));
                  settleLocalOrder(order.id, method);
                  settled = { id: order.id, items: order.items, total, tax, payment_method: method, settled_at: new Date().toISOString() };
                  setShiftStats(getLocalShiftStats());
                  setTransactionHistory(listSettledLocalOrders());
                  setKdsWarning(true);
                  setTimeout(() => setKdsWarning(false), 6000);
                } else if (session?.token) {
                  // A terminal on this register takes the card before the sale is recorded; cancelling keeps the cart.
                  // The register gives each cart its own sale id: a retry reuses its approved charges, another cart never does.
                  const saleKey = saleId;
                  let terminalChargeId;
                  if (method === 'CARD') {
                    const card = await payByCardFor(saleKey, { token: session.token, amount: total + tip });
                    if (!card.ok) return false;
                    warnCharged(card.unused);
                    terminalChargeId = card.terminalChargeId;
                  }
                  if (payments) {
                    const paid = await payCardParts({ token: session.token, payments, approved: approvedCharges(saleKey) });
                    keepCharges(saleKey, paid.charges);
                    if (!paid.payments) { warnCharged(paid.charges); return false; }
                    payments = paid.payments;
                  }
                  const payload = expressOrderPayload(items, total);
                  try {
                    settled = (await settleCloudOrder(session.token, payload, method, tip, payments, terminalChargeId))?.order;
                  } catch (e) {
                    if (e.message.includes('fetch') || e.message.includes('Network')) {
                      enqueueDesktopOperation({ kind: 'settle_order', payload: { orderId: payload, paymentMethod: method, tip, payments, terminalChargeId } });
                    } else throw new Error(refusedMessage(e, saleKey));
                  }
                  settleCharges(saleKey, [terminalChargeId, ...(payments || []).map(part => part.terminal_charge_id)]);
                  // Queued offline: the server prices it on sync, so this receipt shows the register's own total.
                  settled ||= { id: payload.id, items: payload.items, total, tax, tip: payments ? payments.reduce((sum, part) => sum + (part.tip || 0), 0) : tip, payment_method: method, payments, settled_at: new Date().toISOString() };
                }
                setReceipt(settled);
                return true;
              } catch (e) {
                notify(e.message, 'error');
                return false;
              }
            }}
          />
        )}

        {/* TAB 1: ACCOUNTS SETTLEMENT */}
        {activeTab === 'accounts' && (
          <div>
            {session?.offline && menuItems.length === 0 && (
              <div className="glass-box" style={{ padding: '24px', marginBottom: '28px', border: '1px dashed var(--accent-success)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '24px' }}>
                <div>
                  <strong style={{ color: 'var(--accent-success)' }}>{t.accounts.firstMenuTitle}</strong>
                  <p style={{ color: 'var(--text-muted)', marginTop: '6px' }}>{t.accounts.firstMenuBody}</p>
                </div>
                <button onClick={() => setActiveTab('menu')} className="btn-pos" style={{ padding: '12px 18px' }}>{t.accounts.openMenu}</button>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '32px' }}>
              <div>
                <h1 style={{ fontSize: '2.5rem', marginBottom: '6px' }}>{t.accounts.title}</h1>
                <p style={{ color: 'var(--text-muted)', fontSize: '1rem' }}>
                  {t.accounts.subtitle}
                </p>
              </div>
              {session?.token && (
                <span style={{ fontSize: '0.9rem', padding: '8px 16px', background: 'var(--glass-overlay)', borderRadius: 0, color: 'var(--accent-success)', fontWeight: 700 }}>
                  {t.accounts.liveBadge}
                </span>
              )}
            </div>

            {/* CASHIER DASHBOARD (US-3.1 & US-3.2): offline shift totals; cloud totals live in the web Dashboard. */}
            {session?.offline && <div style={{ display: 'flex', gap: '20px', marginBottom: '32px' }}>
              <div className="glass-box" style={{ flex: 1, padding: '24px', background: 'linear-gradient(135deg, rgba(0, 255, 102, 0.05), transparent)' }}>
                <h3 style={{ fontSize: '1.2rem', color: 'var(--text-muted)', marginBottom: '8px', textTransform: 'uppercase' }}>{t.accounts.shiftSales}</h3>
                <div style={{ fontSize: '2.5rem', fontWeight: 800, color: 'var(--accent-success)' }}>{money(shiftStats.totalSales)}</div>
              </div>
              <div className="glass-box" style={{ flex: 2, padding: '24px' }}>
                <h3 style={{ fontSize: '1.2rem', color: 'var(--text-muted)', marginBottom: '16px', textTransform: 'uppercase' }}>{t.accounts.topWaiters}</h3>
                <div style={{ display: 'flex', gap: '16px', overflowX: 'auto' }}>
                  {shiftStats.topWaiters.length > 0 ? shiftStats.topWaiters.map((w, idx) => (
                    <div key={idx} style={{ background: 'var(--glass-overlay)', padding: '12px 20px', borderRadius: 0, minWidth: '140px' }}>
                      <div style={{ fontWeight: 700 }}>#{idx + 1} {w.name}</div>
                      <div style={{ color: 'var(--accent-success)', marginTop: '4px' }}>{money(w.sales)}</div>
                    </div>
                  )) : <span style={{ color: 'var(--text-muted)' }}>{t.accounts.noSettled}</span>}
                </div>
              </div>
            </div>}

              {/* TRANSACTION HISTORY (US-4.4) */}
              {transactionHistory.length > 0 && (
                <div style={{ marginBottom: '32px' }}>
                  <h3 style={{ fontSize: '1.2rem', color: 'var(--text-main)', marginBottom: '16px' }}>{t.accounts.history}</h3>
                  <div className="glass-box" style={{ padding: '0', overflow: 'hidden' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                      <thead style={{ background: 'var(--glass-overlay)', color: 'var(--text-muted)', fontSize: '0.85rem', textTransform: 'uppercase' }}>
                        <tr>
                          <th style={{ padding: '16px' }}>{t.accounts.colTime}</th>
                          <th style={{ padding: '16px' }}>{t.accounts.colTable}</th>
                          <th style={{ padding: '16px' }}>{t.accounts.colServer}</th>
                          <th style={{ padding: '16px' }}>{t.accounts.colMethod}</th>
                          <th style={{ padding: '16px', textAlign: 'right' }}>{t.accounts.colAmount}</th>
                          <th style={{ padding: '16px', textAlign: 'right' }}>{t.accounts.colAction}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {transactionHistory.slice().reverse().map(txn => (
                            <tr key={txn.id} style={{ borderTop: '1px solid var(--border-glass)', opacity: txn.status === 'REFUNDED' ? 0.5 : 1 }}>
                              <td style={{ padding: '16px', color: 'var(--text-muted)' }}>{new Date(txn.settledAt).toLocaleTimeString(lang)}</td>
                              <td style={{ padding: '16px', fontWeight: 600 }}>{shownName(txn.table, t)}</td>
                              <td style={{ padding: '16px' }}>{txn.operatorName}</td>
                              <td style={{ padding: '16px' }}>
                                <span style={{ padding: '4px 8px', borderRadius: 0, fontSize: '0.8rem', border: '1px solid currentColor', color: txn.paymentMethod === 'CASH' ? 'var(--accent-success)' : 'var(--primary)' }}>
                                  {t.methods[txn.paymentMethod] || txn.paymentMethod}
                                </span>
                              </td>
                              <td style={{ padding: '16px', textAlign: 'right', fontWeight: 700, color: 'var(--accent-success)', textDecoration: txn.status === 'REFUNDED' ? 'line-through' : 'none' }}>{money(txn.total)}</td>
                              <td style={{ padding: '16px', textAlign: 'right' }}>
                                <button onClick={() => setReceipt({ id: txn.id, items: txn.items, total: txn.total, payment_method: txn.paymentMethod, settled_at: txn.settledAt })} className="btn-secondary" style={{ padding: '4px 10px', fontSize: '0.75rem', marginRight: '8px' }}>{t.receipt.show}</button>
                                {txn.status === 'REFUNDED' ? <span style={{ color: 'var(--accent-error)', fontSize: '0.8rem' }}>{t.accounts.refunded}</span> : 
                                <button onClick={() => handleRefund(txn.id)} disabled={!can('SETTLE_ORDER')} className="btn-secondary" style={{ padding: '4px 10px', fontSize: '0.75rem', opacity: can('SETTLE_ORDER') ? 1 : 0.5, border: '1px solid rgba(255, 68, 68, 0.3)', color: 'var(--accent-error)' }}>{t.accounts.void}</button>}
                              </td>
                            </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

            {/* Ponytail: Staff vs Cashier split view for Accounts */}
            {['CASHIER', 'MANAGER', 'ADMIN', 'OWNER'].includes(session?.role?.toUpperCase()) && !soloCounter && !selectedStaffForOrders ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '20px' }}>
                {Array.from(new Set(accounts.map(a => a.server))).map(staffName => {
                  const staffOrders = accounts.filter(a => a.server === staffName);
                  const total = staffOrders.reduce((s, a) => s + a.total, 0);
                  return (
                    <button type="button" key={staffName} onClick={() => setSelectedStaffForOrders(staffName)} className="glass-box" style={{ textAlign: 'left', color: 'inherit', font: 'inherit', cursor: 'pointer', padding: '24px', borderTop: '4px solid var(--primary)', transition: 'transform 0.1s' }} onMouseDown={e => e.currentTarget.style.transform = 'scale(0.97)'} onMouseUp={e => e.currentTarget.style.transform = 'scale(1)'}>
                      <span style={{ display: 'block', fontSize: '1.4rem', fontWeight: 700, marginBottom: '4px' }}>{staffName}</span>
                      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ background: 'var(--glass-overlay)', padding: '4px 10px', borderRadius: 0, fontSize: '0.85rem' }}>{format(t.accounts.activeOrders, { count: staffOrders.length })}</span>
                        <strong style={{ color: 'var(--accent-success)', fontSize: '1.2rem' }}>{money(total)}</strong>
                      </span>
                    </button>
                  );
                })}
                {accounts.length === 0 && <div style={{ gridColumn: '1 / -1', padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>{t.accounts.noFloorOrders}</div>}
              </div>
            ) : (
              <>
                {['CASHIER', 'MANAGER', 'ADMIN', 'OWNER'].includes(session?.role?.toUpperCase()) && selectedStaffForOrders && (
                  <button onClick={() => setSelectedStaffForOrders(null)} className="btn-secondary" style={{ marginBottom: '24px', padding: '8px 16px' }}>{t.accounts.back}</button>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))', gap: '26px' }}>
                  {visibleAccounts.map((acc) => (
                    <div key={acc.id} className="glass-box" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', borderTop: acc.status === 'READY_TO_PAY' ? '4px solid var(--accent-success)' : '4px solid var(--primary)' }}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                          <span style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-main)', padding: '4px 12px', background: 'var(--border-glass)', borderRadius: 0, fontFamily: 'var(--font-mono)' }}>
                            {shownName(acc.table, t) || acc.id}
                          </span>
                          <span style={{ fontSize: '0.8rem', fontWeight: 800, color: acc.status === 'READY_TO_PAY' ? 'var(--accent-success)' : 'var(--primary)' }}>
                            {acc.created_at ? new Date(acc.created_at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) : ''}
                          </span>
                        </div>

                        <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '16px' }}>
                          {t.accounts.assigned}: <strong style={{ color: 'var(--text-main)' }}>{acc.server}</strong>
                        </div>

                        <div style={{ background: 'var(--bg-input)', padding: '14px', borderRadius: 0, marginBottom: '20px' }}>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700, display: 'block', marginBottom: '8px' }}>{t.accounts.lineItems}</span>
                          <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.92rem', color: 'var(--text-main)' }}>
                            {acc.items.map((i, idx) => (
                              <li key={idx} style={{ padding: '6px 10px', borderRadius: 0, background: 'var(--glass-overlay)', transition: 'background 0.2s', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ flex: 1 }}>{i}</span>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                  <button type="button" aria-label={`${t.accounts.note}: ${i}`} onClick={() => setActiveDesktopMod({ accId: acc.id, itemIdx: idx, itemName: i })} style={{ cursor: 'pointer', minHeight: '32px', fontSize: '0.75rem', color: 'var(--accent-success)', fontWeight: 800, padding: '4px 10px', background: 'rgba(0,255,102,0.1)', border: 'none', borderRadius: '4px' }}>{t.accounts.note}</button>
                                  <button type="button" aria-label={format(t.accounts.removeItem, { item: i })} onClick={(e) => {
                                    e.stopPropagation();
                                    if (!session?.offline && acc.lines?.length) return removeCloudLine(acc, idx);
                                    if (!session?.offline) return notify(t.alerts.noCloudRemove);
                                    const updatedItems = acc.items.filter((_, index) => index !== idx);
                                    updateLocalOrder(acc.id, updatedItems, acc.total);
                                    setAccounts(accounts.map(a => a.id === acc.id ? { ...a, items: updatedItems } : a));
                                  }} style={{ cursor: 'pointer', minWidth: '32px', minHeight: '32px', fontSize: '0.75rem', color: 'var(--accent-error)', fontWeight: 800, padding: '4px 10px', background: 'transparent', border: '1px solid currentColor', borderRadius: 0 }}><span aria-hidden="true">X</span></button>
                                </div>
                              </li>
                            ))}
                          </ul>
                          {session?.offline && <button onClick={() => handleAdjustTotal(acc.id)} className="btn-secondary" style={{ width: '100%', marginTop: '12px', fontSize: '0.8rem', padding: '8px', border: '1px dashed var(--border-glass)' }}>
                            {t.accounts.adjust}
                          </button>}
                        </div>
                      </div>

                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '20px', paddingTop: '14px', borderTop: '1px solid var(--glass-overlay-hover)' }}>
                          <span style={{ color: 'var(--text-muted)' }}>{t.accounts.due}</span>
                          <span style={{ fontSize: '2.2rem', fontWeight: 800, fontFamily: 'var(--font-mono)', color: 'var(--text-main)' }}>{money(acc.total)}</span>
                        </div>
                        {acc.discount && (
                          <div style={{ color: 'var(--accent-success)', fontSize: '0.85rem', marginTop: '-12px', marginBottom: '16px' }}>
                            {t.discount.action} -{money(acc.discount.amount)} ({acc.discount.reason})
                          </div>
                        )}

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                          <button disabled={!can('SETTLE_ORDER')} onClick={() => settleAccount(acc.id, 'CASH')} className="btn-pos" style={{ padding: '14px', fontSize: '0.95rem', background: 'var(--accent-success)', color: 'var(--on-success)', opacity: can('SETTLE_ORDER') ? 1 : 0.5 }}>
                            {t.accounts.cash}
                          </button>
                          <button disabled={!can('SETTLE_ORDER')} onClick={() => settleAccount(acc.id, 'CARD')} className="btn-pos" style={{ padding: '14px', fontSize: '0.95rem', opacity: can('SETTLE_ORDER') ? 1 : 0.5 }}>
                            {t.accounts.card}
                          </button>
                        </div>
                        <button disabled={!can('TRANSFER_ORDER')} onClick={() => transferAccount(acc.id)} className="btn-secondary" style={{ width: '100%', marginTop: '10px', fontSize: '0.8rem', padding: '10px', opacity: can('TRANSFER_ORDER') ? 1 : 0.5 }}>
                          <ArrowLeftRight size={14} /> {t.accounts.transfer}
                        </button>
                        {session?.token && can('SETTLE_ORDER') && (
                          <button onClick={() => setSplitting(acc)} className="btn-secondary" style={{ width: '100%', marginTop: '10px', fontSize: '0.8rem', padding: '10px' }}>
                            {t.split.action}
                          </button>
                        )}
                        {session?.token && can('REVERSE_ORDER') && (
                          <button onClick={() => setDiscounting(acc)} className="btn-secondary" style={{ width: '100%', marginTop: '10px', fontSize: '0.8rem', padding: '10px' }}>
                            {t.discount.action}
                          </button>
                        )}
                        {session?.token && can('REVERSE_ORDER') && (
                          <button onClick={() => voidAccount(acc.id)} className="btn-secondary" style={{ width: '100%', marginTop: '10px', fontSize: '0.8rem', padding: '10px', color: 'var(--accent-error)' }}>
                            {t.accounts.voidOrder}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {(visibleAccounts.length === 0) && (
                    <div style={{ gridColumn: '1 / -1', padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>{t.accounts.noOwnOrders}</div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'menu' && session?.offline && ['ADMIN', 'OWNER'].includes(session?.role) && (
          <div className="glass-box" style={{ maxWidth: '900px', margin: '0 auto', padding: '36px' }}>
            <h1 style={{ marginBottom: '8px' }}>{t.menuSetup.title}</h1>
            <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>{t.menuSetup.body}</p>
            <div style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
              <button onClick={() => setIsIngredient(false)} className={!isIngredient ? 'btn-pos' : 'btn-secondary'} style={{ flex: 1, padding: '10px' }}>{t.menuSetup.item}</button>
              <button onClick={() => setIsIngredient(true)} className={isIngredient ? 'btn-pos' : 'btn-secondary'} style={{ flex: 1, padding: '10px' }}>{t.menuSetup.ingredient}</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: '10px', marginBottom: '24px' }}>
              <input value={menuName} onChange={event => setMenuName(event.target.value)} placeholder={isIngredient ? t.menuSetup.ingredientName : t.menuSetup.itemName} aria-label={isIngredient ? t.menuSetup.ingredientName : t.menuSetup.itemName} style={menuInputStyle} />
              <input value={menuCategory} onChange={event => setMenuCategory(event.target.value)} placeholder={t.menuSetup.category} aria-label={t.menuSetup.category} style={menuInputStyle} />
              <input type="number" min="0" step="0.01" value={menuPrice} onChange={event => setMenuPrice(event.target.value)} placeholder={isIngredient ? t.menuSetup.cost : t.menuSetup.price} aria-label={isIngredient ? t.menuSetup.cost : t.menuSetup.price} style={menuInputStyle} />
              <button onClick={() => {
                try {
                  // ponytail: minimal type forwarding
                  setMenuItems(addLocalMenuItem(menuName, menuCategory, Number(menuPrice) || 0, isIngredient ? 'INGREDIENT' : 'ITEM'));
                  setMenuName('');
                  setMenuPrice('');
                  setConnectionError(null);
                } catch (error) {
                  setConnectionError(error.message);
                }
              }} className="btn-pos" style={{ padding: '12px 18px' }}>{isIngredient ? t.menuSetup.addIngredient : t.menuSetup.addItem}</button>
            </div>
            {menuItems.length === 0 ? (
              <div style={{ padding: '32px', textAlign: 'center', border: '1px dashed var(--border-glass)', borderRadius: 0, color: 'var(--text-muted)' }}>
                {t.menuSetup.empty}
              </div>
            ) : menuItems.map(item => (
              <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px', borderBottom: '1px solid var(--border-glass)' }}>
                <span><strong>{item.name}</strong> · {item.category} · {money(Number(item.price))} {item.type === 'INGREDIENT' && <span style={{color: 'var(--accent-warning)'}}>{t.menuSetup.ingredientTag}</span>}</span>
                <button onClick={() => setMenuItems(removeLocalMenuItem(item.id))} className="btn-secondary">{t.menuSetup.remove}</button>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: EL CORTE DE CAJA (Z-REPORT) */}
        {activeTab === 'zreport' && (
          <div style={{ maxWidth: '960px', margin: '0 auto' }}>
            <div style={{ textAlign: 'center', marginBottom: '40px' }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--accent-success)', fontWeight: 800, textTransform: 'uppercase', background: 'rgba(0, 255, 102, 0.15)', padding: '4px 14px', borderRadius: 0, display: 'inline-block', marginBottom: '14px' }}>
                {t.zreport.badge}
              </span>
              <h1 style={{ fontSize: '3rem', marginBottom: '12px' }}>{t.zreport.title}</h1>
              <p style={{ color: 'var(--text-muted)', fontSize: '1.1rem', maxWidth: '680px', margin: '0 auto' }}>
                {t.zreport.body}
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '26px', marginBottom: '40px' }}>
              <div className="glass-box" style={{ borderTop: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <h3 style={{ fontSize: '1.5rem', marginBottom: '12px' }}>{t.zreport.generalTitle}</h3>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', marginBottom: '24px', lineHeight: 1.5 }}>
                    {t.zreport.generalBody}
                  </p>
                </div>
                <button disabled={!can('GENERAL_CASHOUT')} onClick={() => executeCorte('GENERAL')} className="btn-pos" style={{ width: '100%', padding: '14px', fontSize: '1.05rem', opacity: can('GENERAL_CASHOUT') ? 1 : 0.5 }}>
                  {can('GENERAL_CASHOUT') ? t.zreport.generalRun : session?.plan === 'ENTERPRISE' ? t.zreport.generalLockedRole : t.zreport.generalLockedPlan}
                </button>
              </div>

              <div className="glass-box" style={{ borderTop: '4px solid var(--accent-success)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <h3 style={{ fontSize: '1.5rem', marginBottom: '12px' }}>{t.zreport.individualTitle}</h3>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', marginBottom: '24px', lineHeight: 1.5 }}>
                    {t.zreport.individualBody}
                  </p>
                </div>
                <button disabled={!can('INDIVIDUAL_CASHOUT')} onClick={() => executeCorte('INDIVIDUAL')} className="btn-pos" style={{ width: '100%', padding: '14px', fontSize: '1.05rem', background: 'var(--accent-success)', color: 'var(--on-success)' }}>
                  {t.zreport.individualRun}
                </button>
              </div>
            </div>

            {/* Generated Ticket output */}
            {lastZReport && (
              <div className="glass-box print-area" style={{ border: '2px solid var(--accent-success)', background: 'var(--bg-card)', padding: '36px', animation: 'fadeIn 0.4s' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px dashed var(--border-glass)', paddingBottom: '18px', marginBottom: '22px' }}>
                  <div>
                    <span style={{ color: 'var(--accent-success)', fontWeight: 800, fontSize: '0.85rem', display: 'block' }}>{format(t.zreport.ticket, { id: lastZReport.id })}</span>
                    <h3 style={{ fontSize: '1.8rem' }}>{lastZReport.type}</h3>
                  </div>
                  <button onClick={handlePrintTicket} className="btn-secondary no-print" style={{ padding: '8px 16px', fontSize: '0.85rem', background: 'var(--accent-success)', color: 'var(--on-success)', fontWeight: 800 }}>
                    <Printer size={16} /> {t.zreport.print}
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '24px' }}>
                  <div style={{ background: 'var(--bg-input)', padding: '16px', borderRadius: 0 }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', display: 'block', textTransform: 'uppercase' }}>{t.zreport.gross}</span>
                    <strong style={{ fontSize: '1.5rem', color: 'var(--text-main)' }}>{lastZReport.gross_sales}</strong>
                  </div>
                  <div style={{ background: 'var(--bg-input)', padding: '16px', borderRadius: 0 }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', display: 'block', textTransform: 'uppercase' }}>{t.zreport.cash}</span>
                    <strong style={{ fontSize: '1.5rem', color: 'var(--accent-success)' }}>{lastZReport.cash_collected}</strong>
                  </div>
                  <div style={{ background: 'var(--bg-input)', padding: '16px', borderRadius: 0 }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', display: 'block', textTransform: 'uppercase' }}>{t.zreport.card}</span>
                    <strong style={{ fontSize: '1.5rem', color: 'var(--text-main)' }}>{lastZReport.card_settled}</strong>
                  </div>
                  {lastZReport.tips && (
                    <div style={{ background: 'var(--bg-input)', padding: '16px', borderRadius: 0 }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', display: 'block', textTransform: 'uppercase' }}>{t.zreport.discounts}</span>
                      <strong style={{ fontSize: '1.5rem', color: 'var(--text-main)' }}>{lastZReport.discounts}</strong>
                    </div>
                  )}
                  {lastZReport.tips && (
                    <div style={{ background: 'var(--bg-input)', padding: '16px', borderRadius: 0 }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', display: 'block', textTransform: 'uppercase' }}>{t.zreport.tips}</span>
                      <strong style={{ fontSize: '1.5rem', color: 'var(--text-main)' }}>{lastZReport.tips}</strong>
                    </div>
                  )}
                </div>

                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', padding: '12px', background: 'var(--glass-overlay)', borderRadius: 0 }}>
                  <span>{t.zreport.timestamp}: <strong>{lastZReport.time}</strong></span>
                  <span style={{ color: 'var(--accent-success)', fontWeight: 700 }}>● {lastZReport.status}</span>
                </div>
              </div>
            )}

          </div>
        )}

      </main>

      <footer style={{ borderTop: '1px solid var(--border-glass)', padding: '20px 24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8rem', backgroundColor: 'var(--bg-dark)' }}>
        {t.header.footer}
      </footer>

      {discounting && (
        <DiscountDialog
          order={discounting}
          onClose={() => setDiscounting(null)}
          onApply={async (discount) => {
            const { order } = await discountCloudOrder(session.token, discounting.id, discount);
            setAccounts(current => current.map(account => account.id === order.id ? { ...account, ...order } : account));
            setDiscounting(null);
          }}
        />
      )}
      {transferring && <TransferDialog order={transferring.order} names={transferring.names} onPick={name => completeTransfer(transferring.order, name)} onClose={() => setTransferring(null)} />}
      {splitting && <SplitPaymentDialog title={splitting.table} total={splitting.total} onPay={payments => paySplitAccount(splitting, payments)} onClose={() => setSplitting(null)} />}
      {receipt && <Receipt order={receipt} settings={session?.offline ? { business_name: getLocalBusinessName() } : session?.settings} onClose={() => setReceipt(null)} />}

      {activeDesktopMod && (
        <DesktopModifierModal 
          item={{ name: activeDesktopMod.itemName }} 
          onClose={() => setActiveDesktopMod(null)} 
          onConfirm={(label, note) => saveNote(activeDesktopMod, label, note)}
        />
      )}
      {shiftModalOpen && (
        <Dialog onClose={() => { setShiftModalOpen(false); setShiftError(''); }} aria-labelledby="shift-title" className="glass-panel" style={{ width: '420px', padding: '32px' }}>
            <h2 id="shift-title" style={{ marginBottom: '8px' }}>{localShift ? t.shift.active : t.shift.start}</h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '18px' }}>
              {localShift ? format(t.shift.started, { time: new Date(localShift.openedAt).toLocaleString(lang) }) : t.shift.enterPin}
            </p>
            {!localShift && <input autoFocus type="password" inputMode="numeric" value={shiftPin} onChange={async event => {
                const newPin = event.target.value.replace(/\D/g, '').slice(0, 4);
                setShiftPin(newPin);
                if (newPin.length === 4) {
                  try {
                    const next = await startLocalShift(newPin);
                    setLocalShift(next);
                    setShiftModalOpen(false);
                    setShiftPin('');
                    setShiftError('');
                  } catch (error) {
                    setShiftError(error.message);
                    setShiftPin('');
                  }
                }
              }} onKeyDown={async event => {
              if (event.key !== 'Enter') return;
              try {
                const next = await startLocalShift(shiftPin);
                setLocalShift(next);
                setShiftModalOpen(false);
                setShiftPin('');
                setShiftError('');
              } catch (error) {
                setShiftError(error.message);
              }
            }} placeholder={t.shift.pin} aria-label={t.shift.pin} style={{ width: '100%', padding: '14px', borderRadius: 0, border: '1px solid var(--border-glass)', background: 'var(--bg-input)', color: 'var(--text-main)', marginBottom: '12px' }} />}
            {shiftError && <p style={{ color: 'var(--accent-error)', marginBottom: '12px' }}>{shiftError}</p>}
            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={() => { setShiftModalOpen(false); setShiftError(''); }} className="btn-secondary" style={{ flex: 1, padding: '12px' }}>{t.shift.close}</button>
              {!localShift && <button onClick={async () => {
                try {
                  const next = await startLocalShift(shiftPin);
                  setLocalShift(next);
                  setShiftModalOpen(false);
                  setShiftPin('');
                  setShiftError('');
                } catch (error) {
                  setShiftError(error.message);
                }
              }} className="btn-pos" style={{ flex: 2, padding: '12px' }}>{t.shift.startButton}</button>}
            </div>
        </Dialog>
      )}
      <SetupWizard session={session} onCatalogChange={setMenuItems} />
    </div>
  );
}
