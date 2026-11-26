export interface SystemMutationProposal {
  id: string;
  timestamp: string;
  directive: string;
  layer: 'FRONTEND_UI' | 'BACKEND_ALGORITHM' | 'FULL_STACK';
  summary: string;
  liveConfigPatch: Record<string, unknown>;
  codeDiffPreview: string;
  status: 'PENDING_ADMIN_APPROVAL' | 'APPLIED_LIVE';
}

const MUTATION_KEY = 'niko_approved_mutations_v1';

export function getStoredMutations(): SystemMutationProposal[] {
  try {
    const raw = localStorage.getItem(MUTATION_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function proposeSystemMutation(directive: string, summary: string, patch: Record<string, unknown>): SystemMutationProposal {
  const proposal: SystemMutationProposal = {
    id: 'mut_' + Date.now(),
    timestamp: new Date().toISOString(),
    directive,
    layer: 'FULL_STACK',
    summary,
    liveConfigPatch: patch,
    codeDiffPreview: JSON.stringify(patch, null, 2),
    status: 'PENDING_ADMIN_APPROVAL',
  };
  const current = getStoredMutations();
  localStorage.setItem(MUTATION_KEY, JSON.stringify([proposal, ...current].slice(0, 25)));
  return proposal;
}

export function approveSystemMutation(id: string): SystemMutationProposal | null {
  const list = getStoredMutations();
  let approved: SystemMutationProposal | null = null;
  const updated = list.map((item) => {
    if (item.id === id) {
      approved = { ...item, status: 'APPLIED_LIVE' };
      try {
        const active = JSON.parse(localStorage.getItem('niko_live_runtime_overrides') || '{}');
        localStorage.setItem('niko_live_runtime_overrides', JSON.stringify({ ...active, ...item.liveConfigPatch }));
      } catch {}
      return approved;
    }
    return item;
  });
  localStorage.setItem(MUTATION_KEY, JSON.stringify(updated));
  return approved;
}
