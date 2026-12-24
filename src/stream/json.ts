/**
 * Balanced JSON Scanner (O(n), zero regex).
 * Extracts top-level JSON arrays and objects from arbitrary surrounding text
 * (Markdown code fences, logs, MCP responses), properly skipping brackets inside
 * JSON strings and unwrapping double-encoded JSON strings.
 */

export interface ExtractedJsonValue {
  value: unknown;
  raw: string;
  start: number;
  end: number;
}

/**
 * Scans forward from an opening `{` or `[` at `start` to find the matching
 * closing bracket, respecting string literals and backslash escapes.
 * Returns the inclusive end index of the closing bracket, or -1 if unbalanced.
 */
function scanBalancedJsonContainer(src: string, start: number): number {
  const open = src[start];
  if (open !== '{' && open !== '[') return -1;
  const stack: string[] = [open === '{' ? '}' : ']'];
  let inString = false;
  let escaped = false;

  for (let i = start + 1; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if (ch === '}' || ch === ']') {
      if (stack.length === 0 || stack[stack.length - 1] !== ch) {
        return -1;
      }
      stack.pop();
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

/**
 * Scans a double-quoted JSON string literal starting at `start` (`"`),
 * respecting backslash escapes. Returns inclusive end index of closing `"`, or -1.
 */
function scanJsonString(src: string, start: number): number {
  if (src[start] !== '"') return -1;
  let escaped = false;
  for (let i = start + 1; i < src.length; i++) {
    const ch = src[i];
    if (escaped) {
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '"') {
      return i;
    }
  }
  return -1;
}

/**
 * Extracts all valid JSON objects and arrays embedded in `text`,
 * including double-encoded JSON strings such as `"\"[{\\\"a\\\":1}]\""`.
 */
export function extractJsonValues(text: string): ExtractedJsonValue[] {
  if (!text) return [];
  const results: ExtractedJsonValue[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    // 1. Direct JSON object or array
    if (ch === '{' || ch === '[') {
      const end = scanBalancedJsonContainer(text, i);
      if (end !== -1) {
        const raw = text.slice(i, end + 1);
        try {
          const parsed = JSON.parse(raw);
          results.push({ value: parsed, raw, start: i, end: end + 1 });
          i = end + 1;
          continue;
        } catch {
          // Not valid JSON (e.g. `[INFO]` log prefix) — advance past `[`
        }
      }
    }

    // 2. Double-encoded JSON string (`"[...]"` or `"{...}"`)
    if (ch === '"' && (text[i + 1] === '[' || text[i + 1] === '{')) {
      const end = scanJsonString(text, i);
      if (end !== -1) {
        const raw = text.slice(i, end + 1);
        try {
          const inner = JSON.parse(raw);
          if (typeof inner === 'string') {
            const trimmed = inner.trim();
            if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
              const parsed = JSON.parse(trimmed);
              results.push({ value: parsed, raw, start: i, end: end + 1 });
              i = end + 1;
              continue;
            }
          }
        } catch {
          // ignore non-JSON quoted strings
        }
      }
    }

    i++;
  }

  return results;
}

/**
 * Extracts the first valid JSON array embedded in `text`, or null.
 */
export function extractJsonArray<T = unknown>(text: string): T[] | null {
  for (const item of extractJsonValues(text)) {
    if (Array.isArray(item.value)) return item.value as T[];
  }
  return null;
}

/**
 * Extracts the first valid JSON object embedded in `text`, or null.
 */
export function extractJsonObject<
  T extends Record<string, unknown> = Record<string, unknown>,
>(text: string): T | null {
  for (const item of extractJsonValues(text)) {
    if (
      item.value !== null &&
      typeof item.value === 'object' &&
      !Array.isArray(item.value)
    ) {
      return item.value as T;
    }
  }
  return null;
}
