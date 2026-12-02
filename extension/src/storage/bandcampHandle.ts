// ABOUTME: Owns the persisted Bandcamp chat name: a release someone recently bought.
// ABOUTME: Serializes reads and writes so simultaneous tabs share one name.

import browser from "webextension-polyfill";
import { containsProfanity } from "@movement/profanity";
import { normalizeBandcampUrl } from "../utils/bandcampUrl";

export const BANDCAMP_HANDLE_STORAGE_KEY = "bandcamp_chat_handle";
// The feed behind the "selling right now" strip on bandcamp.com.
const SALES_FEED_URL = "https://bandcamp.com/api/salesfeed/1/get_initial";
const MAX_NAME_LENGTH = 80;

export interface BandcampHandle {
  name: string;
  // Link to the release; null when the feed gave none on a Bandcamp host.
  url: string | null;
}

const FALLBACK: BandcampHandle = { name: "Anonymous", url: null };

let operations: Promise<void> = Promise.resolve();

export function _resetBandcampHandleForTest(): void {
  operations = Promise.resolve();
}

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = operations.then(operation, operation);
  operations = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export function isBandcampHandle(value: unknown): value is BandcampHandle {
  if (!value || typeof value !== "object") return false;
  const handle = value as Record<string, unknown>;
  return (
    typeof handle.name === "string" &&
    handle.name.length > 0 &&
    (handle.url === null || typeof handle.url === "string")
  );
}

// Albums and tracks from the feed, as chat names. Physical merch ("p") is
// skipped: its titles read like "Some Album (CD)" or "T-shirt".
export function releasesFromSalesFeed(feed: unknown): BandcampHandle[] {
  const events = (feed as { feed_data?: { events?: unknown } } | null)?.feed_data
    ?.events;
  if (!Array.isArray(events)) return [];
  const releases: BandcampHandle[] = [];
  for (const event of events) {
    const items = (event as { items?: unknown } | null)?.items;
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const sale = item as Record<string, unknown> | null;
      if (!sale || (sale.item_type !== "a" && sale.item_type !== "t")) continue;
      const title =
        typeof sale.item_description === "string"
          ? sale.item_description.trim().slice(0, MAX_NAME_LENGTH)
          : "";
      if (title.length === 0 || containsProfanity(title)) continue;
      releases.push({ name: title, url: normalizeBandcampUrl(sale.url) });
    }
  }
  return releases;
}

async function rollHandle(): Promise<BandcampHandle> {
  try {
    const response = await fetch(SALES_FEED_URL);
    if (!response.ok) return FALLBACK;
    const releases = releasesFromSalesFeed(await response.json());
    if (releases.length === 0) return FALLBACK;
    return releases[Math.floor(Math.random() * releases.length)];
  } catch {
    return FALLBACK;
  }
}

async function persistHandle(handle: BandcampHandle): Promise<BandcampHandle> {
  await browser.storage.local.set({ [BANDCAMP_HANDLE_STORAGE_KEY]: handle });
  return handle;
}

export function getOrCreateBandcampHandle(): Promise<BandcampHandle> {
  return enqueue(async () => {
    const stored = (await browser.storage.local.get(
      BANDCAMP_HANDLE_STORAGE_KEY,
    )) as Record<string, unknown>;
    const existing = stored[BANDCAMP_HANDLE_STORAGE_KEY];
    if (isBandcampHandle(existing)) return existing;
    const rolled = await rollHandle();
    // A failed roll is not saved, so the next page load tries the feed again.
    return rolled === FALLBACK ? rolled : persistHandle(rolled);
  });
}

export function rerollBandcampHandle(): Promise<BandcampHandle> {
  return enqueue(async () => {
    const rolled = await rollHandle();
    return rolled === FALLBACK ? rolled : persistHandle(rolled);
  });
}
