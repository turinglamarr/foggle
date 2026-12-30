function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Exact path, directory prefix ("dir/"), or glob ("dir/*"). */
export function matchModule(path: string, pattern: string): boolean {
  if (pattern.includes('*')) {
    const source = pattern.split('*').map(escapeRegExp).join('.*')
    return new RegExp(`^${source}$`).test(path)
  }
  if (pattern.endsWith('/')) return path.startsWith(pattern)
  return path === pattern || path.startsWith(`${pattern}/`)
}

export function matchAny(path: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => matchModule(path, pattern))
}
