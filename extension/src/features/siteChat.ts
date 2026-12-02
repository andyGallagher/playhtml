// ABOUTME: Mounts live page chat for a supported site: manager, floating panel, "/" key, cursor echoes.
// ABOUTME: Shared by the site modules in custom-sites; the caller owns the presence pill.

import type { PresenceAPI } from "@playhtml/common";
import type { ChatHandleSource } from "./chat-handle";
import { registerExtensionShadowRoot } from "./extensionPageUi";

const CHAT_PANEL_CSS = `
:host { all: initial; }
.chat-panel {
  width: 240px;
  max-height: 280px;
  background: #faf7f2;
  border: 1px solid rgba(90, 78, 65, 0.2);
  border-radius: 6px;
  box-shadow: 2px 4px 14px rgba(0,0,0,0.1);
  overflow: hidden;
  font-family: "Atkinson Hyperlegible", system-ui, sans-serif;
  font-size: 12px;
  color: #3d3833;
  display: flex;
  flex-direction: column;
  position: relative;
}
.chat-panel::after {
  content: "";
  position: absolute;
  right: 16px;
  bottom: -6px;
  width: 10px; height: 10px;
  background: #faf7f2;
  border-right: 1px solid rgba(90, 78, 65, 0.2);
  border-bottom: 1px solid rgba(90, 78, 65, 0.2);
  transform: rotate(45deg);
}
.chat-titlebar {
  background: rgba(196, 114, 78, 0.08);
  border-bottom: 1px solid rgba(90, 78, 65, 0.1);
  padding: 5px 8px;
  font-size: 11px;
  display: flex; justify-content: space-between; align-items: center;
}
.chat-title-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
.chat-close {
  background: none; border: none; cursor: pointer;
  color: #8a8279; font-size: 16px; line-height: 1; padding: 0 4px;
  font-weight: 700;
}
.chat-close:hover { color: #3d3833; }
.chat-name-strip {
  padding: 3px 8px;
  border-bottom: 1px solid rgba(90, 78, 65, 0.06);
  font-size: 11px;
  color: #8a8279;
  display: flex; align-items: center; gap: 5px;
}
.chat-name-strip .you-label strong { color: #3d3833; font-weight: 600; }
.chat-name-strip .chat-handle-link {
  color: #3d3833;
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: rgba(91, 141, 184, 0.5);
  text-underline-offset: 2px;
}
.chat-name-strip .chat-handle-link:hover {
  text-decoration-color: #5b8db8;
  color: #5b8db8;
}
.chat-name-strip .chat-name-actions {
  margin-left: auto;
  display: inline-flex; align-items: center; gap: 8px;
  flex: 0 0 auto;
}
.chat-name-strip .chat-be-page {
  background: none; border: none; cursor: pointer; padding: 0;
  color: #8a8279; display: inline-flex; align-items: center;
  transition: color 120ms ease;
}
.chat-name-strip .chat-be-page:hover { color: #5b8db8; }
.chat-name-strip .chat-reroll-dice {
  background: none; border: none; cursor: pointer; padding: 0;
  color: #8a8279; display: inline-flex; align-items: center;
  transition: color 120ms ease;
}
.chat-name-strip .chat-reroll-dice:hover { color: #5b8db8; }
.you-dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; flex: 0 0 auto; }
.chat-body {
  padding: 6px 8px;
  flex: 1 1 auto;
  overflow-y: auto;
  font-size: 12px;
  line-height: 1.45;
  min-height: 60px;
  max-height: 180px;
}
.chat-msg { margin-bottom: 3px; word-wrap: break-word; }
.chat-msg-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; vertical-align: middle; margin-right: 4px; }
.chat-msg-who { color: #5a4e41; font-weight: 600; }
a.chat-msg-who {
  text-decoration: underline;
  text-decoration-color: rgba(90, 78, 65, 0.3);
  text-underline-offset: 2px;
  cursor: pointer;
}
a.chat-msg-who:hover { color: #5b8db8; text-decoration-color: #5b8db8; }
.chat-msg-body { color: #3d3833; }

/* Wikipedia hovercard for article-name links */
.wiki-link-wrap { position: relative; }
.wiki-hovercard {
  position: fixed;
  z-index: 2147483646;
  width: 240px;
  max-height: 220px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: #faf7f2;
  border: 1px solid rgba(90, 78, 65, 0.25);
  border-radius: 5px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.15);
  font-family: "Atkinson Hyperlegible", system-ui, sans-serif;
  color: #3d3833;
  pointer-events: none;
}
.wiki-hovercard__thumb {
  width: 100%;
  height: 96px;
  object-fit: cover;
  display: block;
  border-bottom: 1px solid rgba(90, 78, 65, 0.12);
}
.wiki-hovercard__text { padding: 7px 9px 9px; display: flex; flex-direction: column; gap: 2px; }
.wiki-hovercard__title {
  font-family: "Lora", "Atkinson Hyperlegible", serif;
  font-weight: 700;
  font-size: 12.5px;
}
.wiki-hovercard__desc {
  font-size: 10px;
  color: #8a8279;
  font-style: italic;
}
.wiki-hovercard__extract {
  font-size: 11px;
  line-height: 1.4;
  color: #3d3833;
  margin-top: 2px;
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.chat-error {
  padding: 3px 8px;
  background: rgba(196, 114, 78, 0.08);
  color: #c4724e;
  font-size: 11px;
  border-top: 1px solid rgba(196, 114, 78, 0.2);
}
.chat-input-row {
  border-top: 1px solid rgba(90, 78, 65, 0.1);
  padding: 4px 8px;
  background: #f5f0e8;
  display: flex; align-items: center; gap: 5px;
}
.chat-input-row.has-error { background: rgba(196, 114, 78, 0.05); }
.chat-input {
  flex: 1 1 auto;
  border: none; background: transparent; outline: none;
  font-family: inherit; font-size: 12px; color: #3d3833;
  resize: none;
  min-height: 18px;
  max-height: 60px;
  line-height: 1.4;
}
.chat-input::placeholder { color: #b8b0a6; }
.chat-counter { font-size: 10px; color: #b8b0a6; }
`;

// True when a keyboard event target is a text input the user is typing into,
// so we don't hijack keys like "/" out from under them.
function isEditableTarget(el: HTMLElement | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return false;
}

/**
 * Returns a filter over chat presence batches that yields each message id
 * once, like ChatManager: the first (subscribe-time replay) batch only records
 * what peers already hold, and later batches skip messages already echoed.
 */
export function createChatEchoTracker(): (
  presences: Map<string, unknown>,
) => Array<{ pid: string; text: string; view: unknown }> {
  const echoedIds = new Set<string>();
  let seeded = false;
  return (presences) => {
    const seeding = !seeded;
    seeded = true;
    const echoes: Array<{ pid: string; text: string; view: unknown }> = [];
    presences.forEach((view, pid) => {
      const raw = (view as Record<string, unknown> | null)?.chat;
      if (!raw || typeof raw !== "object") return;
      const message = raw as Record<string, unknown>;
      if (typeof message.text !== "string" || typeof message.id !== "string") {
        return;
      }
      if (echoedIds.has(message.id)) return;
      echoedIds.add(message.id);
      if (!seeding) echoes.push({ pid, text: message.text, view });
    });
    return echoes;
  };
}

export interface SiteChatOptions {
  presence: PresenceAPI;
  cursorClient: any;
  // Shown in the panel's title bar: "chatting on <title>".
  title: string;
  // A Wikipedia article name the user may adopt as their chat name, when the
  // current page is one. Other sites pass null.
  currentArticleName: string | null;
  // Where chat names come from. Defaults to Wikipedia article names.
  handles?: ChatHandleSource;
}

export interface SiteChatPill {
  setChatOpen(open: boolean): void;
  setChatUnread(unread: boolean): void;
}

export interface SiteChat {
  toggle: () => void;
  // Keeps a presence pill's chat segment in step with open/unread state.
  attachPill: (pill: SiteChatPill) => void;
  destroy: () => void;
}

export async function initSiteChat(options: SiteChatOptions): Promise<SiteChat> {
  const { presence, cursorClient } = options;
  const cleanups: (() => void)[] = [];

  const { ChatManager } = await import("./ChatManager");
  const { ChatEchoRenderer } = await import("./chat-echo-renderer");
  const { injectShadowReact } = await import("../entrypoints/content/inject-ui");
  const { ChatPanel } = await import("../components/ChatPanel");

  const chatManager = new ChatManager(
    presence,
    options.title,
    options.currentArticleName,
    options.handles,
  );
  await chatManager.init();

  // Mount the chat panel only while open; tear down when closed.
  let panelUI: { render: (props: any) => void; destroy: () => void } | null = null;
  let pill: SiteChatPill | null = null;

  function buildPanelProps() {
    const s = chatManager.getState();
    return {
      messages: s.messages,
      handle: s.handle,
      handleUrl: s.handleUrl,
      nameKind: s.nameKind,
      myColor: s.myColor,
      articleTitle: s.articleTitle,
      currentArticleName: s.currentArticleName,
      sendError: s.sendError,
      focusNonce: s.focusNonce,
      onSend: (text: string) => { chatManager.send(text); },
      onClose: () => { chatManager.close(); },
      onReroll: () => { void chatManager.reroll(); },
      onUsePage: () => { void chatManager.useCurrentPage(); },
      onClearError: () => { chatManager.clearError(); },
    };
  }

  function syncPanel() {
    const state = chatManager.getState();
    if (state.isOpen && !panelUI) {
      const ui = injectShadowReact(ChatPanel as any, buildPanelProps(), {
        hostId: "wewere-chat-panel-host",
        hostStyle: "position:fixed;bottom:48px;right:16px;z-index:2147483639;",
        css: CHAT_PANEL_CSS,
      });
      // Page shortcuts (follow, emotes) must see typing in the closed root.
      const unregisterShadow = registerExtensionShadowRoot(
        ui.host,
        ui.container.getRootNode() as ShadowRoot,
      );
      panelUI = {
        render: ui.render,
        destroy: () => {
          unregisterShadow();
          ui.destroy();
        },
      };
    } else if (state.isOpen && panelUI) {
      panelUI.render(buildPanelProps());
    } else if (!state.isOpen && panelUI) {
      panelUI.destroy();
      panelUI = null;
    }
  }

  function syncPill() {
    const state = chatManager.getState();
    pill?.setChatOpen(state.isOpen);
    pill?.setChatUnread(state.unread);
  }

  cleanups.push(
    chatManager.subscribe(() => {
      syncPill();
      syncPanel();
    }),
  );
  cleanups.push(() => {
    panelUI?.destroy();
    panelUI = null;
    chatManager.destroy();
  });

  // "/" opens the chat (or focuses its input if already open) — never closes
  // it. Closing is Esc or the minimize button. Ignored while typing anywhere,
  // including our own chat input, where "/" should just type a slash.
  function onSlashKey(e: KeyboardEvent) {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (isEditableTarget(target)) return;
    // Events originating inside our chat panel's shadow root are retargeted to
    // the shadow host at the document level — guard against that too.
    if (target && target.id === "wewere-chat-panel-host") return;
    e.preventDefault();
    chatManager.openOrFocus();
  }
  document.addEventListener("keydown", onSlashKey);
  cleanups.push(() => document.removeEventListener("keydown", onSlashKey));

  // Cursor-anchored echo bubble for each message
  if (cursorClient) {
    const echoRenderer = new ChatEchoRenderer(cursorClient);
    const takeNewEchoes = createChatEchoTracker();
    const unsubEcho = presence.onPresenceChange("chat", (presences) => {
      for (const { pid, text, view } of takeNewEchoes(presences)) {
        const color =
          (view as any).playerIdentity?.playerStyle?.colorPalette?.[0] ?? "#c4724e";
        echoRenderer.setEcho(pid, text, color);
      }
    });
    cleanups.push(unsubEcho);
    cleanups.push(() => echoRenderer.destroy());
  }

  return {
    toggle: () => chatManager.toggle(),
    attachPill: (nextPill) => {
      pill = nextPill;
      syncPill();
    },
    destroy: () => {
      for (const cleanup of cleanups) cleanup();
    },
  };
}
