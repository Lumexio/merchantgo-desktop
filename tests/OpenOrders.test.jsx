import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import TransferDialog from '../src/components/TransferDialog.jsx';
import { editCloudOrder, fetchStaffNames } from '../src/api/kdsService.js';
import { addLocalStaff, createLocalAdmin, listLocalStaffNames } from '../src/localPos.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function render(element) {
  const view = document.createElement('div');
  document.body.appendChild(view);
  await act(async () => { createRoot(view).render(element); });
  return view;
}
const button = (view, text) => [...view.querySelectorAll('button')].find(b => b.textContent === text);

describe('open orders at the cashier', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    localStorage.setItem('merchantgo.lang', 'en');
  });

  it('transfers an order to a staff member the cashier picks, not a fixed station', async () => {
    const onPick = vi.fn().mockResolvedValue();
    const view = await render(<TransferDialog order={{ id: 'o1', table: 'T4', server: 'Sam' }} names={['Sam', 'Lu', 'Max']} onPick={onPick} onClose={vi.fn()} />);
    expect(view.textContent).not.toContain('Manager Station');
    expect([...view.querySelectorAll('input[type="radio"]')].map(input => input.value)).toEqual(['Lu', 'Max']);
    expect(button(view, 'Transfer').disabled).toBe(true);
    await act(async () => { view.querySelector('input[value="Lu"]').click(); });
    await act(async () => { button(view, 'Transfer').click(); });
    expect(onPick).toHaveBeenCalledWith('Lu');
  });

  it('shows the server\'s refusal and stays open', async () => {
    const view = await render(<TransferDialog order={{ id: 'o1', table: 'T4' }} names={['Lu']} onPick={vi.fn().mockRejectedValue(new Error('Choose a staff member of this restaurant'))} onClose={vi.fn()} />);
    await act(async () => { view.querySelector('input[value="Lu"]').click(); });
    await act(async () => { button(view, 'Transfer').click(); });
    expect(view.querySelector('[role="alert"]').textContent).toBe('Choose a staff member of this restaurant');
  });

  it('loads active staff names and sends edited lines to the server', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ staff: [{ name: 'Lu' }, { name: 'Old', active: false }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ order: {} }) });
    global.fetch = fetchMock;
    expect(await fetchStaffNames('t')).toEqual(['Lu']);
    await editCloudOrder('t', 'o1', [{ menu_item_id: 'm1', qty: 1 }]);
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/orders\/o1\/lines$/);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ lines: [{ menu_item_id: 'm1', qty: 1 }] });
  });

  it('offers the offline register\'s own staff', async () => {
    await createLocalAdmin('Ana', '4731', 'MULTI_STATION_BAR');
    await addLocalStaff('Lu', '5826');
    expect(listLocalStaffNames()).toEqual(['Ana', 'Lu']);
  });
});
