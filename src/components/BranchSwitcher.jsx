import { useEffect, useState } from 'react';
import { BRANCH_KEY, fetchBranches } from '../api/kdsService.js';
import { shownName } from '../names.js';
import { useI18n } from '../i18n.jsx';

// ds-allow-hardcode:start -- same inline values as the language picker beside it; the desktop app has no spacing tokens.
const branchKey = branch => branch.branch_id || branch.id || branch.$id;

/**
 * Owners and admins on a plan with several locations pick the one this register works in.
 * The choice rides on every request; the server ignores it for everyone else.
 */
export default function BranchSwitcher({ session, onChange }) {
  const { t } = useI18n();
  const [branches, setBranches] = useState([]);
  const multi = Boolean(session?.token) && ['OWNER', 'ADMIN'].includes(session.role) && (session.entitlements?.limits?.branches ?? 1) > 1;

  useEffect(() => {
    if (!multi) return;
    fetchBranches(session.token).then(list => {
      const open = list.filter(branch => branch.active !== false);
      setBranches(open);
      // A location closed since it was picked: fall back to the account's own one.
      const saved = localStorage.getItem(BRANCH_KEY);
      if (saved && !open.some(branch => branchKey(branch) === saved)) {
        localStorage.removeItem(BRANCH_KEY);
        onChange();
      }
    }).catch(() => setBranches([]));
  }, [multi, session?.token]);

  if (!multi || branches.length < 2) return null;
  const pick = (id) => {
    if (id === session.branch_id) localStorage.removeItem(BRANCH_KEY);
    else localStorage.setItem(BRANCH_KEY, id);
    onChange();
  };

  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
      {t.header.location}
      {/* ds-allow-native-select: same native select as the language picker beside it */}
      <select value={localStorage.getItem(BRANCH_KEY) || session.branch_id} onChange={event => pick(event.target.value)} style={{ background: 'var(--border-glass)', border: '1px solid var(--border-glass)', color: 'var(--text-main)', padding: '8px 14px', borderRadius: '12px', fontSize: '0.85rem' }}>
        {branches.map(branch => <option key={branchKey(branch)} value={branchKey(branch)}>{shownName(branch.name, t)}</option>)}
      </select>
    </label>
  );
}
// ds-allow-hardcode:end
