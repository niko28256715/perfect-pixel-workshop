import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";

type Row = Record<string, unknown>;

interface MockDbState {
  tables: Map<string, Row[]>;
}

const globalKey = "__nikoMockSupabaseState";

function getMockState(): MockDbState {
  const g = globalThis as unknown as Record<string, MockDbState | undefined>;
  if (!g[globalKey]) {
    g[globalKey] = { tables: new Map<string, Row[]>() };
  }
  return g[globalKey]!;
}

function getTable(name: string): Row[] {
  const state = getMockState();
  let rows = state.tables.get(name);
  if (!rows) {
    rows = [];
    state.tables.set(name, rows);
  }
  return rows;
}

class MockQueryBuilder implements PromiseLike<{
  data: unknown;
  error: { message: string; code?: string } | null;
  count?: number | null;
}> {
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private filters: Array<(row: Row) => boolean> = [];
  private orderBy: { col: string; ascending: boolean } | null = null;
  private limitCount: number | null = null;
  private headOnly = false;
  private wantCount = false;
  private onConflictCol: string | null = null;
  private expectMode: "many" | "single" | "maybeSingle" = "many";

  constructor(private readonly tableName: string) {}

  select(
    _columns?: string,
    options?: { count?: "exact" | "planned" | "estimated"; head?: boolean },
  ) {
    if (options?.head) this.headOnly = true;
    if (options?.count) this.wantCount = true;
    return this;
  }

  insert(values: Row | Row[]) {
    this.op = "insert";
    this.payload = values;
    return this;
  }

  update(values: Row) {
    this.op = "update";
    this.payload = values;
    return this;
  }

  upsert(values: Row | Row[], options?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = values;
    this.onConflictCol = options?.onConflict ?? null;
    return this;
  }

  delete() {
    this.op = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((r) => r[col] === val);
    return this;
  }

  neq(col: string, val: unknown) {
    this.filters.push((r) => r[col] !== val);
    return this;
  }

  gt(col: string, val: unknown) {
    this.filters.push((r) => String(r[col] ?? "") > String(val ?? ""));
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push((r) => String(r[col] ?? "") >= String(val ?? ""));
    return this;
  }

  lt(col: string, val: unknown) {
    this.filters.push((r) => String(r[col] ?? "") < String(val ?? ""));
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push((r) => String(r[col] ?? "") <= String(val ?? ""));
    return this;
  }

  in(col: string, vals: unknown[]) {
    const set = new Set(vals);
    this.filters.push((r) => set.has(r[col]));
    return this;
  }

  or(expr: string) {
    const clauses = expr
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    this.filters.push((r) =>
      clauses.some((clause) => {
        const [col, op, ...rest] = clause.split(".");
        const val = rest.join(".");
        if (!col || !op) return false;
        if (op === "eq") return String(r[col] ?? "") === val;
        return false;
      }),
    );
    return this;
  }

  order(col: string, options?: { ascending?: boolean }) {
    this.orderBy = { col, ascending: options?.ascending !== false };
    return this;
  }

  limit(n: number) {
    this.limitCount = n;
    return this;
  }

  single() {
    this.expectMode = "single";
    return this;
  }

  maybeSingle() {
    this.expectMode = "maybeSingle";
    return this;
  }

  private execute(): {
    data: unknown;
    error: { message: string; code?: string } | null;
    count?: number | null;
  } {
    const table = getTable(this.tableName);
    const now = new Date().toISOString();

    if (this.op === "insert") {
      const items = (Array.isArray(this.payload) ? this.payload : [this.payload ?? {}]).map(
        (item) => ({
          id: item["id"] ?? crypto.randomUUID(),
          created_at: item["created_at"] ?? now,
          ...item,
        }),
      );
      table.push(...items);
      const result = this.expectMode === "many" ? items : (items[0] ?? null);
      return { data: result, error: null, count: items.length };
    }

    if (this.op === "upsert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
      const conflictKey = this.onConflictCol ?? (this.tableName === "app_settings" ? "key" : "id");
      const saved: Row[] = [];
      for (const item of items) {
        const keyVal = item[conflictKey];
        const idx = keyVal !== undefined ? table.findIndex((r) => r[conflictKey] === keyVal) : -1;
        if (idx >= 0) {
          table[idx] = { ...table[idx], ...item };
          saved.push(table[idx]!);
        } else {
          const row = {
            id: item["id"] ?? crypto.randomUUID(),
            created_at: item["created_at"] ?? now,
            ...item,
          };
          table.push(row);
          saved.push(row);
        }
      }
      const result = this.expectMode === "many" ? saved : (saved[0] ?? null);
      return { data: result, error: null, count: saved.length };
    }

    if (this.op === "update") {
      const patch = (Array.isArray(this.payload) ? this.payload[0] : this.payload) ?? {};
      const updated: Row[] = [];
      for (let i = 0; i < table.length; i++) {
        const row = table[i]!;
        if (this.filters.every((fn) => fn(row))) {
          table[i] = { ...row, ...patch };
          updated.push(table[i]!);
        }
      }
      const result = this.expectMode === "many" ? updated : (updated[0] ?? null);
      return { data: result, error: null, count: updated.length };
    }

    if (this.op === "delete") {
      const remaining: Row[] = [];
      const removed: Row[] = [];
      for (const row of table) {
        if (this.filters.every((fn) => fn(row))) removed.push(row);
        else remaining.push(row);
      }
      const state = getMockState();
      state.tables.set(this.tableName, remaining);
      const result = this.expectMode === "many" ? removed : (removed[0] ?? null);
      return { data: result, error: null, count: removed.length };
    }

    let matched = table.filter((row) => this.filters.every((fn) => fn(row)));
    if (this.orderBy) {
      const { col, ascending } = this.orderBy;
      matched = [...matched].sort((a, b) => {
        const av = String(a[col] ?? "");
        const bv = String(b[col] ?? "");
        return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    const totalCount = matched.length;
    if (this.limitCount !== null) {
      matched = matched.slice(0, this.limitCount);
    }
    if (this.headOnly) {
      return { data: null, error: null, count: this.wantCount ? totalCount : null };
    }
    if (this.expectMode === "single") {
      return { data: matched[0] ?? null, error: null, count: totalCount };
    }
    if (this.expectMode === "maybeSingle") {
      return { data: matched[0] ?? null, error: null, count: totalCount };
    }
    return { data: matched, error: null, count: this.wantCount ? totalCount : null };
  }

  then<
    TResult1 = {
      data: unknown;
      error: { message: string; code?: string } | null;
      count?: number | null;
    },
    TResult2 = never,
  >(
    onfulfilled?:
      | ((value: {
          data: unknown;
          error: { message: string; code?: string } | null;
          count?: number | null;
        }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

export function createMockSupabaseClient(kind: "browser" | "server"): SupabaseClient<Database> {
  const unconfiguredMessage =
    "Supabase credentials are not configured in this preview environment. Enter invite code NIKO2026 on the home page to explore the sandbox.";

  const mockClient = {
    from: (table: string) => new MockQueryBuilder(table),
    rpc: async (fn: string) => {
      if (fn === "consume_public_ai_quota") {
        return { data: true, error: null };
      }
      if (fn === "has_role") {
        return { data: false, error: null };
      }
      return { data: true, error: null };
    },
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      getClaims: async () => ({ data: null, error: { message: "No active Supabase session." } }),
      onAuthStateChange: () => ({
        data: {
          subscription: {
            unsubscribe: () => {},
          },
        },
      }),
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { message: unconfiguredMessage },
      }),
      signUp: async () => ({
        data: { user: null, session: null },
        error: { message: unconfiguredMessage },
      }),
      signOut: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({
        data: {},
        error: { message: unconfiguredMessage },
      }),
      updateUser: async () => ({
        data: { user: null },
        error: { message: unconfiguredMessage },
      }),
      setSession: async () => ({
        data: { user: null, session: null },
        error: { message: unconfiguredMessage },
      }),
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
      },
    },
  };

  if (typeof console !== "undefined") {
    console.warn(`[AI Studio] Supabase env vars not configured (${kind}) — using in-memory stub`);
  }

  return mockClient as unknown as SupabaseClient<Database>;
}
