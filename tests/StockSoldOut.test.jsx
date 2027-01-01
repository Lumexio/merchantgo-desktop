import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RegisterView from '../src/RegisterView.jsx';
import { UIHost } from '../src/components/ui/index.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// stock_servings comes from StockMachine through the menu list: null when it tracks nothing for the item.
const burger = { id: 'm1', name: 'Burger', category: 'Food', price: 10, stock_servings: 1 };
const fries = { id: 'm2', name: 'Fries', category: 'Food', price: 4, stock_servings: 0 };
const water = { id: 'm3', name: 'Water', category: 'Drinks', price: 2, stock_servings: null };
const button = (view, text) => [...view.querySelectorAll('button')].find(b => b.textContent.includes(text));
const tile = (view, name) => [...view.querySelectorAll('.ui-card-button')].find(b => b.textContent.startsWith(name));

async function render() {
  const view = document.createElement('div');
  document.body.appendChild(view);
  await act(async () => {
    createRoot(view).render(<><RegisterView menuItems={[burger, fries, water]} session={{ token: 't' }} onSettle={vi.fn()} /><UIHost /></>);
  });
  return view;
}

describe('StockMachine stock at the register', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.setItem('merchantgo.lang', 'en');
  });

  it('marks sold-out items and shows what the stock still covers', async () => {
    const view = await render();
    expect(tile(view, 'Fries').querySelector('[data-test="sold-out"]').textContent).toBe('Sold out');
    expect(tile(view, 'Burger').querySelector('[data-test="servings-left"]').textContent).toBe('1 left');
    expect(tile(view, 'Water').querySelector('[data-test="servings-left"], [data-test="sold-out"]')).toBeNull();
  });

  it('asks before selling past the stock, and adds only when the cashier says so', async () => {
    const view = await render();
    await act(async () => { tile(view, 'Water').click(); }); // untracked: no question
    await act(async () => { tile(view, 'Burger').click(); }); // the last one: no question
    expect(document.body.textContent).not.toContain('Sell it anyway?');
    expect(view.textContent).toContain('1x Burger');

    await act(async () => { tile(view, 'Burger').click(); }); // a second would go past the stock
    expect(document.body.textContent).toContain('StockMachine has no stock left for Burger. Sell it anyway?');
    await act(async () => { button(document.body, 'Cancel').click(); });
    expect(view.textContent).toContain('1x Burger');

    await act(async () => { tile(view, 'Fries').click(); });
    await act(async () => { button(document.body, 'Sell anyway').click(); });
    expect(view.textContent).toContain('1x Fries');
  });
});
