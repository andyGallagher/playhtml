// ABOUTME: Bandcamp-specific collaborative browsing features (proof of concept).
// ABOUTME: Shared cursors, a per-host lobby of who is on which page, and the presence pill.

import { isBandcampHostname, type CustomSiteDeps } from "./index";

const LOBBY_HEARTBEAT_MS = 60_000;

// Any Bandcamp page can be a jump target: artist homes, albums, tracks, fan
// pages and discovery all make sense to land on.
export function isBandcampPageUrl(url: string): boolean {
  try {
    const parsed = new URL(url, location.origin);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      isBandcampHostname(parsed.hostname)
    );
  } catch {
    return false;
  }
}

// Bandcamp titles already read "Album | Artist"; fall back to the host for the
// rare page without one.
export function bandcampPageLabel(): string {
  const title = document.title.trim();
  return title.length > 0 ? title : location.hostname;
}

export async function initBandcamp(deps: CustomSiteDeps): Promise<() => void> {
  const cleanups: (() => void)[] = [];

  // Lobby for cross-page awareness. Presence rooms are scoped to the exact
  // host, so this lobby covers one Bandcamp subdomain (one artist, or the
  // bandcamp.com root), not all of Bandcamp.
  let lobbyPresence = deps.presence; // fallback to page presence if lobby unavailable
  if (typeof deps.createPresenceRoom === "function") {
    const lobby = deps.createPresenceRoom("lobby");
    const publishLobbyPage = () => {
      lobby.presence.setMyPresence("online", true);
      if (document.visibilityState !== "visible") {
        lobby.presence.setMyPresence("page", null);
        return;
      }
      lobby.presence.setMyPresence("page", {
        url: location.href,
        title: bandcampPageLabel(),
        color: deps.playerColor,
        pid: lobby.presence.getMyIdentity().publicKey,
        visible: true,
        lastSeenAt: Date.now(),
      });
    };
    const clearLobbyPresence = () => {
      lobby.presence.setMyPresence("page", null);
      lobby.presence.setMyPresence("online", null);
    };
    publishLobbyPage();
    // Re-stamps the page well inside the pill's LOBBY_PAGE_TTL_MS. Hidden tabs
    // skip it; becoming visible publishes again through visibilitychange.
    const lobbyHeartbeat = window.setInterval(() => {
      if (document.visibilityState === "visible") publishLobbyPage();
    }, LOBBY_HEARTBEAT_MS);
    window.addEventListener("focus", publishLobbyPage);
    window.addEventListener("pagehide", clearLobbyPresence);
    document.addEventListener("visibilitychange", publishLobbyPage);
    lobbyPresence = lobby.presence;
    cleanups.push(() => {
      window.clearInterval(lobbyHeartbeat);
      window.removeEventListener("focus", publishLobbyPage);
      window.removeEventListener("pagehide", clearLobbyPresence);
      document.removeEventListener("visibilitychange", publishLobbyPage);
      clearLobbyPresence();
      lobby.destroy();
    });
  }

  // Ambient presence count + jump-to-someone. No chat on Bandcamp yet.
  const { PresenceCountPill } = await import("../features/PresenceCountPill");
  const presencePill = new PresenceCountPill(
    deps.presence,
    lobbyPresence,
    undefined,
    isBandcampPageUrl,
  );
  presencePill.init();
  cleanups.push(() => presencePill.destroy());

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
