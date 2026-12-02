// ABOUTME: Tests for the Bandcamp chat name: picking releases out of the recent-sales feed.
// ABOUTME: Covers feed filtering, link cleanup, persistence, and the failed-fetch fallback.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import browser from "webextension-polyfill";
import {
  _resetBandcampHandleForTest,
  getOrCreateBandcampHandle,
  releasesFromSalesFeed,
  rerollBandcampHandle,
} from "../storage/bandcampHandle";

const feed = {
  feed_data: {
    events: [
      {
        items: [
          { item_type: "a", item_description: "Quiet Hours", url: "//someartist.bandcamp.com/album/quiet-hours" },
          { item_type: "p", item_description: "Quiet Hours (CD)", url: "//someartist.bandcamp.com/album/quiet-hours" },
        ],
      },
      {
        items: [
          { item_type: "t", item_description: "  Night Bus  ", url: "https://music.customdomain.example/track/night-bus" },
          { item_type: "a", item_description: "", url: "//x.bandcamp.com/album/untitled" },
        ],
      },
      { items: "not a list" },
    ],
  },
};

describe("releasesFromSalesFeed", () => {
  it("keeps albums and tracks, skips merch and untitled items", () => {
    expect(releasesFromSalesFeed(feed)).toEqual([
      { name: "Quiet Hours", url: "https://someartist.bandcamp.com/album/quiet-hours" },
      // Releases on an artist's own domain keep their name but lose the link.
      { name: "Night Bus", url: null },
    ]);
  });

  it("returns nothing for an unexpected response", () => {
    expect(releasesFromSalesFeed(null)).toEqual([]);
    expect(releasesFromSalesFeed({ feed_data: {} })).toEqual([]);
  });
});

describe("Bandcamp chat name storage", () => {
  let stored: Record<string, unknown>;

  beforeEach(() => {
    _resetBandcampHandleForTest();
    stored = {};
    vi.mocked(browser.storage.local.get).mockImplementation((async (key: string) => ({
      [key]: stored[key],
    })) as any);
    vi.mocked(browser.storage.local.set).mockImplementation((async (
      items: Record<string, unknown>,
    ) => {
      Object.assign(stored, items);
    }) as any);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rolls a release once and then reuses it", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => feed }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(Math, "random").mockReturnValue(0);

    const first = await getOrCreateBandcampHandle();
    const second = await getOrCreateBandcampHandle();

    expect(first).toEqual({
      name: "Quiet Hours",
      url: "https://someartist.bandcamp.com/album/quiet-hours",
    });
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(stored.bandcamp_chat_handle).toEqual(first);
  });

  it("falls back to Anonymous without saving when the feed is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));

    await expect(getOrCreateBandcampHandle()).resolves.toEqual({ name: "Anonymous", url: null });
    await expect(rerollBandcampHandle()).resolves.toEqual({ name: "Anonymous", url: null });
    expect(stored.bandcamp_chat_handle).toBeUndefined();
  });
});
