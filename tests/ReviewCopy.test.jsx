import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../src/App.jsx';
import { UIHost } from '../src/components/ui/index.jsx';
import { authenticatePin, editCloudOrder, fetchActiveOrders } from '../src/api/kdsService.js';

vi.mock('../src/api/kdsService.js', async (actual) => ({
  ...(await actual()),
  authenticatePin: vi.fn(),
  fetchActiveOrders: vi.fn(),
  editCloudOrder: vi.fn(),
  flushDesktopQueue: vi.fn().mockResolvedValue(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const type = (input, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
// The start screen's fields carry visible labels (shared <Field>).
const byLabel = text => document.getElementById([...document.querySelectorAll('label')].find(label => label.textContent === text).htmlFor);
const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.includes(text));
const line = { menu_item_id: 'm1', qty: 1 };
// App polls on timers; unmounting stops them before the test environment is torn down (else React runs without window).
const roots = [];
afterEach(async () => { await act(async () => roots.splice(0).forEach(root => root.unmount())); });
const order = { id: 'o1', table: 'Express Counter', total: 3, items: ['Latte x1'], lines: [line], server: 'Sam', waiter: 'Sam', status: 'OPEN', time: 'Cloud', created_at: '2026-12-17T14:05:00Z' };

// Unmounted after each test: a root left running keeps scheduling React work after the test window is torn down.
const roots = [];
afterEach(async () => { await act(async () => { roots.splice(0).forEach(root => root.unmount()); }); });

async function signIn(session) {
  authenticatePin.mockResolvedValue({ token: 't', name: 'Sam', settings: { business_type: 'solo' }, ...session });
  const view = document.createElement('div');
  document.body.appendChild(view);
  const root = createRoot(view);
  roots.push(root);
  await act(async () => { root.render(<><App /><UIHost /></>); });
  await act(async () => {
    type(byLabel('Station code'), 'ABC');
    type(byLabel('Staff PIN'), '1234');
  });
  await act(async () => { button('Connect Cloud Station').click(); });
}

describe('desktop names and copy (UI review 15 to 22)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    localStorage.setItem('merchantgo.desktop.lang', 'en');
    fetchActiveOrders.mockResolvedValue([order]);
    editCloudOrder.mockReset().mockResolvedValue({ order: { ...order, lines: [{ ...line, note: 'no sugar' }], items: ['Latte (no sugar) x1'] } });
  });

  it('shows names instead of codes and saves a cloud note on the server', async () => {
    await signIn({ role: 'SERVER', plan: 'PRO', entitlements: { features: ['SETTLE_ORDER'] } });
    expect(document.body.textContent).toContain('Signed in as Sam (Server)');
    expect(document.body.textContent).toContain('MerchantGo Pro');
    expect(document.body.textContent).not.toContain('Tenant and branch scope');

    await act(async () => { button('Active Floor Accounts').click(); });
    expect(document.body.textContent).toContain('Counter');
    expect(document.body.textContent).not.toContain('OPEN');
    expect(button('Adjust')).toBeUndefined(); // cloud orders use Discount

    await act(async () => { document.querySelector('button[aria-label="+ NOTE: Latte x1"]').click(); });
    await act(async () => { type(document.querySelector('[role="dialog"] input'), 'no sugar'); });
    await act(async () => { button('Save').click(); });
    expect(editCloudOrder).toHaveBeenCalledWith('t', 'o1', [{ menu_item_id: 'm1', qty: 1, note: 'no sugar' }]);
    expect(document.body.textContent).toContain('Latte (no sugar) x1');
  });

  it('says which requirement the whole-location cashout is missing', async () => {
    await signIn({ role: 'MANAGER', plan: 'ENTERPRISE', entitlements: { features: ['INDIVIDUAL_CASHOUT'] } });
    await act(async () => { button('Z-Report').click(); });
    expect(document.body.textContent).toContain('Only an owner or admin can run it');
    expect(document.body.textContent).toContain('Open orders stay open.');
    expect(document.body.textContent).not.toContain('Corte');
  });
});
