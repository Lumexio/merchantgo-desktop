import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import RegisterView from '../src/RegisterView.jsx';
import { money, setCurrency } from '../src/money.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const luminance = hex => {
  const [r, g, b] = hex.match(/\w\w/g).map(x => parseInt(x, 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hex = color => {
  if (!color.startsWith('#')) return color.match(/\d+/g).slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('');
  const digits = color.slice(1);
  return digits.length === 3 ? digits.replace(/./g, d => d + d) : digits;
};

describe('UI review quick fixes (desktop)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.setItem('merchantgo.lang', 'en');
    setCurrency('MXN');
  });

  it('offers cash amounts in the restaurant currency, from the total', async () => {
    const view = document.createElement('div');
    document.body.appendChild(view);
    const latte = { id: 'm1', name: 'Latte', category: 'Café', price: 65 };
    await act(async () => { createRoot(view).render(<RegisterView menuItems={[latte]} session={{ settings: { currency: 'MXN', tax_rate: 16, prices_include_tax: false } }} onSettle={vi.fn()} />); });
    await act(async () => { [...view.querySelectorAll('button')].filter(tile => tile.textContent === `LatteCafé${money(65)}`).at(-1).click(); });
    const labels = [...view.querySelectorAll('button')].map(b => b.textContent);
    expect(labels).toEqual(expect.arrayContaining([money(76), money(80), money(100)]));
    expect(labels).not.toContain('$20');

    const card = [...view.querySelectorAll('button')].find(b => b.textContent.includes('Record card payment'));
    expect(contrast(hex(card.style.color), hex(card.style.background))).toBeGreaterThanOrEqual(4.5);
  });

  it('puts readable text on the primary buttons in every theme', () => {
    const css = readFileSync('src/index.css', 'utf8'); // vitest runs from the repo root
    const value = (block, name) => block.match(new RegExp(`--${name}:\\s*#([0-9a-f]{6})`, 'i'))?.[1];
    const root = css.match(/\{[^}]*--primary:[^}]*\}/)[0];
    expect(css).toMatch(/\.btn-pos\s*\{[^}]*background:\s*var\(--action\);\s*color:\s*var\(--on-action\)/);
    expect(root).toMatch(/--action:\s*var\(--primary\)/);
    // The button takes a theme's own --action, else its --primary; text is the root's --on-action unless the theme sets its own.
    for (const [block] of css.matchAll(/\{[^}]*--primary:[^}]*\}/g)) {
      const onAction = value(block, 'on-action') || value(root, 'on-action');
      expect(contrast(onAction, value(block, 'action') || value(block, 'primary')), block.slice(0, 40)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
