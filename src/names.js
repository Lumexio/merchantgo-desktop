// One display name per plan, as merchantgo.store names them; the codes stay internal.
export const PLAN_NAMES = { FREE: 'Free Solo Starter', PRO: 'MerchantGo Pro', ENTERPRISE: 'MerchantGo Overlord' };
export const planName = code => PLAN_NAMES[code] || code || '';

// Names stored in English until someone renames them (the express table, the first location), shown in the app's
// language. Stored values stay as they are, so the server, older registers and reports still match them.
export const shownName = (name, t) => ({ 'Express Counter': t.names.counter, Main: t.names.main }[name] || name);
