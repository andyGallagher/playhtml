// ABOUTME: Wikipedia-specific collaborative browsing features.
// ABOUTME: Link glow visualization, cursor following, and navigation broadcast for article links.

import type { PresenceView } from "@playhtml/common";
import type { CustomSiteDeps } from "./index";
import { FollowManager } from "../features/FollowManager";

const LOBBY_HEARTBEAT_MS = 60_000;

export interface WikiPresenceFields {
  navigatingTo?: { url: string; title: string } | null;
  following?: string | null;
  online?: true | null;
  page?: {
    url: string;
    title: string;
    color: string;
    pid?: string;
    lastSeenAt?: number;
    visible?: boolean;
  } | null;
}

export type WikiPresenceView = PresenceView & WikiPresenceFields;

// Human-readable label for the current Wikipedia page, used as the chat
// room title. Handles articles, main page, and namespace pages like
// Special:RecentChanges or Talk:Octopus.
export function wikipediaPageLabel(): string {
  const path = location.pathname;
  // Main page: en.wikipedia.org/, /wiki/Main_Page, /wiki/, /wiki/Wikipedia:Main_Page
  if (path === "/" || path === "/wiki/" || /\/wiki\/(Main_Page|Wikipedia:Main_Page)$/.test(path)) {
    return "Wikipedia home";
  }
  const match = path.match(/\/wiki\/(.+)$/);
  if (match) {
    const raw = decodeURIComponent(match[1]).replace(/_/g, " ");
    // Namespace pages like "Special:RecentChanges" or "Talk:Octopus" — keep the prefix
    return raw;
  }
  // Fallback to <title> with trailing " - Wikipedia" stripped
  const title = document.title.replace(/ - Wikipedia$/, "").trim();
  return title.length > 0 ? title : "Wikipedia";
}

// The current page's article title, but only when it's a real article (so it
// can be offered as a "be this page" handle). null on the main page, namespace
// pages (Special:/Talk:/etc.), and anything that isn't an article.
export function currentWikipediaArticleName(): string | null {
  const path = location.pathname;
  // The main page is a "/wiki/" URL with no namespace colon, so isWikiArticleUrl
  // treats it as an article — exclude it explicitly (matches wikipediaPageLabel).
  if (path === "/" || path === "/wiki/" || /\/wiki\/(Main_Page|Wikipedia:Main_Page)$/.test(path)) {
    return null;
  }
  if (!isWikiArticleUrl(location.href)) return null;
  const match = path.match(/\/wiki\/(.+)$/);
  if (!match) return null;
  return decodeURIComponent(match[1]).replace(/_/g, " ");
}

// Matches /wiki/ArticleName but not /wiki/Special: /wiki/Talk: etc.
export function isWikiArticleUrl(url: string): boolean {
  try {
    const parsed = new URL(url, location.origin);
    return /\/wiki\//.test(parsed.pathname) && !/\/wiki\/[A-Za-z_]+:/.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isWikipediaPortalArticleUrl(url: string): boolean {
  try {
    const parsed = new URL(url, location.origin);
    if (parsed.hash.startsWith("#/media/")) return false;
  } catch {
    return false;
  }
  return isWikiArticleUrl(url);
}

/**
 * Modified and non-primary clicks open links in new tabs or windows, so they
 * are left to the browser rather than delayed for followers.
 */
export function isPlainPrimaryClick(
  event: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">,
): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export { createChatEchoTracker } from "../features/siteChat";

export async function initWikipedia(deps: CustomSiteDeps): Promise<() => void> {
  const cleanups: (() => void)[] = [];

  // Link glow
  const { LinkGlowManager } = await import("../features/LinkGlowManager");
  const glowManager = new LinkGlowManager(deps.playerColor, deps.createPageData);
  glowManager.init();
  cleanups.push(() => glowManager.destroy());

  // Follow manager
  const followManager = new FollowManager(deps.presence);
  followManager.init();
  cleanups.push(() => followManager.destroy());

  // Wire proximity detection into the cursor client
  if (deps.cursorClient) {
    deps.cursorClient.configure({
      proximityThreshold: 250,
      onProximityEntered: (identity: any, positions: any) => {
        followManager.onProximityEntered(identity, positions);
      },
      onProximityLeft: (connectionId: string) => {
        followManager.onProximityLeft(connectionId);
      },
    });
  }

  // Domain-wide lobby for cross-page awareness
  let lobbyPresence = deps.presence; // fallback to page presence if lobby unavailable
  if (typeof deps.createPresenceRoom === "function") {
    const lobby = deps.createPresenceRoom("lobby");
    const publishLobbyPage = () => {
      lobby.presence.setMyPresence("online", true);
      if (
        document.visibilityState !== "visible" ||
        !isWikipediaPortalArticleUrl(location.href)
      ) {
        lobby.presence.setMyPresence("page", null);
        return;
      }
      lobby.presence.setMyPresence("page", {
        url: location.href,
        title: document.title.replace(/ - Wikipedia$/, ""),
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
    // skip it so they stop keeping the lobby room awake; becoming visible
    // publishes again through the visibilitychange listener.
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

  // === Tab-focus dimming for remote cursors ===
  // Broadcast our own focused state so peers can dim our cursor when our tab
  // isn't active. Receive peers' focused state and feed it to a getCursorStyle
  // closure that dims unfocused cursors.
  const unfocusedPeers = new Set<string>();

  function broadcastFocused() {
    const focused = document.hasFocus() && document.visibilityState === "visible";
    deps.presence.setMyPresence("focused", focused);
  }

  if (deps.cursorClient) {
    const cursorClient = deps.cursorClient;
    cursorClient.configure({
      getCursorStyle: (presence: any) => {
        const pid = presence?.playerIdentity?.publicKey;
        if (pid && unfocusedPeers.has(pid)) {
          return { opacity: "0.3", filter: "grayscale(0.7)" };
        }
        return {};
      },
    });

    const unsubFocused = deps.presence.onPresenceChange("focused", (presences) => {
      const myPid = deps.presence.getMyIdentity().publicKey;
      unfocusedPeers.clear();
      presences.forEach((view, pid) => {
        if (pid === myPid) return;
        const raw = (view as Record<string, unknown>).focused;
        // Treat missing/undefined as focused (be lenient — peer may not broadcast)
        if (raw === false) unfocusedPeers.add(pid);
      });
      // Re-apply styles so peers that came back into focus get their dim cleared
      // and peers that just blurred get dimmed.
      cursorClient.refreshCursorStyles?.();
    });
    cleanups.push(unsubFocused);

    broadcastFocused();
    window.addEventListener("focus", broadcastFocused);
    window.addEventListener("blur", broadcastFocused);
    document.addEventListener("visibilitychange", broadcastFocused);
    cleanups.push(() => {
      window.removeEventListener("focus", broadcastFocused);
      window.removeEventListener("blur", broadcastFocused);
      document.removeEventListener("visibilitychange", broadcastFocused);
    });
  }

  const { WikipediaLiveSelections } = await import("../features/WikipediaLiveSelections");
  const liveSelections = new WikipediaLiveSelections(deps.presence, deps.playerColor);
  liveSelections.init();
  cleanups.push(() => liveSelections.destroy());

  // === Chat: per-article live chat, wired to the presence pill ===
  const { initSiteChat } = await import("../features/siteChat");
  const chat = await initSiteChat({
    presence: deps.presence,
    cursorClient: deps.cursorClient,
    title: wikipediaPageLabel(),
    currentArticleName: currentWikipediaArticleName(),
  });

  // Ambient presence count + jump-to-someone + chat toggle
  const { PresenceCountPill } = await import("../features/PresenceCountPill");
  const presencePill = new PresenceCountPill(
    deps.presence,
    lobbyPresence,
    chat.toggle,
  );
  presencePill.init();
  cleanups.push(() => presencePill.destroy());
  chat.attachPill(presencePill);
  cleanups.push(chat.destroy);

  // Broadcast navigatingTo on Wikipedia article link clicks.
  // Only delay navigation when someone is following — solo users get instant clicks.
  const onClick = (e: MouseEvent) => {
    if (!isPlainPrimaryClick(e)) return;
    const link = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
    if (!link || !link.href || link.target === "_blank") return;

    try {
      const url = new URL(link.href);
      if (url.origin !== location.origin) return;
      if (!isWikiArticleUrl(url.href)) return;

      if (followManager.hasFollowers()) {
        // Delay navigation so followers see the navigatingTo awareness update
        e.preventDefault();
        deps.presence.setMyPresence("navigatingTo", {
          url: url.href,
          title: link.textContent?.trim().slice(0, 100) ?? url.pathname,
        });
        setTimeout(() => {
          window.location.href = url.href;
        }, 200);
      }
    } catch { /* ignore invalid URLs */ }
  };
  document.addEventListener("click", onClick, { capture: true });
  cleanups.push(() => document.removeEventListener("click", onClick, { capture: true }));

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
