import { format, strings } from './i18n.jsx';
import { money } from './money';
const PREFIX = 'merchantgo.desktop.local.';
const CONFIG_KEY = `${PREFIX}config`;
const SHIFT_KEY = `${PREFIX}active-shift`;
const ORDERS_KEY = `${PREFIX}orders`;
const SHIFTS_KEY = `${PREFIX}closed-shifts`;
const REPORTS_KEY = `${PREFIX}zreports`;
const CATALOG_KEY = `${PREFIX}catalog`;
const AUDIT_KEY = `${PREFIX}audit-logs`;
const SNAPSHOT_SCHEMA = 'merchantgo.snapshot';
const SNAPSHOT_VERSION = 2;

export function getAuditLogs() {
  return read(AUDIT_KEY, []);
}

export function appendAuditLog(action, details = {}) {
  const shift = getLocalShift();
  const log = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    operatorId: shift?.staffId || 'SYSTEM',
    operatorName: shift?.staffName || 'SYSTEM',
    action,
    details
  };
  write(AUDIT_KEY, [...read(AUDIT_KEY, []), log]);
}

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) || '');
  } catch {
    return fallback;
  }
}

function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function config() {
  return read(CONFIG_KEY, null);
}

function requireConfig() {
  const value = config();
  if (!value) throw new Error(strings().errors.initFirst);
  return value;
}

async function hashPin(pin) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function assertPin(pin) {
  if (!/^\d{4}$/.test(pin)) throw new Error(strings().errors.pinFormat);
}

function sessionFor(staff, local) {
  const multiStation = local.mode === 'MULTI_STATION_BAR';
  return {
    id: staff.id,
    name: staff.name,
    role: staff.role,
    plan: 'FREE',
    mode: local.mode,
    offline: true,
    entitlements: {
      features: [
        'CREATE_ORDER',
        'SETTLE_ORDER',
        'VIEW_ANALYTICS',
        ...(['ADMIN', 'OWNER'].includes(staff.role) ? ['TRANSFER_ORDER', 'MANAGE_MENU', 'INDIVIDUAL_CASHOUT', 'GENERAL_CASHOUT'] : []),
        ...(multiStation && ['ADMIN', 'OWNER'].includes(staff.role) ? ['MANAGE_STAFF'] : []),
      ],
      limits: { menuItems: 25, staff: multiStation ? 10 : 1, branches: 1 },
    },
  };
}

function mergeCollection(local, incoming, mutable, policy) {
  const merged = new Map(local.map(record => [record.id, record]));
  for (const record of incoming) {
    const current = merged.get(record.id);
    if (!current || (mutable && current.revision !== record.revision && policy === 'remote')) {
      merged.set(record.id, record);
    }
  }
  return [...merged.values()];
}

export function hasLocalRegister() {
  return Boolean(config()?.staff?.length);
}

export function getLocalMode() {
  return config()?.mode || 'SOLO_FOOD_TRUCK';
}

/** A solo counter (cloud business type "solo", or an offline register in solo mode) has one operator and no staff views. */
export function isSoloBusiness(session) {
  const type = session?.settings?.business_type;
  return type ? type === 'solo' : session?.mode === 'SOLO_FOOD_TRUCK';
}

export async function createLocalAdmin(name, pin, mode = 'SOLO_FOOD_TRUCK') {
  assertPin(pin);
  const deviceId = crypto.randomUUID();
  const staff = {
    id: crypto.randomUUID(),
    deviceId,
    revision: 1,
    name: name.trim() || 'Local Admin',
    role: 'OWNER',
    active: true,
    pinHash: await hashPin(pin),
  };
  const local = { deviceId, businessName: '', mode, staff: [staff] };
  write(CONFIG_KEY, local);
  return sessionFor(staff, local);
}

// Registers made before v1.2.0 stored this placeholder, never a name the owner typed.
export function getLocalBusinessName() {
  const name = read(CONFIG_KEY, null)?.businessName || '';
  return name === 'My Business' ? '' : name;
}

export function setLocalBusinessName(name) {
  write(CONFIG_KEY, { ...requireConfig(), businessName: String(name).trim().slice(0, 120) });
}

export function listLocalStaffNames() {
  return (read(CONFIG_KEY, null)?.staff || []).filter(member => member.active !== false).map(member => member.name);
}

export async function addLocalStaff(name, pin) {
  assertPin(pin);
  const local = requireConfig();
  if (local.mode === 'SOLO_FOOD_TRUCK') throw new Error(strings().errors.soloOnlyAdmin);
  const pinHash = await hashPin(pin);
  if (local.staff.some(member => member.pinHash === pinHash)) throw new Error(strings().errors.pinTaken);
  local.staff.push({
    id: crypto.randomUUID(),
    deviceId: local.deviceId,
    revision: 1,
    name: name.trim() || 'Crew Member',
    role: 'CASHIER',
    active: true,
    pinHash,
  });
  write(CONFIG_KEY, local);
}

export async function authenticateLocalPin(pin) {
  const local = requireConfig();
  const pinHash = await hashPin(pin);
  const staff = local.staff.find(member => member.active && member.pinHash === pinHash);
  if (!staff) throw new Error(strings().errors.invalidPin);
  const shift = getLocalShift();
  if (shift && shift.staffId !== staff.id) throw new Error(format(strings().errors.closeShiftFirst, { name: shift.staffName }));
  return sessionFor(staff, local);
}

export function getLocalShift() {
  return read(SHIFT_KEY, null);
}

export async function startLocalShift(pin) {
  const staff = await authenticateLocalPin(pin);
  const existing = getLocalShift();
  if (existing) return existing;
  const shift = { id: crypto.randomUUID(), staffId: staff.id, staffName: staff.name, openedAt: new Date().toISOString() };
  write(SHIFT_KEY, shift);
  appendAuditLog('START_SHIFT', { shiftId: shift.id });
  return shift;
}

export function listLocalOrders() {
  return read(ORDERS_KEY, []).filter(order => order.status === 'OPEN');
}

export function listSettledLocalOrders() {
  const shift = getLocalShift();
  return read(ORDERS_KEY, []).filter(o => (o.status === 'SETTLED' || o.status === 'REFUNDED') && o.shiftId === shift?.id);
}

export function getLocalShiftStats() {
  const shift = getLocalShift();
  if (!shift) return { totalSales: 0, topWaiters: [] };
  const allOrders = read(ORDERS_KEY, []);
  const settledShiftOrders = allOrders.filter(o => o.status === 'SETTLED' && o.shiftId === shift.id);
  
  const totalSales = settledShiftOrders.reduce((sum, o) => sum + o.total, 0);
  
  const waiterMap = {};
  for (const o of settledShiftOrders) {
    if (!waiterMap[o.operatorName]) waiterMap[o.operatorName] = 0;
    waiterMap[o.operatorName] += o.total;
  }
  
  const topWaiters = Object.entries(waiterMap)
    .map(([name, sales]) => ({ name, sales }))
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 5);

  return { totalSales, topWaiters };
}

export function createLocalOrder(table, total, items = []) {
  const local = requireConfig();
  const shift = getLocalShift();
  if (!shift) throw new Error(strings().errors.startShiftAccounts);
  const order = {
    id: crypto.randomUUID(),
    deviceId: local.deviceId,
    revision: 1,
    shiftId: shift.id,
    operatorId: shift.staffId,
    operatorName: shift.staffName,
    table,
    total: Number(total) || 0,
    items,
    status: 'OPEN',
    createdAt: new Date().toISOString(),
  };
  write(ORDERS_KEY, [...read(ORDERS_KEY, []), order]);
  return order;
}

export function updateLocalOrder(orderId, newItems, newTotal) {
  const orders = read(ORDERS_KEY, []);
  const order = orders.find(entry => entry.id === orderId);
  if (!order) throw new Error(strings().errors.accountNotFound);
  
  const updatedOrder = {
    ...order,
    items: newItems,
    total: Number(newTotal) || 0,
    updatedAt: new Date().toISOString()
  };
  
  write(ORDERS_KEY, orders.map(entry => entry.id === orderId ? updatedOrder : entry));
  appendAuditLog('MODIFY_ORDER', { orderId, oldTotal: order.total, newTotal: updatedOrder.total });
  return updatedOrder;
}

export function settleLocalOrder(orderId, paymentMethod, partialAmount = null) {
  const orders = read(ORDERS_KEY, []);
  const order = orders.find(entry => entry.id === orderId);
  if (!order) throw new Error(strings().errors.accountNotFound);

  const amountToSettle = partialAmount && partialAmount < order.total ? Number(partialAmount) : order.total;
  const isPartial = amountToSettle < order.total;
  const settledAt = new Date().toISOString();

  if (isPartial) {
    // ponytail: Laziest split-bill ever. Don't build a transactions sub-table or change Z-Reports. 
    // Just clone the order, settle the paid fraction, and leave the remainder open.
    const remainder = order.total - amountToSettle;
    const splitOrder = {
      ...order,
      id: crypto.randomUUID(),
      total: amountToSettle,
      status: 'SETTLED',
      paymentMethod,
      settledAt,
      table: `${order.table} (Split)`
    };
    const openOrder = {
      ...order,
      total: remainder
    };
    write(ORDERS_KEY, orders.map(entry => entry.id === orderId ? openOrder : entry).concat(splitOrder));
    appendAuditLog('PARTIAL_PAYMENT', { orderId, amountPaid: amountToSettle, remainder, paymentMethod });
    return remainder;
  } else {
    write(ORDERS_KEY, orders.map(entry => entry.id === orderId
      ? { ...entry, status: 'SETTLED', paymentMethod, settledAt }
      : entry));
    appendAuditLog('SETTLE_ORDER', { orderId, amount: amountToSettle, paymentMethod });
    return 0;
  }
}

export function refundLocalOrder(orderId) {
  const orders = read(ORDERS_KEY, []);
  const order = orders.find(entry => entry.id === orderId);
  if (!order || order.status !== 'SETTLED') throw new Error(strings().errors.refundUnsettled);
  
  // ponytail: Just change the status. The getLocalShiftStats() and Z-Report 
  // only sum 'SETTLED' orders, so this automatically subtracts the revenue.
  write(ORDERS_KEY, orders.map(entry => entry.id === orderId 
    ? { ...entry, status: 'REFUNDED', refundedAt: new Date().toISOString() } 
    : entry));
  appendAuditLog('REFUND_ORDER', { orderId, amount: order.total });
}

export function getLocalCatalog() {
  return read(CATALOG_KEY, []);
}

export function addLocalMenuItem(name, category, price, type = 'ITEM') {
  const local = requireConfig();
  const items = getLocalCatalog();
  if (!name.trim()) throw new Error(strings().errors.menuNameRequired);
  if (!Number.isFinite(price) || price < 0) throw new Error(strings().errors.invalidPrice);
  if (items.length >= 25) throw new Error(strings().errors.freeMenuLimit);
  const next = [...items, {
    id: `ITEM-${Date.now().toString(36).toUpperCase()}`,
    deviceId: local.deviceId,
    revision: 1,
    name: name.trim(),
    category: category.trim() || (type === 'INGREDIENT' ? 'Ingredient' : 'Menu'),
    price,
    active: true,
    type,
  }];
  write(CATALOG_KEY, next);
  return next;
}

export function removeLocalMenuItem(id) {
  const next = getLocalCatalog().filter(item => item.id !== id);
  write(CATALOG_KEY, next);
  return next;
}

export function closeLocalShift() {
  const local = requireConfig();
  const shift = getLocalShift();
  if (!shift) throw new Error(strings().errors.startShiftZ);
  const closedAt = new Date().toISOString();
  const orders = read(ORDERS_KEY, []);
  const shiftOrders = orders.filter(order => order.status === 'SETTLED' && order.shiftId === shift.id);
  const gross = shiftOrders.reduce((sum, order) => sum + order.total, 0);
  const report = {
    id: `Z-${Date.now().toString(36).toUpperCase()}`,
    deviceId: local.deviceId,
    revision: 1,
    shiftId: shift.id,
    type: 'LOCAL SHIFT',
    staffName: shift.staffName,
    openedAt: shift.openedAt,
    closedAt,
    time: closedAt,
    grossRevenue: gross,
    cash: shiftOrders.filter(order => order.paymentMethod === 'CASH').reduce((sum, order) => sum + order.total, 0),
    card: shiftOrders.filter(order => order.paymentMethod === 'CARD').reduce((sum, order) => sum + order.total, 0),
    orderCount: shiftOrders.length,
    gross_sales: money(gross),
    cash_collected: money(shiftOrders.filter(order => order.paymentMethod === 'CASH').reduce((sum, order) => sum + order.total, 0)),
    card_settled: money(shiftOrders.filter(order => order.paymentMethod === 'CARD').reduce((sum, order) => sum + order.total, 0)),
    status: 'SHIFT CLOSED',
  };
  write(ORDERS_KEY, orders.map(order => order.shiftId === shift.id ? { ...order, closedShiftId: shift.id } : order));
  write(SHIFTS_KEY, [...read(SHIFTS_KEY, []), { ...shift, deviceId: local.deviceId, revision: 1, closedAt }]);
  write(REPORTS_KEY, [...read(REPORTS_KEY, []), report]);
  localStorage.removeItem(SHIFT_KEY);
  appendAuditLog('CLOSE_SHIFT', { shiftId: shift.id, reportId: report.id });
  return report;
}

export function createLocalSnapshot() {
  const local = requireConfig();
  return {
    schema: SNAPSHOT_SCHEMA,
    version: SNAPSHOT_VERSION,
    deviceId: local.deviceId,
    exportedAt: new Date().toISOString(),
    data: {
      menuItems: getLocalCatalog(),
      branches: [{ id: 'branch_root', deviceId: local.deviceId, revision: 1, name: local.businessName || 'My Business' }],
      staffProfiles: local.staff.map(({ pinHash: _pinHash, ...staff }) => staff),
      orders: read(ORDERS_KEY, []).filter(order => Boolean(order.closedShiftId)),
      shifts: read(SHIFTS_KEY, []),
      zReports: read(REPORTS_KEY, []),
    },
  };
}

export function previewLocalMerge(snapshot) {
  if (snapshot?.schema !== SNAPSHOT_SCHEMA || snapshot.version !== SNAPSHOT_VERSION) {
    throw new Error(strings().errors.unsupportedSnapshot);
  }
  const local = createLocalSnapshot();
  const mutable = ['menuItems', 'branches', 'staffProfiles'];
  const collections = [...mutable, 'orders', 'shifts', 'zReports'];
  const additions = {};
  const conflicts = [];
  for (const key of collections) {
    const current = new Map(local.data[key].map(record => [record.id, record]));
    additions[key] = snapshot.data[key].filter(record => !current.has(record.id)).length;
    if (mutable.includes(key)) {
      for (const record of snapshot.data[key]) {
        const existing = current.get(record.id);
        if (existing && existing.revision !== record.revision) conflicts.push({ collection: key, id: record.id });
      }
    }
  }
  return { additions, conflicts };
}

export function commitLocalMerge(snapshot, policy = 'local') {
  previewLocalMerge(snapshot);
  const local = requireConfig();
  write(CATALOG_KEY, mergeCollection(read(CATALOG_KEY, []), snapshot.data.menuItems, true, policy));
  const currentProfiles = local.staff.map(({ pinHash: _pinHash, ...staff }) => staff);
  const profiles = mergeCollection(currentProfiles, snapshot.data.staffProfiles, true, policy);
  local.staff = profiles.map(profile => ({
    ...profile,
    pinHash: local.staff.find(staff => staff.id === profile.id)?.pinHash || '',
  }));
  write(CONFIG_KEY, local);
  write(ORDERS_KEY, mergeCollection(read(ORDERS_KEY, []), snapshot.data.orders, false, policy));
  write(SHIFTS_KEY, mergeCollection(read(SHIFTS_KEY, []), snapshot.data.shifts, false, policy));
  write(REPORTS_KEY, mergeCollection(read(REPORTS_KEY, []), snapshot.data.zReports, false, policy));
}
