// ABOUTME: Bandcamp radio proof of concept: one shared station, one track at a time, newest wins.
// ABOUTME: Adds a broadcast button to track rows and an "on air" chip listeners use to tune in.

import browser from "webextension-polyfill";
import type { PresenceAPI } from "@playhtml/common";
import { injectShadow } from "../entrypoints/content/inject-ui";
import { normalizeBandcampUrl } from "../utils/bandcampUrl";

const PRESENCE_KEY = "radio";
// Our own broadcast and whether we are listening, kept so both survive moving
// between Bandcamp pages (every navigation is a fresh content script).
const BROADCAST_STORAGE_KEY = "bandcamp_radio_broadcast";
const TUNED_STORAGE_KEY = "bandcamp_radio_tuned";
const MAX_TEXT_LENGTH = 120;
const TICK_MS = 5_000;

export interface RadioBroadcast {
  id: string;
  title: string;
  artist: string;
  // Bandcamp's own stream for the track, as served to anyone on its page.
  streamUrl: string;
  pageUrl: string | null;
  durationSec: number;
  startedAt: number;
}

export interface PageTrack {
  trackNum: number;
  title: string;
  artist: string;
  streamUrl: string;
  pageUrl: string | null;
  durationSec: number;
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, MAX_TEXT_LENGTH) : "";
}

// Only Bandcamp's media host is ever handed to an <audio> element.
function normalizeStreamUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    if (!parsed.hostname.endsWith(".bcbits.com")) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

// Broadcasts arrive from other people's browsers, so every field is checked.
export function parseBroadcast(raw: unknown): RadioBroadcast | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const streamUrl = normalizeStreamUrl(value.streamUrl);
  const title = cleanText(value.title);
  if (!streamUrl || title.length === 0) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.startedAt !== "number" || !Number.isFinite(value.startedAt)) return null;
  if (
    typeof value.durationSec !== "number" ||
    !Number.isFinite(value.durationSec) ||
    value.durationSec <= 0
  ) {
    return null;
  }
  return {
    id: value.id.slice(0, 64),
    title,
    artist: cleanText(value.artist),
    streamUrl,
    pageUrl: normalizeBandcampUrl(value.pageUrl),
    durationSec: value.durationSec,
    startedAt: value.startedAt,
  };
}

function isOnAir(broadcast: RadioBroadcast, now: number): boolean {
  return now < broadcast.startedAt + broadcast.durationSec * 1000;
}

// The station plays whichever unfinished broadcast started most recently.
export function pickCurrentBroadcast(
  presences: Map<string, unknown>,
  now: number,
): { broadcast: RadioBroadcast; isMine: boolean } | null {
  let current: { broadcast: RadioBroadcast; isMine: boolean } | null = null;
  presences.forEach((view) => {
    const entry = view as Record<string, unknown> | null;
    const broadcast = parseBroadcast(entry?.[PRESENCE_KEY]);
    if (!broadcast || !isOnAir(broadcast, now)) return;
    if (!current || broadcast.startedAt > current.broadcast.startedAt) {
      current = { broadcast, isMine: entry?.isMe === true };
    }
  });
  return current;
}

// Reads the streamable tracks out of the JSON Bandcamp embeds in album and
// track pages (the `data-tralbum` attribute).
export function tracksFromTralbum(raw: string | null, pageHref: string): PageTrack[] {
  if (!raw) return [];
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return [];
  }
  if (!Array.isArray(data.trackinfo)) return [];
  const albumArtist = cleanText(data.artist);
  const tracks: PageTrack[] = [];
  for (const item of data.trackinfo) {
    const info = item as Record<string, unknown> | null;
    if (!info) continue;
    const streamUrl = normalizeStreamUrl(
      (info.file as Record<string, unknown> | null)?.["mp3-128"],
    );
    const title = cleanText(info.title);
    if (!streamUrl || title.length === 0) continue;
    if (typeof info.track_num !== "number") continue;
    if (typeof info.duration !== "number" || info.duration <= 0) continue;
    let pageUrl: string | null = null;
    try {
      pageUrl = normalizeBandcampUrl(
        new URL(
          typeof info.title_link === "string" ? info.title_link : pageHref,
          pageHref,
        ).href,
      );
    } catch {
      pageUrl = null;
    }
    tracks.push({
      trackNum: info.track_num,
      title,
      artist: cleanText(info.artist) || albumArtist,
      streamUrl,
      pageUrl,
      durationSec: info.duration,
    });
  }
  return tracks;
}

const BROADCAST_ICON = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
  <circle cx="8" cy="8" r="1.8" fill="currentColor"/>
  <path d="M4.8 4.8a4.5 4.5 0 0 0 0 6.4M11.2 4.8a4.5 4.5 0 0 1 0 6.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
  <path d="M2.6 2.6a7.6 7.6 0 0 0 0 10.8M13.4 2.6a7.6 7.6 0 0 1 0 10.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
</svg>`;

const ROW_BUTTON_CSS = `
:host { all: initial; display: inline-block; vertical-align: middle; margin-left: 6px; }
button {
  width: 22px; height: 22px; padding: 0;
  display: inline-flex; align-items: center; justify-content: center;
  background: #fff; color: #3d3833;
  border: 1px solid rgba(0, 0, 0, 0.35); border-radius: 2px;
  cursor: pointer;
}
button:hover { color: #c4724e; border-color: #c4724e; }
button[aria-pressed="true"] { background: #c4724e; border-color: #c4724e; color: #fff; }
`;

const CHIP_CSS = `
:host { all: initial; }
.chip {
  display: flex; align-items: center; gap: 6px;
  max-width: 340px;
  font-family: "Atkinson Hyperlegible", system-ui, sans-serif;
  font-size: 11px; color: #3d3833;
  background: rgba(250, 247, 242, 0.95);
  border: 1px solid rgba(196, 114, 78, 0.4);
  border-radius: 12px;
  padding: 4px 6px 4px 10px;
}
.icon { color: #c4724e; display: inline-flex; flex: 0 0 auto; }
.label { color: #8a8279; flex: 0 0 auto; }
.track {
  color: #3d3833; font-weight: 600; text-decoration: none;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
}
a.track:hover { text-decoration: underline; }
button {
  flex: 0 0 auto;
  font: inherit; color: #c4724e; cursor: pointer;
  background: rgba(196, 114, 78, 0.12);
  border: none; border-radius: 8px; padding: 2px 8px;
}
button:hover { background: rgba(196, 114, 78, 0.22); }
`;

interface RowButton {
  host: HTMLElement;
  button: HTMLButtonElement;
  track: PageTrack;
}

export class BandcampRadio {
  private cleanups: (() => void)[] = [];
  private rowButtons: RowButton[] = [];
  private chip: { host: HTMLElement; root: HTMLElement } | null = null;
  private audio: HTMLAudioElement | null = null;
  private playingId: string | null = null;
  private tuned = false;
  private current: { broadcast: RadioBroadcast; isMine: boolean } | null = null;

  // `lobby` must be the Bandcamp-wide lobby presence, so the station is the
  // same on every artist's pages.
  constructor(private lobby: PresenceAPI) {}

  async init(): Promise<void> {
    const stored = (await browser.storage.local
      .get([BROADCAST_STORAGE_KEY, TUNED_STORAGE_KEY])
      .catch(() => ({}))) as Record<string, unknown>;
    this.tuned = stored[TUNED_STORAGE_KEY] === true;

    // Put our own unfinished broadcast back on air after a page change.
    const mine = parseBroadcast(stored[BROADCAST_STORAGE_KEY]);
    if (mine && isOnAir(mine, Date.now())) {
      this.lobby.setMyPresence(PRESENCE_KEY, mine);
    }

    this.addRowButtons();

    this.cleanups.push(
      this.lobby.onPresenceChange(PRESENCE_KEY, () => this.refresh()),
    );
    const tick = window.setInterval(() => this.refresh(), TICK_MS);
    this.cleanups.push(() => window.clearInterval(tick));
    this.refresh();
  }

  destroy(): void {
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups = [];
    for (const row of this.rowButtons) row.host.remove();
    this.rowButtons = [];
    this.chip?.host.remove();
    this.chip = null;
    this.audio?.pause();
    this.audio = null;
  }

  private addRowButtons(): void {
    const tracks = tracksFromTralbum(
      document.querySelector("script[data-tralbum]")?.getAttribute("data-tralbum") ??
        null,
      location.href,
    );
    if (tracks.length === 0) return;
    const rows = document.querySelectorAll<HTMLElement>(
      "#track_table tr.track_row_view",
    );
    rows.forEach((row) => {
      const trackNum = Number(/tracknum=(\d+)/.exec(row.getAttribute("rel") ?? "")?.[1]);
      const track = tracks.find((candidate) => candidate.trackNum === trackNum);
      const cell = row.querySelector<HTMLElement>("td.play-col");
      if (!track || !cell) return;

      const host = document.createElement("span");
      host.dataset.wwoRadioBroadcast = String(track.trackNum);
      const shadow = host.attachShadow({ mode: "closed" });
      const style = document.createElement("style");
      style.textContent = ROW_BUTTON_CSS;
      const button = document.createElement("button");
      button.type = "button";
      button.innerHTML = BROADCAST_ICON;
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.broadcast(track);
      });
      shadow.append(style, button);
      // Keep Bandcamp's play button and ours on one line.
      cell.style.whiteSpace = "nowrap";
      const playButton = cell.querySelector<HTMLElement>("a");
      if (playButton) playButton.style.display = "inline-block";
      if (playButton) playButton.style.verticalAlign = "middle";
      cell.appendChild(host);
      this.rowButtons.push({ host, button, track });
    });
  }

  private broadcast(track: PageTrack): void {
    const broadcast: RadioBroadcast = {
      id: crypto.randomUUID(),
      title: track.title,
      artist: track.artist,
      streamUrl: track.streamUrl,
      pageUrl: track.pageUrl,
      durationSec: track.durationSec,
      startedAt: Date.now(),
    };
    this.lobby.setMyPresence(PRESENCE_KEY, broadcast);
    void browser.storage.local.set({ [BROADCAST_STORAGE_KEY]: broadcast });
    this.refresh();
  }

  private endMyBroadcast(): void {
    this.lobby.setMyPresence(PRESENCE_KEY, null);
    void browser.storage.local.remove(BROADCAST_STORAGE_KEY);
    this.refresh();
  }

  private setTuned(tuned: boolean): void {
    this.tuned = tuned;
    void browser.storage.local.set({ [TUNED_STORAGE_KEY]: tuned });
    if (!tuned) {
      this.audio?.pause();
      this.playingId = null;
    }
    this.refresh();
  }

  private refresh(): void {
    this.current = pickCurrentBroadcast(
      this.lobby.getPresences() as Map<string, unknown>,
      Date.now(),
    );
    this.syncAudio();
    this.renderChip();
    this.renderRowButtons();
  }

  // Follows the station: a new broadcast replaces whatever was playing. When
  // the station goes quiet the track already playing is left to finish.
  private syncAudio(): void {
    const current = this.current;
    if (!this.tuned || !current || current.isMine) return;
    if (current.broadcast.id === this.playingId) return;
    this.playingId = current.broadcast.id;

    // Bandcamp's own player would otherwise play over the station.
    document.querySelectorAll("audio").forEach((element) => element.pause());

    this.audio?.pause();
    const audio = new Audio(current.broadcast.streamUrl);
    this.audio = audio;
    // Join where the broadcaster is, like a radio, not from the start.
    const elapsedSec = Math.max(0, (Date.now() - current.broadcast.startedAt) / 1000);
    audio.addEventListener(
      "loadedmetadata",
      () => {
        if (elapsedSec < audio.duration) audio.currentTime = elapsedSec;
      },
      { once: true },
    );
    audio.play().catch((error: unknown) => {
      // Browsers refuse sound without a click on this page (for example right
      // after a navigation). Drop back to the "listen" button.
      if (this.audio !== audio) return;
      console.warn("[we-were-online] radio could not start playing:", error);
      this.tuned = false;
      this.playingId = null;
      this.renderChip();
    });
  }

  private renderRowButtons(): void {
    const mine = this.current?.isMine ? this.current.broadcast : null;
    for (const row of this.rowButtons) {
      const onAir = mine !== null && mine.streamUrl === row.track.streamUrl;
      row.button.setAttribute("aria-pressed", String(onAir));
      const label = onAir
        ? `${row.track.title} is on the radio`
        : `Broadcast ${row.track.title} on the radio`;
      row.button.title = label;
      row.button.setAttribute("aria-label", label);
    }
  }

  private renderChip(): void {
    const current = this.current;
    if (!current) {
      this.chip?.host.remove();
      this.chip = null;
      return;
    }
    if (!this.chip) {
      const { host, shadow } = injectShadow({
        hostId: "wewere-bandcamp-radio",
        hostStyle: "position:fixed;bottom:16px;left:16px;z-index:2147483640;",
        css: CHIP_CSS,
      });
      const root = document.createElement("div");
      root.className = "chip";
      shadow.appendChild(root);
      this.chip = { host, root };
    }
    const { host, root } = this.chip;
    const { broadcast, isMine } = current;
    const listening = this.tuned && !isMine;
    // Readable from outside the closed shadow root.
    host.dataset.wwoRadio = isMine ? "broadcasting" : listening ? "listening" : "idle";
    host.dataset.wwoRadioTrack = broadcast.title;

    root.textContent = "";
    const icon = document.createElement("span");
    icon.className = "icon";
    icon.innerHTML = BROADCAST_ICON;
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = isMine ? "you're on playset radio" : "on air";

    const name = broadcast.artist
      ? `${broadcast.title} — ${broadcast.artist}`
      : broadcast.title;
    let track: HTMLElement;
    if (broadcast.pageUrl) {
      const link = document.createElement("a");
      link.href = broadcast.pageUrl;
      track = link;
    } else {
      track = document.createElement("span");
    }
    track.className = "track";
    track.textContent = name;
    track.title = name;

    const action = document.createElement("button");
    action.type = "button";
    if (isMine) {
      action.textContent = "end";
      action.addEventListener("click", () => this.endMyBroadcast());
    } else {
      action.textContent = listening ? "stop" : "listen";
      action.addEventListener("click", () => this.setTuned(!listening));
    }
    root.append(icon, label, track, action);
  }
}
