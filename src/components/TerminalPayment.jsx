import { useCallback, useEffect, useState } from 'react';
import { cancelTerminalCharge, createTerminalCharge, getTerminalCharge, listCardTerminals, mercadoPagoStatus } from '../api/kdsService.js';
import { format, useI18n } from '../i18n.jsx';
import { money } from '../money.js';
import { Button, Dialog, ask } from './ui/index.jsx';

/** The Mercado Pago Point terminal this register sends card amounts to; empty means cards are confirmed by hand. */
export const TERMINAL_KEY = 'merchantgo.terminal';
const POLL_MS = 2000;
const cents = value => Math.round(value * 100) / 100;

let open = null;

/**
 * One card payment. With a terminal chosen on this cloud register, the amount goes to the terminal and this resolves
 * once Mercado Pago approves it, with the charge the settle must carry. Otherwise the cashier confirms by hand with
 * `confirmMessage`, or, with no message, nothing is asked (as before terminals existed).
 */
export async function payByCard({ token, amount, confirmMessage }) {
  const terminalId = token ? localStorage.getItem(TERMINAL_KEY) : null;
  if (!terminalId || !open) return { ok: confirmMessage ? await ask(confirmMessage) : true };
  return new Promise(resolve => open({ token, terminalId, amount: cents(amount), resolve }));
}

// Charges the terminal approved whose sale the server has not recorded yet, per sale (an order id, or an express
// cart). Only a retry of that same sale reuses them, so another customer's sale can never be paid with them.
const unrecorded = new Map();
export const approvedCharges = saleKey => unrecorded.get(saleKey) || [];
export const keepCharges = (saleKey, charges) => (charges.length ? unrecorded.set(saleKey, charges) : unrecorded.delete(saleKey));

/**
 * One card payment for a sale: reuses a charge already approved for this sale and amount, otherwise charges the
 * terminal (or asks with `confirmMessage`). `unused` is an earlier charge for this sale that no longer fits the total.
 */
export async function payByCardFor(saleKey, { token, amount, confirmMessage }) {
  const kept = approvedCharges(saleKey);
  const match = kept.find(charge => charge.amount === cents(amount));
  // Every other kept charge is reported as unused (so it is refunded) once this card is settled on.
  if (match) {
    keepCharges(saleKey, [match]);
    return { ok: true, terminalChargeId: match.id, unused: kept.filter(charge => charge !== match) };
  }
  const paid = await payByCard({ token, amount, confirmMessage });
  if (!paid.ok) return { ...paid, unused: [] };
  keepCharges(saleKey, paid.terminalChargeId ? [{ id: paid.terminalChargeId, amount: cents(amount) }] : []);
  return { ...paid, unused: kept };
}

/**
 * The card parts of a split, charged on the terminal one after another. Returns the parts carrying their charges, or
 * `payments: null` when the cashier gives up part way. `charges` lists every approved card either way: until a sale
 * records them they need a refund, so pass them back as `approved` on a retry and a part of the same amount reuses one.
 */
export async function payCardParts({ token, payments, confirmMessage, approved = [] }) {
  const card = payments.filter(part => part.method === 'CARD');
  // Earlier approvals stay in `charges` on every path: they still need a sale or a refund.
  if (!card.length) return { payments, charges: approved };
  if (!token || !localStorage.getItem(TERMINAL_KEY)) {
    if (!confirmMessage) return { payments, charges: approved };
    const total = card.reduce((sum, part) => sum + part.amount + (part.tip || 0), 0);
    return { payments: (await ask(confirmMessage(total))) ? payments : null, charges: approved };
  }
  const unused = [...approved];
  const charges = [];
  const result = [];
  for (const part of payments) {
    if (part.method !== 'CARD') { result.push(part); continue; }
    const amount = cents(part.amount + (part.tip || 0));
    const reuse = unused.findIndex(charge => charge.amount === amount);
    const charge = reuse >= 0 ? unused.splice(reuse, 1)[0] : await payByCard({ token, amount }).then(paid => (paid.ok && paid.terminalChargeId ? { id: paid.terminalChargeId, amount } : null));
    if (!charge) return { payments: null, charges: [...charges, ...unused] };
    charges.push(charge);
    result.push({ ...part, terminal_charge_id: charge.id });
  }
  return { payments: result, charges: [...charges, ...unused] };
}

/** Mounted once next to the UI host: shows the terminal while a customer pays. */
export function TerminalPaymentHost() {
  const { t } = useI18n();
  const [job, setJob] = useState(null);
  useEffect(() => {
    open = next => setJob({ ...next, key: Date.now() });
    return () => { open = null; };
  }, []);
  if (!job) return null;
  return <TerminalDialog key={job.key} job={job} t={t} onDone={result => { setJob(null); job.resolve(result); }} />;
}

function TerminalDialog({ job, t, onDone }) {
  const m = t.terminal;
  const [charge, setCharge] = useState(null);
  const [phase, setPhase] = useState('sending'); // sending | waiting | cancelling | failed
  const [problem, setProblem] = useState('');

  const start = useCallback(async () => {
    setPhase('sending'); setProblem(''); setCharge(null);
    try {
      const { charge: created } = await createTerminalCharge(job.token, job.terminalId, job.amount);
      setCharge(created);
      setPhase('waiting');
    } catch (error) {
      setPhase('failed'); setProblem(error.message);
    }
  }, [job]);

  useEffect(() => { start(); }, [start]);

  // Ask the server (which asks Mercado Pago) until the terminal has an answer; a dropped request is retried.
  useEffect(() => {
    if (!charge || charge.status !== 'PENDING') return undefined;
    const timer = setInterval(() => {
      getTerminalCharge(job.token, charge.id).then(({ charge: next }) => setCharge(next)).catch(() => {});
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [charge, job.token]);

  useEffect(() => {
    if (!charge || charge.status === 'PENDING') return;
    if (charge.status === 'APPROVED') onDone({ ok: true, terminalChargeId: charge.id });
    else if (charge.status === 'CANCELED' && phase === 'cancelling') onDone({ ok: false });
    else {
      setPhase('failed');
      setProblem(charge.status === 'EXPIRED' ? m.expired : charge.status === 'CANCELED' ? m.canceled : m.declined);
    }
  }, [charge]); // eslint-disable-line react-hooks/exhaustive-deps -- reacts to the terminal's answer only

  const cancel = async () => {
    if (!charge || charge.status !== 'PENDING') return onDone({ ok: false });
    setPhase('cancelling');
    try {
      const { charge: next } = await cancelTerminalCharge(job.token, charge.id);
      setCharge(next); // still PENDING while the customer holds the terminal: the next answer closes it
    } catch (error) {
      setPhase('waiting'); setProblem(error.message);
    }
  };

  const status = { sending: m.sending, waiting: m.waiting, cancelling: m.cancelling, failed: problem }[phase];
  return (
    <Dialog onClose={cancel} aria-labelledby="terminal-title" aria-describedby="terminal-status">
      <h2 id="terminal-title" className="ui-dialog-message">{format(m.charging, { amount: money(job.amount) })}</h2>
      <p id="terminal-status" role={phase === 'failed' ? 'alert' : 'status'}>{status}</p>
      {phase !== 'failed' && problem && <p role="alert">{problem}</p>}
      <div className="ui-dialog-actions">
        {phase === 'failed'
          ? (
            <>
              <Button variant="secondary" onClick={() => onDone({ ok: false })}>{m.cancel}</Button>
              <Button onClick={start} data-autofocus="">{m.retry}</Button>
            </>
          )
          : <Button variant="secondary" onClick={cancel} disabled={phase === 'cancelling'} data-autofocus="">{m.cancel}</Button>}
      </div>
    </Dialog>
  );
}

/** Which terminal this register uses; shown only when the restaurant connected Mercado Pago and has a terminal ready. */
export function TerminalPicker({ token }) {
  const { t } = useI18n();
  const [terminals, setTerminals] = useState([]);
  const [value, setValue] = useState(() => localStorage.getItem(TERMINAL_KEY) || '');

  useEffect(() => {
    let live = true;
    mercadoPagoStatus(token)
      .then(status => (status.connected ? listCardTerminals(token) : { terminals: [] }))
      .then(result => { if (live) setTerminals(result.terminals.filter(terminal => terminal.operating_mode === 'PDV')); })
      .catch(() => {});
    return () => { live = false; };
  }, [token]);

  if (!terminals.length && !value) return null;
  const choose = id => {
    if (id) localStorage.setItem(TERMINAL_KEY, id); else localStorage.removeItem(TERMINAL_KEY);
    setValue(id);
  };
  const ids = [...new Set([...terminals.map(terminal => terminal.id), ...(value ? [value] : [])])];
  // ds-allow-hardcode:start -- same inline values as the theme and language selects beside it.
  return (
    // ds-allow-native-select: same native select as the theme and language pickers beside it
    <select
      value={value}
      onChange={event => choose(event.target.value)}
      aria-label={t.terminal.picker}
      title={t.terminal.picker}
      style={{ background: 'var(--border-glass)', color: 'var(--text-main)', padding: '8px 14px', borderRadius: 0, fontSize: '0.85rem', maxWidth: '220px' }}
    >
      <option value="">{t.terminal.byHand}</option>
      {ids.map(id => <option key={id} value={id}>{id}</option>)}
    </select>
  );
  // ds-allow-hardcode:end
}
