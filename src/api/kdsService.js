const API_URL = import.meta.env.VITE_API_BASE_URL || 'https://api.merchantgo.store/api/v1';
const OFFLINE_QUEUE_KEY = 'merchantgo.desktop.offline.queue';
// The location an owner or admin picked; the server ignores it for other roles and one-location plans.
export const BRANCH_KEY = 'merchantgo.branch';

async function request(path, token, options = {}) {
  const branch = token ? localStorage.getItem(BRANCH_KEY) : null;
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(branch ? { 'X-MerchantGo-Branch': branch } : {}),
      ...options.headers,
    },
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(json.message || `HTTP ${response.status}`), { status: response.status });
  return json.data ?? json;
}

export function authenticatePin(stationCode, pin) {
  return request('/auth/pin', null, {
    method: 'POST',
    body: JSON.stringify({ stationCode, pin }),
  });
}

export function loginMerchantGoAccount(email, password) {
  return request('/auth/login', null, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function fetchActiveOrders(token) {
  const result = await request('/orders/active', token);
  return result.orders.map(order => ({
    ...order,
    server: order.waiter,
    time: 'Cloud',
  }));
}

// Paid plans keep the menu on the server, which also prices their orders.
export async function fetchMenuItems(token) {
  const result = await request('/tenant/menu-items', token);
  return result.items.map(item => ({ ...item, id: item.$id || item.id, price: Number(item.price) || 0 }));
}

// The id is fixed when the sale is made, so a retry or a queued replay cannot record it twice.
export function expressOrderPayload(cartItems, total) {
  return {
    id: crypto.randomUUID(),
    table: 'Express Counter',
    total,
    items: cartItems.map(item => `${item.name} x${item.qty}`),
    lines: cartItems.map(item => ({
      menu_item_id: item.id,
      qty: item.qty,
      ...(item.options?.length ? { options: item.options.map(({ group, option }) => ({ group, option })) } : {}),
    })),
  };
}

export function discountCloudOrder(token, orderId, discount) {
  return request(`/orders/${encodeURIComponent(orderId)}/discount`, token, {
    method: 'POST',
    body: JSON.stringify(discount),
  });
}

export function voidCloudOrder(token, orderId, reason) {
  return request(`/orders/${encodeURIComponent(orderId)}/void`, token, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function executeCashout(token, type) {
  return request('/orders/corte-de-caja', token, {
    method: 'POST',
    body: JSON.stringify({ type }),
  });
}

// Listed from the account's own location, so a closed location picked earlier cannot block the list.
export async function fetchBranches(token) {
  const result = await request('/tenant/branches', token, { headers: { 'X-MerchantGo-Branch': '' } });
  return result.branches || [];
}

// The cashier picks who takes an order over; inactive staff are left out.
export async function fetchStaffNames(token) {
  const result = await request('/tenant/staff', token);
  return result.staff.filter(member => member.active !== false).map(member => member.name);
}

// Replaces an open order's lines; the server prices them again and keeps the change in the order's history.
export function editCloudOrder(token, orderId, lines) {
  return request(`/orders/${encodeURIComponent(orderId)}/lines`, token, {
    method: 'POST',
    body: JSON.stringify({ lines }),
  });
}

export function transferCloudOrder(token, orderId, staffName) {
  return request(`/orders/${orderId}/transfer`, token, {
    method: 'POST',
    body: JSON.stringify({ staffName }),
  });
}

// A split payment sends `payments` instead of one method; the server records the larger part's method.
// A card paid on a Mercado Pago terminal sends the approved charge; a split card part carries its own.
export function settleCloudOrder(token, orderOrId, paymentMethod, tip = 0, payments, terminalChargeId) {
  const body = typeof orderOrId === 'object' && orderOrId !== null
    ? { paymentMethod, ...orderOrId }
    : { orderId: orderOrId, paymentMethod };
  if (tip > 0) body.tip = tip;
  if (payments) body.payments = payments;
  if (terminalChargeId) body.terminalChargeId = terminalChargeId;
  return request('/orders/settle', token, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function enqueueDesktopOperation(operation) {
  const queue = readDesktopQueue();
  queue.push(operation);
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export function readDesktopQueue() {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

// The server answered and said no (bad request, not found, conflict): retrying cannot help. No answer, an expired
// sign-in, a role without permission (the next person to sign in may have it) or a busy server can, so those stay queued.
const refused = error => error.status >= 400 && error.status < 500 && ![401, 403, 408, 429].includes(error.status);

/**
 * Sends what was saved offline. Returns `dropped`: operations the server refused (or old offline cashouts, which are no
 * longer replayed because they would close a later shift under whoever signs in next), so the register can say so.
 */
export async function flushDesktopQueue(token) {
  const queue = readDesktopQueue();
  if (!queue.length) return { synced: 0, remaining: 0, dropped: [] };

  const remaining = [];
  const dropped = [];
  let synced = 0;
  for (const operation of queue) {
    if (operation.kind === 'cashout') {
      dropped.push({ operation, reason: 'cashout' });
      continue;
    }
    try {
      if (operation.kind === 'settle_order') {
        await settleCloudOrder(token, operation.payload.orderId, operation.payload.paymentMethod, operation.payload.tip, operation.payload.payments, operation.payload.terminalChargeId);
      } else if (operation.kind === 'transfer_order') {
        await transferCloudOrder(token, operation.payload.orderId, operation.payload.staffName);
      }
      synced += 1;
    } catch (error) {
      if (refused(error)) dropped.push({ operation, reason: error.message });
      else remaining.push(operation);
    }
  }
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  return { synced, remaining: remaining.length, dropped };
}

// Card terminals (Mercado Pago Point), connected by the owner in the web app.
export function mercadoPagoStatus(token) {
  return request('/payments/mercadopago/status', token);
}

export function listCardTerminals(token) {
  return request('/payments/terminals', token);
}

export function createTerminalCharge(token, terminalId, amount) {
  return request('/payments/terminal-charges', token, { method: 'POST', body: JSON.stringify({ terminalId, amount }) });
}

export function getTerminalCharge(token, id) {
  return request(`/payments/terminal-charges/${encodeURIComponent(id)}`, token);
}

export function cancelTerminalCharge(token, id) {
  return request(`/payments/terminal-charges/${encodeURIComponent(id)}/cancel`, token, { method: 'POST' });
}

