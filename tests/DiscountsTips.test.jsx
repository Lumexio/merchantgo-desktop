import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RegisterView from '../src/RegisterView.jsx';
import DiscountDialog from '../src/components/DiscountDialog.jsx';
import Receipt from '../src/components/Receipt.jsx';
import { discountCloudOrder, settleCloudOrder } from '../src/api/kdsService.js';
import { money } from '../src/money.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function render(element) {
  const view = document.createElement('div');
  document.body.appendChild(view);
  await act(async () => { createRoot(view).render(element); });
  return view;
}
const button = (view, text) => [...view.querySelectorAll('button')].find(b => b.textContent.includes(text));
const change = (element, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
};
const latte = [{ id: 'm1', name: 'Latte', category: 'Coffee', price: 20 }];

describe('tips and discounts', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.setItem('merchantgo.lang', 'en');
  });

  it('takes an optional tip at the cloud register and charges it apart from the sale', async () => {
    const onSettle = vi.fn();
    const view = await render(<RegisterView menuItems={latte} session={{ token: 't' }} onSettle={onSettle} />);
    await act(async () => { [...view.querySelectorAll('button')].filter(tile => tile.textContent === `LatteCoffee${money(20)}`).at(-1).click(); });
    await act(async () => { button(view, '15%').click(); });
    expect(view.textContent).toContain(`Total with tip:${money(23)}`);
    await act(async () => { button(view, 'Record card payment').click(); });
    expect(onSettle).toHaveBeenCalledWith(expect.objectContaining({ method: 'CARD', total: 20, tip: 3 }));
  });

  it('offers no tip on an offline register, where the server cannot record it', async () => {
    const view = await render(<RegisterView menuItems={latte} session={{ offline: true }} onSettle={vi.fn()} />);
    expect(button(view, '15%')).toBeUndefined();
  });

  it('sends the tip and the discount to the server', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ order: {} }) });
    global.fetch = fetchMock;
    await settleCloudOrder('t', 'ord-1', 'CASH', 2.5);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ orderId: 'ord-1', paymentMethod: 'CASH', tip: 2.5 });
    await settleCloudOrder('t', 'ord-2', 'CASH');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ orderId: 'ord-2', paymentMethod: 'CASH' });
    await discountCloudOrder('t', 'ord-3', { type: 'AMOUNT', value: 5, reason: 'Cold' });
    expect(fetchMock.mock.calls[2][0]).toMatch(/\/orders\/ord-3\/discount$/);
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ type: 'AMOUNT', value: 5, reason: 'Cold' });
  });

  it('asks for a reason before applying a discount', async () => {
    const onApply = vi.fn().mockResolvedValue();
    const view = await render(<DiscountDialog order={{ id: 'ord-1', table: 'T4' }} onApply={onApply} onClose={vi.fn()} />);
    expect(button(view, 'Apply discount').disabled).toBe(true);
    await act(async () => {
      view.querySelector('input[value="AMOUNT"]').click();
      change(view.querySelector('input[type="number"]'), '5');
      change(view.querySelector('input[maxlength="200"]'), 'Cold food');
    });
    await act(async () => { button(view, 'Apply discount').click(); });
    expect(onApply).toHaveBeenCalledWith({ type: 'AMOUNT', value: 5, reason: 'Cold food' });
  });

  it('prints the discount, the tip and the total paid on the receipt', async () => {
    const order = { id: 'ord-abc123', items: ['Latte x2'], total: 36, tip: 4, discount: { amount: 4, reason: 'Regular' }, payment_method: 'CARD' };
    const view = await render(<Receipt order={order} settings={{}} onClose={vi.fn()} />);
    const receipt = view.querySelector('.print-area').textContent;
    expect(receipt).toContain(`Discount (Regular)-${money(4)}`);
    expect(receipt).toContain(`Tip${money(4)}`);
    expect(receipt).toContain(`Total paid${money(40)}`);
  });
});
