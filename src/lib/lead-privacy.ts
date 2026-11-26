export function maskLeadName(name: string) {
  return name.trim().split(/\s+/).map(part => `${part[0] ?? "?"}***`).join(" ");
}
export function maskLockedLead<T extends { name: string; phone: string }>(lead: T): T {
  return { ...lead, name: maskLeadName(lead.name), phone: "••••••••••" };
}
export function hasTransferFunding(wallet: { free_transfers_used: number; free_transfers_total: number; cleared_balance: number }, lines: number) {
  const rate = lines >= 1000 ? 45 : lines >= 100 ? 47.5 : 50;
  return wallet.free_transfers_used < wallet.free_transfers_total || wallet.cleared_balance >= rate;
}