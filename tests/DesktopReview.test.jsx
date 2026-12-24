import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRequire } from 'node:module';
import { createRoot } from 'react-dom/client';
import { contentSecurityPolicy } from '../vite.config.js';
import { addLocalStaff, authenticateLocalPin, createLocalAdmin, startLocalShift } from '../src/localPos.js';
import { TERMINAL_KEY, approvedCharges, keepCharges, payByCardFor, payCardParts } from '../src/components/TerminalPayment.jsx';
import { enqueueDesktopOperation, flushDesktopQueue, readDesktopQueue } from '../src/api/kdsService.js';
import App from '../src/App.jsx';
import { UIHost } from '../src/components/ui/index.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(import.meta.url);
const CONFIG_KEY = 'merchantgo.desktop.local.config';

beforeEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  localStorage.setItem('merchantgo.lang', 'en');
});
afterEach(() => vi.restoreAllMocks());

describe('Electron main process', () => {
  // Loads public/electron.cjs against a stand-in Electron, the way the installed app starts it.
  async function start() {
    const Module = require('node:module');
    const windows = [];
    const ipc = {};
    const electron = {
      app: { isPackaged: false, whenReady: () => Promise.resolve(), on() {} },
      ipcMain: { on: (channel, handler) => { ipc[channel] = handler; } },
      BrowserWindow: class {
        constructor(options) {
          this.options = options;
          this.handlers = {};
          this.sent = [];
          this.closed = 0;
          this.webContents = {
            handlers: {},
            setWindowOpenHandler: handler => { this.openHandler = handler; },
            on: (event, handler) => { this.webContents.handlers[event] = handler; },
            send: channel => this.sent.push(channel),
          };
          windows.push(this);
        }
        on(event, handler) { this.handlers[event] = handler; }
        loadFile() {}
        loadURL() { return Promise.resolve(); }
        close() {
          const event = { prevented: false, preventDefault() { this.prevented = true; } };
          this.handlers.close(event);
          if (!event.prevented) this.closed += 1;
        }
      },
    };
    const updater = { updateElectronApp: vi.fn() };
    const load = Module._load;
    vi.spyOn(Module, '_load').mockImplementation(function (request, ...rest) {
      if (request === 'electron') return electron;
      if (request === 'update-electron-app') return updater;
      return load.call(this, request, ...rest);
    });
    delete require.cache[require.resolve('../public/electron.cjs')];
    require('../public/electron.cjs');
    await Promise.resolve();
    return { windows, ipc, updater };
  }

  it('starts and opens one locked-down window (v1.1.0 to v1.4.0 crashed before this)', async () => {
    const { windows, updater } = await start();
    expect(windows).toHaveLength(1);
    expect(windows[0].options.webPreferences).toMatchObject({ contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true });
    expect(updater.updateElectronApp).not.toHaveBeenCalled(); // only installed builds update
    expect(windows[0].openHandler()).toEqual({ action: 'deny' });
    const navigation = { preventDefault: vi.fn() };
    windows[0].webContents.handlers['will-navigate'](navigation);
    expect(navigation.preventDefault).toHaveBeenCalled();
  });

  it('lets the page answer before closing, and closes normally when the page cannot answer', async () => {
    const { windows, ipc } = await start();
    const window = windows[0];
    window.close();
    expect(window.closed).toBe(1); // no page has asked yet: a stuck page never traps the window

    ipc['close-guard-ready']();
    window.close();
    expect(window.closed).toBe(1);
    expect(window.sent).toEqual(['close-requested']);
    ipc['close-window']();
    expect(window.closed).toBe(2);
  });
});

describe('content security policy', () => {
  it('runs only the app\'s own scripts and talks only to the configured API', () => {
    const policy = contentSecurityPolicy('https://api.example.test/api/v1');
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain('connect-src https://api.example.test');
    expect(contentSecurityPolicy()).toContain('connect-src https://api.merchantgo.store');
  });
});

describe('offline PINs', () => {
  it('stores a salted slow hash and upgrades a PIN saved by an older version', async () => {
    await createLocalAdmin('Ana', '4731');
    const config = JSON.parse(localStorage.getItem(CONFIG_KEY));
    expect(config.staff[0].pinHash).toMatch(/^pbkdf2\$[0-9a-f]{64}$/);

    const legacy = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('4731'))), b => b.toString(16).padStart(2, '0')).join('');
    delete config.pinSalt;
    config.staff[0].pinHash = legacy;
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    await expect(authenticateLocalPin('4731')).resolves.toMatchObject({ name: 'Ana' });
    expect(JSON.parse(localStorage.getItem(CONFIG_KEY)).staff[0].pinHash).toMatch(/^pbkdf2\$/);
  });

  it('keeps counting wrong PINs when a right one is refused because another shift is open', async () => {
    await createLocalAdmin('Ana', '4731', 'MULTI_STATION_BAR');
    await addLocalStaff('Lu', '5826');
    await startLocalShift('4731');
    for (let i = 0; i < 4; i++) await expect(authenticateLocalPin('9999')).rejects.toThrow('Invalid local staff PIN');
    await expect(authenticateLocalPin('5826')).rejects.toThrow();
    await expect(authenticateLocalPin('9999')).rejects.toThrow('Invalid local staff PIN');
    await expect(authenticateLocalPin('4731')).rejects.toThrow('Try again in 30 seconds');
  });

  it('signs in with an old PIN even when the hash upgrade cannot be saved', async () => {
    await createLocalAdmin('Ana', '4731');
    const config = JSON.parse(localStorage.getItem(CONFIG_KEY));
    config.staff[0].pinHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('4731'))), b => b.toString(16).padStart(2, '0')).join('');
    delete config.pinSalt;
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === CONFIG_KEY) throw new DOMException('Storage is full', 'QuotaExceededError');
      return setItem.call(this, key, value);
    });
    await expect(authenticateLocalPin('4731')).resolves.toMatchObject({ name: 'Ana' });
  });

  it('refuses guessable PINs and locks the keypad after 5 wrong ones', async () => {
    for (const pin of ['1111', '1234', '9876', '1987']) await expect(createLocalAdmin('Ana', pin)).rejects.toThrow('harder to guess');
    await createLocalAdmin('Ana', '4731');
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    for (let i = 0; i < 5; i++) await expect(authenticateLocalPin('5826')).rejects.toThrow('Invalid local staff PIN');
    await expect(authenticateLocalPin('4731')).rejects.toThrow('Try again in 30 seconds');
    vi.spyOn(Date, 'now').mockReturnValue(now + 30_001);
    await expect(authenticateLocalPin('4731')).resolves.toMatchObject({ name: 'Ana' });
  });
});

describe('card charges kept per sale', () => {
  beforeEach(() => { keepCharges('order-1', []); keepCharges('order-2', []); });

  it('reuses an approved charge only for the same sale and amount', async () => {
    keepCharges('order-1', [{ id: 'ch-1', amount: 20 }]);
    expect(await payByCardFor('order-1', { token: 't', amount: 20 })).toEqual({ ok: true, terminalChargeId: 'ch-1', unused: [] });
    // Another sale of the same amount is never paid with it (no terminal here, so nothing new is charged either).
    expect((await payByCardFor('order-2', { token: 't', amount: 20 })).terminalChargeId).toBeUndefined();
    // The total changed: the old charge is reported as unused, so it can be refunded.
    expect((await payByCardFor('order-1', { token: 't', amount: 25 })).unused).toEqual([{ id: 'ch-1', amount: 20 }]);
  });

  it('reports every other kept charge when a single card settles a sale with several', async () => {
    keepCharges('order-1', [{ id: 'ch-10', amount: 10 }, { id: 'ch-20', amount: 20 }]);
    const reused = await payByCardFor('order-1', { token: 't', amount: 20 });
    expect(reused).toEqual({ ok: true, terminalChargeId: 'ch-20', unused: [{ id: 'ch-10', amount: 10 }] });
    keepCharges('order-1', [{ id: 'ch-10', amount: 10 }, { id: 'ch-20', amount: 20 }]);
    expect((await payByCardFor('order-1', { token: 't', amount: 30 })).unused).toEqual([{ id: 'ch-10', amount: 10 }, { id: 'ch-20', amount: 20 }]);
  });

  it('keeps earlier approvals when a retried split turns cash-only or is confirmed by hand', async () => {
    const approved = [{ id: 'ch-5', amount: 5 }];
    expect((await payCardParts({ token: 't', payments: [{ method: 'CASH', amount: 5 }], approved })).charges).toEqual(approved);
    expect((await payCardParts({ token: undefined, payments: [{ method: 'CARD', amount: 5 }], approved })).charges).toEqual(approved);
  });

  it('hands approved split parts back on a retry instead of charging them again', async () => {
    localStorage.setItem(TERMINAL_KEY, 'NEWLAND_N950__A1');
    const paid = await payCardParts({ token: 't', payments: [{ method: 'CASH', amount: 5 }, { method: 'CARD', amount: 10 }], approved: [{ id: 'ch-9', amount: 10 }] });
    expect(paid.payments[1].terminal_charge_id).toBe('ch-9');
    expect(paid.charges).toEqual([{ id: 'ch-9', amount: 10 }]);
    expect(approvedCharges('order-1')).toEqual([]);
  });
});

describe('offline sync queue', () => {
  it('drops what the server refuses and old offline cashouts, and keeps what may still go through', async () => {
    const answers = [
      { ok: false, status: 409, json: async () => ({ message: 'This card charge was already used.' }) },
      { ok: false, status: 401, json: async () => ({ message: 'Session expired' }) },
      // The next person signed in may not take payments; someone who can will send it later.
      { ok: false, status: 403, json: async () => ({ message: 'SETTLE_ORDER is not available for role SERVER' }) },
    ];
    globalThis.fetch = vi.fn(async () => {
      const next = answers.shift();
      if (!next) throw new TypeError('Failed to fetch');
      return next;
    });
    enqueueDesktopOperation({ kind: 'settle_order', payload: { orderId: 'a', paymentMethod: 'CARD', terminalChargeId: 'ch-1' } });
    enqueueDesktopOperation({ kind: 'settle_order', payload: { orderId: 'b', paymentMethod: 'CASH' } });
    enqueueDesktopOperation({ kind: 'cashout', payload: { type: 'GENERAL' } });
    enqueueDesktopOperation({ kind: 'settle_order', payload: { orderId: 'c', paymentMethod: 'CASH' } });
    enqueueDesktopOperation({ kind: 'settle_order', payload: { orderId: 'd', paymentMethod: 'CASH' } });

    const result = await flushDesktopQueue('t');
    expect(result.dropped.map(entry => entry.reason)).toEqual(['This card charge was already used.', 'cashout']);
    expect(readDesktopQueue().map(operation => operation.payload.orderId)).toEqual(['b', 'c', 'd']);
  });
});

describe('closing the register', () => {
  it('asks before closing with sales still waiting to sync', async () => {
    let requestClose;
    window.merchantGoDesktop = { onCloseRequested: listener => { requestClose = listener; return () => {}; }, closeWindow: vi.fn() };
    const view = document.createElement('div');
    document.body.appendChild(view);
    await act(async () => { createRoot(view).render(<><App /><UIHost /></>); });

    await act(async () => { await requestClose(); });
    expect(window.merchantGoDesktop.closeWindow).toHaveBeenCalledTimes(1);

    enqueueDesktopOperation({ kind: 'settle_order', payload: { orderId: 'x', paymentMethod: 'CASH' } });
    await act(async () => { requestClose(); });
    expect(document.body.textContent).toContain('unsynced');
    await act(async () => { [...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent === 'Close anyway').click(); });
    expect(window.merchantGoDesktop.closeWindow).toHaveBeenCalledTimes(2);
    delete window.merchantGoDesktop;
  });
});
