// ABOUTME: Recognises Bandcamp hosts and cleans up Bandcamp links from untrusted sources.
// ABOUTME: Shared by the site matcher, the chat-name roller, and chat message rendering.

export function isBandcampHostname(hostname: string): boolean {
  return hostname === "bandcamp.com" || hostname.endsWith(".bandcamp.com");
}

// Returns an absolute https Bandcamp URL, or null for anything else. The sales
// feed hands out protocol-relative links, and chat peers can send any string,
// so nothing reaches an href without passing through here.
export function normalizeBandcampUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  try {
    const parsed = new URL(raw, "https://bandcamp.com");
    if (parsed.protocol !== "https:") return null;
    if (!isBandcampHostname(parsed.hostname)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}
