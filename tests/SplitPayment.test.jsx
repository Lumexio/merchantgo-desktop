import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import SplitPaymentDialog from '../src/components/SplitPaymentDialog.jsx';
import Receipt from '../src/components/Receipt.jsx';
import { settleCloudOrder } from '../src/api/kdsService.js';
import { money } from '../src/money.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function render(element) {
  const view = document.createElement('div');
  document.body.appendChild(view);
  await act(async () => { createRoot(view).render(element); });
  return view;
}
const button = (view, text) => [...view.querySelectorAll('button')].find(b => b.textContent === text);
const change = (element, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('split payments', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.setItem('merchantgo.lang', 'en');
  });

  it('only records the payments once they add up to the total, with each part\'s method and tip', async () => {
    const onPay = vi.fn().mockResolvedValue();
    const view = await render(<SplitPaymentDialog title="T5" total={23.21} onPay={onPay} onClose={vi.fn()} />);
    expect(button(view, 'Record payments').disabled).toBe(true);

    await act(async () => { button(view, 'Split evenly').click(); });
    expect(view.querySelector('input[aria-label="Amount 1"]').value).toBe('11.60');
    expect(view.querySelector('input[aria-label="Amount 2"]').value).toBe('11.61');
    expect(view.textContent).toContain(`Left to pay: ${money(0)}`);

    await act(async () => { change(view.querySelector('input[aria-label="Tip 2"]'), '2'); });
    await act(async () => { button(view, 'Record payments').click(); });
    expect(onPay).toHaveBeenCalledWith([{ method: 'CASH', amount: 11.6 }, { method: 'CARD', amount: 11.61, tip: 2 }]);
  });

  it('adds a third part and keeps the pay button off until the parts cover the total', async () => {
    const view = await render(<SplitPaymentDialog title="T5" total={30} onPay={vi.fn()} onClose={vi.fn()} />);
    await act(async () => { button(view, 'Add part').click(); });
    await act(async () => {
      change(view.querySelector('input[aria-label="Amount 1"]'), '10');
      change(view.querySelector('input[aria-label="Amount 2"]'), '10');
    });
    expect(view.textContent).toContain(`Left to pay: ${money(10)}`);
    expect(button(view, 'Record payments').disabled).toBe(true);
    await act(async () => { change(view.querySelector('input[aria-label="Amount 3"]'), '10'); });
    expect(button(view, 'Record payments').disabled).toBe(false);
  });

  it('sends the parts instead of one method', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ order: {} }) });
    global.fetch = fetchMock;
    const payments = [{ method: 'CASH', amount: 10 }, { method: 'CARD', amount: 13.2 }];
    await settleCloudOrder('t', 'ord-1', undefined, 0, payments);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ orderId: 'ord-1', payments });
  });

  it('lists each payment on the receipt', async () => {
    const order = { id: 'ord-abc123', items: ['Latte x2'], total: 23.2, tip: 2, payment_method: 'CARD', payments: [{ method: 'CASH', amount: 10 }, { method: 'CARD', amount: 13.2, tip: 2 }] };
    const receipt = (await render(<Receipt order={order} settings={{}} onClose={vi.fn()} />)).querySelector('.print-area').textContent;
    expect(receipt).toContain(`Paid by Cash${money(10)}`);
    expect(receipt).toContain(`Paid by Card${money(15.2)}`);
    expect(receipt).toContain(`Total paid${money(25.2)}`);
  });
});
