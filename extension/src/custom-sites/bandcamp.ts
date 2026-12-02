// ABOUTME: Bandcamp-specific collaborative browsing features (proof of concept).
// ABOUTME: Shared cursors, a Bandcamp-wide lobby of who is on which page, the presence pill, page chat, and radio.

import { isBandcampHostname, type CustomSiteDeps } from "./index";

const LOBBY_HEARTBEAT_MS = 60_000;
const BANDCAMP_LOBBY_HOST = "bandcamp.com";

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

  // Lobby for cross-page awareness, shared by every *.bandcamp.com subdomain.
  // HACK (proof of concept): presence rooms are normally scoped to the page's
  // exact host, which would give each artist subdomain its own lobby. Naming
  // the host here leans on an undocumented shortcut in createPresenceRoom; see
  // the note there. It also puts everyone on Bandcamp in one room, which will
  // not hold up at real scale.
  let lobbyPresence = deps.presence; // fallback to page presence if lobby unavailable
  if (typeof deps.createPresenceRoom === "function") {
    const lobby = deps.createPresenceRoom("lobby", { host: BANDCAMP_LOBBY_HOST });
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

    // Radio rides on the Bandcamp-wide lobby, so there is one station for
    // everyone no matter whose pages they are on.
    const { BandcampRadio } = await import("../features/BandcampRadio");
    const radio = new BandcampRadio(lobby.presence);
    await radio.init();
    cleanups.push(() => radio.destroy());

    cleanups.push(() => {
      window.clearInterval(lobbyHeartbeat);
      window.removeEventListener("focus", publishLobbyPage);
      window.removeEventListener("pagehide", clearLobbyPresence);
      document.removeEventListener("visibilitychange", publishLobbyPage);
      clearLobbyPresence();
      lobby.destroy();
    });
  }

  // Live chat for this page. Each person chats under the name of a release
  // someone recently bought on Bandcamp, linked to that release.
  const { initSiteChat } = await import("../features/siteChat");
  const { bandcampHandleSource } = await import("../features/chat-handle");
  const chat = await initSiteChat({
    presence: deps.presence,
    cursorClient: deps.cursorClient,
    title: bandcampPageLabel(),
    currentArticleName: null,
    handles: bandcampHandleSource,
  });

  // Ambient presence count + jump-to-someone + chat toggle
  const { PresenceCountPill } = await import("../features/PresenceCountPill");
  const presencePill = new PresenceCountPill(
    deps.presence,
    lobbyPresence,
    chat.toggle,
    isBandcampPageUrl,
  );
  presencePill.init();
  cleanups.push(() => presencePill.destroy());
  chat.attachPill(presencePill);
  cleanups.push(chat.destroy);

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
