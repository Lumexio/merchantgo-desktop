import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RegisterView from '../src/RegisterView.jsx';
import { expressOrderPayload } from '../src/api/kdsService.js';
import { money } from '../src/money.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const latte = {
  id: 'm1', name: 'Latte', category: 'Coffee', price: 3,
  option_groups: [
    { name: 'Size', required: true, multiple: false, options: [{ name: 'Small', price: 0 }, { name: 'Large', price: 1 }] },
    { name: 'Extras', required: false, multiple: true, options: [{ name: 'Oat milk', price: 0.5 }, { name: 'Extra shot', price: 0.75 }] },
  ],
};
const button = (view, text) => [...view.querySelectorAll('button')].find(b => b.textContent.includes(text));
const choice = (view, name) => [...view.querySelectorAll('label')].find(label => label.textContent.startsWith(name)).querySelector('input');

describe('menu add-ons at the register', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.setItem('merchantgo.lang', 'en');
  });

  it('asks for required add-ons, prices the line with them and sends the picks for server pricing', async () => {
    const onSettle = vi.fn();
    const view = document.createElement('div');
    document.body.appendChild(view);
    await act(async () => { createRoot(view).render(<RegisterView menuItems={[latte]} session={{ token: 't' }} onSettle={onSettle} />); });
    await act(async () => { [...view.querySelectorAll('button')].filter(tile => tile.textContent === `LatteCoffee${money(3)}`).at(-1).click(); });

    expect(view.querySelector('[role="dialog"]')).not.toBeNull();
    expect(button(view, 'Add to order').disabled).toBe(true);
    await act(async () => { choice(view, 'Large').click(); });
    await act(async () => { choice(view, 'Oat milk').click(); });
    expect(view.querySelector('[role="dialog"]').textContent).toContain(money(4.5));
    await act(async () => { button(view, 'Add to order').click(); });

    expect(view.textContent).toContain(`1x Latte (Large, Oat milk)${money(4.5)}`);
    await act(async () => { button(view, 'Record card payment').click(); });
    const [{ items }] = onSettle.mock.calls[0];
    expect(expressOrderPayload(items, 4.5).lines).toEqual([{ menu_item_id: 'm1', qty: 1, options: [{ group: 'Size', option: 'Large' }, { group: 'Extras', option: 'Oat milk' }] }]);
    expect(expressOrderPayload(items, 4.5).items).toEqual(['Latte (Large, Oat milk) x1']);
  });

  it('adds items without add-ons straight to the cart', async () => {
    const view = document.createElement('div');
    document.body.appendChild(view);
    const tea = { id: 'm2', name: 'Tea', category: 'Tea', price: 2 };
    await act(async () => { createRoot(view).render(<RegisterView menuItems={[tea]} session={{}} onSettle={vi.fn()} />); });
    await act(async () => { [...view.querySelectorAll('button')].filter(tile => tile.textContent === `TeaTea${money(2)}`).at(-1).click(); });
    expect(view.querySelector('[role="dialog"]')).toBeNull();
    expect(view.textContent).toContain('1x Tea');
  });
});
