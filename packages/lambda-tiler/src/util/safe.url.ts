/**
 * Safely resolve a relative path against a base folder URL.
 *
 * Returns `null` if the resolved URL escapes the base protocol, host, or path prefix.
 */
export function resolveSafeUrl(base: URL, relative: string): URL | null {
  try {
    const resolved = new URL(relative, base);
    if (!resolved.href.startsWith(base.href)) return null;
    if (resolved.href === base.href) return null;
    if (resolved.search !== '' || resolved.hash !== '') return null;
    return resolved;
  } catch {
    return null;
  }
}
