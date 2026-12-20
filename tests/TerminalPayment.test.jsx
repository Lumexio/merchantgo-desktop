import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { UIHost } from '../src/components/ui/index.jsx';
import { cancelTerminalCharge, createTerminalCharge, getTerminalCharge } from '../src/api/kdsService.js';

vi.mock('../src/api/kdsService.js', async (actual) => ({
  ...(await actual()),
  createTerminalCharge: vi.fn(),
  getTerminalCharge: vi.fn(),
  cancelTerminalCharge: vi.fn(),
}));
const { TERMINAL_KEY, TerminalPaymentHost, payByCard, payCardParts } = await import('../src/components/TerminalPayment.jsx');
const { settleCloudOrder } = await vi.importActual('../src/api/kdsService.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const charge = (id, status, amount = 27.5) => ({ charge: { id, status, amount, status_detail: status.toLowerCase() } });
const button = text => [...document.querySelectorAll('button')].find(b => b.textContent === text);

async function mount() {
  const view = document.createElement('div');
  document.body.appendChild(view);
  await act(async () => { createRoot(view).render(<><TerminalPaymentHost /><UIHost /></>); });
}

describe('card payments on a Mercado Pago terminal (desktop)', () => {
  beforeEach(async () => {
    document.body.innerHTML = '';
    localStorage.clear();
    localStorage.setItem('merchantgo.lang', 'en');
    vi.useFakeTimers();
    [createTerminalCharge, getTerminalCharge, cancelTerminalCharge].forEach(mock => mock.mockReset());
    await mount();
  });
  afterEach(() => vi.useRealTimers());

  it('asks the cashier by hand when this register has no terminal', async () => {
    expect(await payByCard({ token: 't', amount: 10 })).toEqual({ ok: true });
    const answer = payByCard({ token: 't', amount: 10, confirmMessage: 'Did the terminal approve it?' });
    await act(async () => {});
    expect(document.body.textContent).toContain('Did the terminal approve it?');
    await act(async () => { document.querySelector('[role="dialog"] button[type="submit"]').click(); });
    expect(await answer).toEqual({ ok: true });
    expect(createTerminalCharge).not.toHaveBeenCalled();
  });

  it('sends the amount to the terminal and resolves with the approved charge', async () => {
    localStorage.setItem(TERMINAL_KEY, 'NEWLAND_N950__A1');
    createTerminalCharge.mockResolvedValue(charge('tc_1', 'PENDING'));
    getTerminalCharge.mockResolvedValueOnce(charge('tc_1', 'PENDING')).mockResolvedValue(charge('tc_1', 'APPROVED'));
    const paid = payByCard({ token: 't', amount: 27.5 });
    await act(async () => {});
    expect(createTerminalCharge).toHaveBeenCalledWith('t', 'NEWLAND_N950__A1', 27.5);
    expect(document.body.textContent).toContain('Waiting for the customer to pay on the terminal');
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(await paid).toEqual({ ok: true, terminalChargeId: 'tc_1' });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('offers to try again after a decline, and gives up on Cancel', async () => {
    localStorage.setItem(TERMINAL_KEY, 'NEWLAND_N950__A1');
    createTerminalCharge.mockResolvedValue(charge('tc_2', 'PENDING'));
    getTerminalCharge.mockResolvedValue(charge('tc_2', 'FAILED'));
    const paid = payByCard({ token: 't', amount: 27.5 });
    await act(async () => {});
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(document.body.textContent).toContain('The terminal did not approve the card.');
    expect(button('Try again')).toBeTruthy();
    await act(async () => { button('Cancel payment').click(); });
    expect(await paid).toEqual({ ok: false });
  });

  it('cancels a payment still waiting at the terminal', async () => {
    localStorage.setItem(TERMINAL_KEY, 'NEWLAND_N950__A1');
    createTerminalCharge.mockResolvedValue(charge('tc_3', 'PENDING'));
    getTerminalCharge.mockResolvedValue(charge('tc_3', 'PENDING'));
    cancelTerminalCharge.mockResolvedValue(charge('tc_3', 'CANCELED'));
    const paid = payByCard({ token: 't', amount: 27.5 });
    await act(async () => {});
    await act(async () => { button('Cancel payment').click(); });
    expect(cancelTerminalCharge).toHaveBeenCalledWith('t', 'tc_3');
    expect(await paid).toEqual({ ok: false });
  });

  it('charges each card part of a split and returns them with their charges', async () => {
    localStorage.setItem(TERMINAL_KEY, 'NEWLAND_N950__A1');
    createTerminalCharge.mockResolvedValueOnce(charge('tc_a', 'APPROVED', 12)).mockResolvedValueOnce(charge('tc_b', 'APPROVED', 8));
    const result = await payCardParts({
      token: 't',
      payments: [{ method: 'CASH', amount: 5 }, { method: 'CARD', amount: 10, tip: 2 }, { method: 'CARD', amount: 8 }],
    });
    expect(createTerminalCharge.mock.calls.map(call => call[2])).toEqual([12, 8]);
    expect(result.payments.map(part => part.terminal_charge_id)).toEqual([undefined, 'tc_a', 'tc_b']);
  });

  it('sends the approved charge with the settle', async () => {
    vi.useRealTimers();
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ data: { order: { id: 'o1' } } }) });
    await settleCloudOrder('t', 'o1', 'CARD', 3, undefined, 'tc_1');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ orderId: 'o1', paymentMethod: 'CARD', tip: 3, terminalChargeId: 'tc_1' });
    fetch.mockRestore();
  });
});
