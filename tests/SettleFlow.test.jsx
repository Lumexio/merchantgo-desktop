import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../src/App.jsx';
import { UIHost } from '../src/components/ui/index.jsx';
import { authenticatePin, fetchActiveOrders, settleCloudOrder } from '../src/api/kdsService.js';

// The real requests stay out: the test drives the cashier screen and checks what it sends.
vi.mock('../src/api/kdsService.js', async (actual) => ({
  ...(await actual()),
  authenticatePin: vi.fn(),
  fetchActiveOrders: vi.fn(),
  settleCloudOrder: vi.fn(),
  flushDesktopQueue: vi.fn().mockResolvedValue(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.includes(text));
const type = (input, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
// The start screen's fields carry visible labels (shared <Field>).
const byLabel = text => document.getElementById([...document.querySelectorAll('label')].find(label => label.textContent === text).htmlFor);
const order = (id, table, total) => ({ id, table, total, items: ['Latte x1'], waiter: 'Sam', server: 'Sam', status: 'OPEN', time: 'Cloud' });
const accept = async () => { await act(async () => { document.querySelector('[role="dialog"] button[type="submit"]').click(); }); };

async function openCashSettle() {
  const view = document.createElement('div');
  document.body.appendChild(view);
  await act(async () => { createRoot(view).render(<><App /><UIHost /></>); });
  await act(async () => {
    type(byLabel('Station code'), 'ABC');
    type(byLabel('Staff PIN'), '1234');
  });
  await act(async () => { button('Connect Cloud Station').click(); });
  await act(async () => { button('Active Floor Accounts').click(); });
  await act(async () => { button('Cash Settle').click(); });
}

describe('desktop cash settle through the in-app dialogs', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval'] });
    document.body.innerHTML = '';
    localStorage.clear();
    localStorage.setItem('merchantgo.lang', 'en');
    authenticatePin.mockResolvedValue({ token: 't', role: 'WAITER', name: 'Sam', plan: 'FREE', settings: { business_type: 'solo' }, entitlements: { features: ['SETTLE_ORDER'] } });
    fetchActiveOrders.mockReset().mockResolvedValue([order('o1', 'T1', 20)]);
    settleCloudOrder.mockReset().mockResolvedValue({ order: { ...order('o1', 'T1', 20), payment_method: 'CASH', tip: 2, settled_at: new Date().toISOString() } });
  });
  afterEach(() => vi.useRealTimers());

  it('sends the order, method and tip, and keeps an order that arrived while the dialog was open', async () => {
    await openCashSettle();
    // The amount question starts at the full total, so accepting it pays the whole order.
    expect(document.querySelector('[role="dialog"] input').value).toBe('20.00');
    // A waiter sends T5 while the cashier is still answering; the 10-second refresh picks it up.
    fetchActiveOrders.mockResolvedValue([order('o1', 'T1', 20), order('o5', 'T5', 8)]);
    await act(async () => { vi.advanceTimersByTime(10000); });
    await accept();
    await act(async () => { type(document.querySelector('[role="dialog"] input'), '2'); });
    await accept();

    // No split and no terminal charge for a cash payment.
    expect(settleCloudOrder).toHaveBeenCalledWith('t', 'o1', 'CASH', 2, undefined, undefined);
    expect(button('Active Floor Accounts').textContent).toContain('(1)');
    expect(document.body.textContent).toContain('T5');
  });

  it('sends nothing when the cashier cancels the amount', async () => {
    await openCashSettle();
    await act(async () => { button('Cancel').click(); });

    expect(settleCloudOrder).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('T1');
  });
});
