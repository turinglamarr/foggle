const UNSAFE_PROMPT =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g
const MAX_PROMPT_BYTES = 200
export const MAX_AI_PROMPT_BYTES = 1500

export function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length
}

function sanitizePromptWithLimit(raw: unknown, maxBytes: number): string | undefined {
  if (typeof raw !== 'string') return undefined
  const stripped = raw.replace(UNSAFE_PROMPT, '').trim()
  if (stripped.length === 0) return undefined
  if (utf8Bytes(stripped) > maxBytes) return undefined
  return stripped
}

export function sanitizePrompt(raw: unknown, maxBytes = MAX_PROMPT_BYTES): string | undefined {
  return sanitizePromptWithLimit(raw, maxBytes)
}

function capUtf8Bytes(value: string, maxBytes: number): string {
  return [...value].reduce((acc, ch) => {
    if (utf8Bytes(acc) + utf8Bytes(ch) > maxBytes) return acc
    return `${acc}${ch}`
  }, '')
}

function slotReplacement(slots: Readonly<Record<string, string>>, name: string): string {
  if (!Object.hasOwn(slots, name)) return `{${name}}`
  const value = slots[name]
  if (typeof value !== 'string') return `{${name}}`
  return quoteIdentifier(value)
}

export function quoteIdentifier(raw: string): string {
  const cleaned = capUtf8Bytes(raw.replace(UNSAFE_PROMPT, ''), 256)
  return `"${cleaned.replaceAll('"', '')}"`
}

export function fillPromptTemplate(
  template: string,
  slots: Readonly<Record<string, string>>,
): string | undefined {
  const filled = template.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, name: string) =>
    slotReplacement(slots, name),
  )
  return sanitizePrompt(filled)
}

export function sanitizePromptList(raw: unknown, max: number): readonly string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((entry) => sanitizePrompt(entry))
    .filter((entry): entry is string => entry !== undefined)
    .slice(0, max)
}
