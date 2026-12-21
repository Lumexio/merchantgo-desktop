import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { readFileSync, readdirSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import App from '../src/App.jsx';
import RegisterView from '../src/RegisterView.jsx';
import { I18nProvider } from '../src/i18n.jsx';
import { UIHost } from '../src/components/ui/index.jsx';
import { authenticatePin, fetchActiveOrders } from '../src/api/kdsService.js';

vi.mock('../src/api/kdsService.js', async (actual) => ({
  ...(await actual()),
  authenticatePin: vi.fn(),
  fetchActiveOrders: vi.fn(),
  flushDesktopQueue: vi.fn().mockResolvedValue(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function render(element) {
  const view = document.createElement('div');
  document.body.appendChild(view);
  await act(async () => { createRoot(view).render(element); });
  return view;
}
const type = (input, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
// The start screen's fields carry visible labels (shared <Field>).
const byLabel = text => document.getElementById([...document.querySelectorAll('label')].find(label => label.textContent === text).htmlFor);
const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.includes(text));

describe('desktop accessibility (coherence step 17)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    localStorage.setItem('merchantgo.desktop.lang', 'en');
  });

  it('rings up menu items from the keyboard: each tile is a named button', async () => {
    const onSettle = vi.fn();
    const view = await render(<RegisterView menuItems={[{ id: 'm1', name: 'Latte', category: 'Coffee', price: 3 }]} session={{ offline: true }} onSettle={onSettle} />);
    const tile = [...view.querySelectorAll('button')].find(b => b.textContent.startsWith('Latte'));
    expect(tile.type).toBe('button');
    expect(view.querySelector('h1').textContent).toBe('Register (POS)');
    await act(async () => { tile.click(); });
    expect(view.textContent).toContain('1x Latte');
  });

  it('names the note and remove controls of each order line, and keeps emoji out of labels', async () => {
    authenticatePin.mockResolvedValue({ token: 't', role: 'WAITER', name: 'Sam', plan: 'FREE', settings: { business_type: 'solo' }, entitlements: { features: ['SETTLE_ORDER'] } });
    fetchActiveOrders.mockResolvedValue([{ id: 'o1', table: 'T1', total: 3, items: ['Latte x1'], server: 'Sam', status: 'OPEN', time: 'Cloud' }]);
    await render(<I18nProvider><App /><UIHost /></I18nProvider>);
    expect(document.documentElement.lang).toBe('en');
    await act(async () => {
      type(byLabel('Station code'), 'ABC');
      type(byLabel('Staff PIN'), '1234');
    });
    await act(async () => { button('Connect Cloud Station').click(); });
    await act(async () => { button('Active Floor Accounts').click(); });
    expect(document.querySelector('button[aria-label="Remove Latte x1"]')).not.toBeNull();
    expect(document.querySelector('button[aria-label="+ NOTE: Latte x1"]')).not.toBeNull();

    for (const file of readdirSync('src/locales')) {
      expect(readFileSync(`src/locales/${file}`, 'utf8'), file).not.toMatch(/[\u{2600}-\u{27BF}\u{1F300}-\u{1FAFF}]/u);
    }
  });

  it('tells screen readers the chosen language', async () => {
    localStorage.setItem('merchantgo.desktop.lang', 'ja');
    await render(<I18nProvider><span /></I18nProvider>);
    expect(document.documentElement.lang).toBe('ja');
  });
});
