import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import BranchSwitcher from '../src/components/BranchSwitcher.jsx';
import { BRANCH_KEY, fetchActiveOrders } from '../src/api/kdsService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const owner = (plan = 'ENTERPRISE', role = 'OWNER') => ({ token: 't', role, branch_id: 'branch_root', entitlements: { limits: { branches: plan === 'ENTERPRISE' ? 25 : 1 } } });
const branches = [{ branch_id: 'branch_root', name: 'Downtown' }, { branch_id: 'b2', name: 'Uptown' }, { branch_id: 'b3', name: 'Closed', active: false }];

async function render(session, onChange = vi.fn()) {
  const view = document.createElement('div');
  document.body.appendChild(view);
  await act(async () => { createRoot(view).render(<BranchSwitcher session={session} onChange={onChange} />); });
  return view;
}

describe('location switcher', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    localStorage.setItem('merchantgo.lang', 'en');
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ branches, orders: [] }) }));
  });

  it('lets an Overlord owner pick an open location, which later requests carry', async () => {
    const onChange = vi.fn();
    const view = await render(owner(), onChange);
    const picker = view.querySelector('select');
    expect([...picker.options].map(option => option.textContent)).toEqual(['Downtown', 'Uptown']);
    expect(global.fetch.mock.calls[0][1].headers['X-MerchantGo-Branch']).toBe('');

    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(picker, 'b2');
    await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(localStorage.getItem(BRANCH_KEY)).toBe('b2');
    expect(onChange).toHaveBeenCalled();
    await fetchActiveOrders('t');
    expect(global.fetch.mock.calls.at(-1)[1].headers['X-MerchantGo-Branch']).toBe('b2');
  });

  it('forgets a location that has closed since it was picked', async () => {
    localStorage.setItem(BRANCH_KEY, 'b3');
    const onChange = vi.fn();
    await render(owner(), onChange);
    expect(localStorage.getItem(BRANCH_KEY)).toBeNull();
    expect(onChange).toHaveBeenCalled();
  });

  it('stays hidden for managers and one-location plans', async () => {
    expect((await render(owner('ENTERPRISE', 'MANAGER'))).querySelector('select')).toBeNull();
    expect((await render(owner('PRO'))).querySelector('select')).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
