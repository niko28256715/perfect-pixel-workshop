const INVALID_UTF8_CHARS_RE = /[\uD800-\uDFFF]|\u0000/g;

/** Strip invalid/unpaired UTF-16 surrogates and null bytes. */
export function stripInvalidUtf8(input: string): string {
  if (typeof input !== "string") return input as unknown as string;
  return input.replace(INVALID_UTF8_CHARS_RE, "");
}

export function hasInvalidUtf8(input: string): boolean {
  return typeof input === "string" && INVALID_UTF8_CHARS_RE.test(input);
}

/** Deeply sanitize strings inside plain objects/arrays (and return primitives as-is). */
export function deepSanitizeUtf8<T>(value: T): T {
  if (typeof value === "string") {
    return stripInvalidUtf8(value) as unknown as T;
  }
  if (value == null) return value;
  if (Array.isArray(value)) {
    return value.map((v) => deepSanitizeUtf8(v)) as unknown as T;
  }
  if (value instanceof Date) return value;
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[stripInvalidUtf8(String(k))] = deepSanitizeUtf8(v);
    }
    return out as T;
  }
  return value;
}

function isBrowserStorageAvailable(): boolean {
  try {
    return typeof window !== "undefined" && !!window.localStorage;
  } catch {
    return false;
  }
}

export function isNikoStorageKey(key: string): boolean {
  return typeof key === "string" && /niko_/i.test(key);
}

export function removeCorruptedNikoStorageKey(key?: string): void {
  if (!key || !isNikoStorageKey(key) || !isBrowserStorageAvailable()) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function isCorruptedLocalStorageValue(raw: string): boolean {
  if (typeof raw !== "string") return false;
  if (hasInvalidUtf8(raw)) return true;
  // Heuristic: attempt to round-trip through TextEncoder/Decoder (fatal) to catch invalid sequences when possible.
  try {
    if (typeof TextEncoder !== "undefined" && typeof TextDecoder !== "undefined") {
      const bytes = new TextEncoder().encode(raw);
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    }
  } catch {
    return true;
  }
  return false;
}

/** Clear any corrupt localStorage keys matching /niko_/i (invalid UTF-8 / undecodable values). */
export function clearCorruptedNikoLocalStorage(): void {
  if (!isBrowserStorageAvailable()) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k) keys.push(k);
    }
    for (const key of keys) {
      if (!isNikoStorageKey(key)) continue;
      try {
        const raw = window.localStorage.getItem(key);
        if (raw == null) continue;
        if (isCorruptedLocalStorageValue(raw)) {
          window.localStorage.removeItem(key);
        }
      } catch {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

type SafeDecodeOp = "json" | "atob" | "decodeURIComponent" | "textDecoder" | "text";

function isDecodeError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof SyntaxError || error instanceof URIError) return true;
  const name = String((error as any)?.name ?? "");
  const message = String((error as any)?.message ?? error ?? "");
  return (
    name === "DOMException" ||
    name === "TypeError" ||
    name === "InvalidCharacterError" ||
    /invalid utf-8|utf-?8 sequence|malformed URI|URI malformed|unexpected token|unexpected end/i.test(
      `${name} ${message}`,
    )
  );
}

function clearOnNikoDecodeError(storageKey?: string): void {
  if (storageKey && isNikoStorageKey(storageKey)) {
    removeCorruptedNikoStorageKey(storageKey);
  }
  // Requirement: automatically delete corrupted localStorage key(s) matching /niko_/i on decode failures.
  clearCorruptedNikoLocalStorage();
}

/**
 * Safe decode/parse helper.
 * - op/json (default): JSON.parse -> returns parsed value or fallback ({} by default)
 * - op/atob|decodeURIComponent|textDecoder|text: string decode -> returns string or fallback ("" by default)
 * Catches Invalid UTF-8 sequence / URIError / SyntaxError (and related decode errors), clears corrupted niko_* keys.
 */
export function safeDecode(
  val: unknown,
  opts?:
    | string
    | {
        op?: SafeDecodeOp;
        storageKey?: string;
        key?: string;
        fallback?: unknown;
        as?: "json" | "text";
        encoding?: string;
        fatal?: boolean;
      },
): any {
  const normalizedOpts =
    typeof opts === "string"
      ? { storageKey: opts }
      : (opts ?? {});
  const storageKey = normalizedOpts.storageKey ?? normalizedOpts.key;
  const op: SafeDecodeOp =
    normalizedOpts.op ??
    (normalizedOpts.as === "text" ? "text" : normalizedOpts.as === "json" ? "json" : "json");
  const fallback =
    normalizedOpts.fallback !== undefined ? normalizedOpts.fallback : op === "json" ? {} : "";

  try {
    if (op === "json") {
      if (val == null) return fallback;
      const source = typeof val === "string" ? stripInvalidUtf8(val) : String(val);
      if (source.trim() === "") return fallback;
      return JSON.parse(source);
    }

    const source = typeof val === "string" ? val : val == null ? "" : String(val);
    if (op === "atob") {
      return atob(source);
    }
    if (op === "decodeURIComponent") {
      return decodeURIComponent(source);
    }
    if (op === "textDecoder") {
      if (typeof TextDecoder === "undefined") return source;
      const decoder = new TextDecoder(normalizedOpts.encoding ?? "utf-8", {
        fatal: normalizedOpts.fatal ?? true,
      });
      if ((source as unknown) instanceof Uint8Array) return decoder.decode(source as unknown as Uint8Array);
      if ((source as unknown) instanceof ArrayBuffer) return decoder.decode(new Uint8Array(source as unknown as ArrayBuffer));
      // If a plain string is passed, treat as already-decoded text.
      return stripInvalidUtf8(String(source));
    }
    // text/no-op decode path
    return stripInvalidUtf8(source);
  } catch (error) {
    if (isDecodeError(error) || error instanceof Error) {
      clearOnNikoDecodeError(storageKey);
    } else {
      clearOnNikoDecodeError(storageKey);
    }
    return fallback;
  }
}

export function safeJsonParse<T = any>(
  val: unknown,
  storageKey?: string,
  fallback: T = {} as T,
): T {
  return safeDecode(val, { op: "json", storageKey, fallback }) as T;
}

export function safeAtob(val: unknown, storageKey?: string, fallback = ""): string {
  return safeDecode(val, { op: "atob", storageKey, fallback }) as string;
}

export function safeDecodeURIComponent(val: unknown, storageKey?: string, fallback = ""): string {
  return safeDecode(val, { op: "decodeURIComponent", storageKey, fallback }) as string;
}

/**
 * Read a localStorage entry for a `niko_*` key safely.
 * Clears the key if its raw value contains invalid UTF-8 chars or if validation fails.
 */
export function safeGetNikoAdminLocalStorage(key: string): string | null {
  if (!isNikoStorageKey(key) || !isBrowserStorageAvailable()) {
    try {
      return isBrowserStorageAvailable() ? window.localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (raw == null) return null;
    if (isCorruptedLocalStorageValue(raw)) {
      window.localStorage.removeItem(key);
      return null;
    }
    return stripInvalidUtf8(raw);
  } catch {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }
}

/**
 * Parse JSON from a `niko_*` localStorage key safely.
 * Clears corrupted entries on JSON.parse or UTF-8 validation failure.
 */
export function safeParseNikoAdminLocalStorage<T>(key: string, fallback: T): T {
  if (!isBrowserStorageAvailable()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw == null) return fallback;
    if (isNikoStorageKey(key) && isCorruptedLocalStorageValue(raw)) {
      window.localStorage.removeItem(key);
      return fallback;
    }
    const sanitized = stripInvalidUtf8(raw);
    try {
      const parsed = safeDecode(sanitized, { op: "json", storageKey: key, fallback });
      return deepSanitizeUtf8(parsed as T);
    } catch {
      if (isNikoStorageKey(key)) {
        window.localStorage.removeItem(key);
      }
      clearCorruptedNikoLocalStorage();
      return fallback;
    }
  } catch {
    try {
      if (isNikoStorageKey(key)) window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    clearCorruptedNikoLocalStorage();
    return fallback;
  }
}

export function safeSetNikoAdminLocalStorage(key: string, value: string): void {
  if (!isBrowserStorageAvailable()) return;
  try {
    const sanitized = stripInvalidUtf8(String(value ?? ""));
    window.localStorage.setItem(key, sanitized);
  } catch {
    // ignore storage failures
  }
}

export function safeRemoveNikoAdminLocalStorage(key: string): void {
  if (!isBrowserStorageAvailable()) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
