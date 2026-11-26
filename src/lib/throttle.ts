export interface CloserLine {
  id: string;
  phone: string;
  status: "available" | "on_call" | "offline";
}

export class CloserConcurrencyGovernor {
  private closers: Map<string, CloserLine[]> = new Map();

  registerClosers(tenantId: string, numbers: string[]): void {
    const lines: CloserLine[] = numbers.map((phone, i) => ({
      id: `closer-${tenantId}-${i}`,
      phone,
      status: "available",
    }));
    this.closers.set(tenantId, lines);
  }

  canDialNewCall(tenantId: string, activeBridgedCalls: number): boolean {
    const lines = this.closers.get(tenantId) || [];
    const availableCount = lines.filter((l) => l.status === "available").length;
    return activeBridgedCalls < availableCount;
  }
}

export const closerConcurrencyGovernor = new CloserConcurrencyGovernor();
