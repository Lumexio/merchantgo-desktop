import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import App from '../src/App.jsx';
import { authenticatePin, settleCloudOrder } from '../src/api/kdsService.js';
import {
  createLocalAdmin,
  createLocalOrder,
  listLocalOrders,
  settleLocalOrder,
  startLocalShift,
} from '../src/localPos.js';

describe('MerchantGo Desktop Application Smoke & Core Logic', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renders the root entry point without crashing', () => {
    let html = '';
    expect(() => {
      html = renderToString(React.createElement(App));
    }).not.toThrow();

    expect(html).toContain('MerchantGo');
    expect(html).toContain('Sign In to MerchantGo');
  });

  it('settleCloudOrder correctly formats payload for express and account settlements', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { success: true } }),
    });
    global.fetch = fetchMock;

    // Express order payload
    await settleCloudOrder('test-token', {
      table: 'Express Counter',
      total: 45.0,
      items: ['Burger x1', 'Fries x1'],
    }, 'CASH');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.merchantgo.store/api/v1/orders/settle',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          paymentMethod: 'CASH',
          table: 'Express Counter',
          total: 45.0,
          items: ['Burger x1', 'Fries x1'],
        }),
      })
    );

    // Specific order ID payload
    await settleCloudOrder('test-token', 'ORD-12345', 'CARD');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.merchantgo.store/api/v1/orders/settle',
      expect.objectContaining({
        body: JSON.stringify({
          orderId: 'ORD-12345',
          paymentMethod: 'CARD',
        }),
      })
    );
  });

  it('manages local orders lifecycle in offline mode', async () => {
    await createLocalAdmin('Manager', '4731', 'SOLO_FOOD_TRUCK');
    await startLocalShift('4731');

    const order = createLocalOrder('Table 4', 25.5, ['Tacos x2']);
    expect(order.id).toBeDefined();
    expect(order.table).toBe('Table 4');
    expect(order.total).toBe(25.5);

    let openOrders = listLocalOrders();
    expect(openOrders.some(o => o.id === order.id)).toBe(true);

    settleLocalOrder(order.id, 'CASH');
    openOrders = listLocalOrders();
    expect(openOrders.some(o => o.id === order.id)).toBe(false);
  });
  it('signs staff in with the station code and PIN, and remembers the station code', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { token: 'staff.x' } }) });
    global.fetch = fetchMock;
    await authenticatePin('ABCD2345', '4731');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ stationCode: 'ABCD2345', pin: '4731' });

    localStorage.setItem('merchantgo.desktop.stationCode', 'WXYZ6789');
    const html = renderToString(React.createElement(App));
    expect(html).toContain('Station code');
    expect(html).toContain('WXYZ6789');
    expect(html).not.toContain('Open Drawer');
  });
});

describe('Phase 2 order integrity', () => {
  it('builds express sales with a fixed id and menu lines for server pricing', async () => {
    const { expressOrderPayload } = await import('../src/api/kdsService.js');
    const items = [{ id: 'burger', name: 'Burger', price: 12.5, qty: 2 }];
    const first = expressOrderPayload(items, 25);
    expect(first).toMatchObject({ table: 'Express Counter', total: 25, items: ['Burger x2'], lines: [{ menu_item_id: 'burger', qty: 2 }] });
    expect(first.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(expressOrderPayload(items, 25).id).not.toBe(first.id);
  });

  it('voids with a reason and reads server menu ids', async () => {
    const { voidCloudOrder, fetchMenuItems } = await import('../src/api/kdsService.js');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { items: [{ $id: 'm1', name: 'Tea', price: '2.5' }] } }) });
    global.fetch = fetchMock;

    await voidCloudOrder('t', 'ord 1', 'Customer left');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.merchantgo.store/api/v1/orders/ord%201/void');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ reason: 'Customer left' });

    expect(await fetchMenuItems('t')).toEqual([{ $id: 'm1', id: 'm1', name: 'Tea', price: 2.5 }]);
  });
});

describe('card payments', () => {
  it('records a card sale without calling any terminal API', async () => {
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const { default: RegisterView } = await import('../src/RegisterView.jsx');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const fetchMock = vi.fn();
    global.fetch = fetchMock;
    const onSettle = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      createRoot(container).render(React.createElement(RegisterView, {
        menuItems: [{ id: 'm1', name: 'Latte', category: 'Coffee', price: 3.5 }], session: {}, onSettle,
      }));
    });
    await act(async () => { [...container.querySelectorAll('button')].filter(tile => tile.textContent === 'LatteCoffee$3.50').at(-1).click(); });
    await act(async () => { [...container.querySelectorAll('button')].find(button => button.textContent.includes('Record card payment')).click(); });
    expect(onSettle).toHaveBeenCalledWith(expect.objectContaining({ method: 'CARD', total: 3.5 }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('adds tax on top when the restaurant\'s prices exclude it, and charges that total', async () => {
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const { default: RegisterView } = await import('../src/RegisterView.jsx');
    const { withTax } = await import('../src/money.js');
    expect(withTax(10, { tax_rate: 16, prices_include_tax: false })).toEqual({ tax: 1.6, total: 11.6 });
    expect(withTax(10, { tax_rate: 16, prices_include_tax: true })).toEqual({ tax: 0, total: 10 });
    expect(withTax(9.99, { tax_rate: 8.25, prices_include_tax: false })).toEqual({ tax: 0.82, total: 10.81 });
    expect(withTax(10, undefined)).toEqual({ tax: 0, total: 10 });

    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const onSettle = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      createRoot(container).render(React.createElement(RegisterView, {
        menuItems: [{ id: 'm1', name: 'Latte', category: 'Coffee', price: 10 }],
        session: { settings: { currency: 'USD', tax_rate: 16, prices_include_tax: false } }, onSettle,
      }));
    });
    await act(async () => { [...container.querySelectorAll('button')].filter(tile => tile.textContent.startsWith('LatteCoffee')).at(-1).click(); });
    expect(container.textContent).toContain('Tax:');
    await act(async () => { [...container.querySelectorAll('button')].find(button => button.textContent.includes('Record card payment')).click(); });
    expect(onSettle).toHaveBeenCalledWith(expect.objectContaining({ method: 'CARD', total: 11.6, tax: 1.6 }));
  });
});
