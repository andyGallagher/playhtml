// ABOUTME: Tests for the Bandcamp radio helpers: reading page tracks and choosing what is on air.
// ABOUTME: Covers rejection of untrusted broadcast fields and newest-unfinished-wins selection.

import { describe, expect, it } from "vitest";
import {
  parseBroadcast,
  pickCurrentBroadcast,
  tracksFromTralbum,
} from "../features/BandcampRadio";

const STREAM = "https://t4.bcbits.com/stream/abc/mp3-128/1?p=0&ts=1&t=2&token=3";

function broadcast(overrides: Record<string, unknown> = {}) {
  return {
    id: "b1",
    title: "Lagrange",
    artist: "gyrofield",
    streamUrl: STREAM,
    pageUrl: "https://gyrofield.bandcamp.com/track/lagrange",
    durationSec: 340,
    startedAt: 1_000_000,
    ...overrides,
  };
}

describe("tracksFromTralbum", () => {
  it("reads streamable tracks and resolves their page links", () => {
    const raw = JSON.stringify({
      artist: "gyrofield",
      trackinfo: [
        { title: "Birdsong", track_num: 1, duration: 54.7, title_link: "/track/birdsong", file: { "mp3-128": STREAM } },
        { title: "Unreleased", track_num: 2, duration: 100, title_link: "/track/unreleased", file: null },
        { title: "Guest", artist: "someone else", track_num: 3, duration: 200, title_link: "/track/guest", file: { "mp3-128": STREAM } },
      ],
    });
    expect(tracksFromTralbum(raw, "https://gyrofield.bandcamp.com/album/great-jobs")).toEqual([
      { trackNum: 1, title: "Birdsong", artist: "gyrofield", streamUrl: STREAM, pageUrl: "https://gyrofield.bandcamp.com/track/birdsong", durationSec: 54.7 },
      { trackNum: 3, title: "Guest", artist: "someone else", streamUrl: STREAM, pageUrl: "https://gyrofield.bandcamp.com/track/guest", durationSec: 200 },
    ]);
  });

  it("returns nothing for missing or malformed data", () => {
    expect(tracksFromTralbum(null, "https://a.bandcamp.com/")).toEqual([]);
    expect(tracksFromTralbum("{not json", "https://a.bandcamp.com/")).toEqual([]);
    expect(tracksFromTralbum("{}", "https://a.bandcamp.com/")).toEqual([]);
  });
});

describe("parseBroadcast", () => {
  it("accepts a well-formed broadcast", () => {
    expect(parseBroadcast(broadcast())).toEqual(broadcast());
  });

  it("refuses streams that are not on Bandcamp's media host", () => {
    for (const streamUrl of [
      "https://evil.example/song.mp3",
      "http://t4.bcbits.com/stream/x",
      "https://bcbits.com.evil.example/x",
      "javascript:alert(1)",
      42,
    ]) {
      expect(parseBroadcast(broadcast({ streamUrl }))).toBeNull();
    }
  });

  it("drops a page link that is not a Bandcamp https URL", () => {
    expect(parseBroadcast(broadcast({ pageUrl: "javascript:alert(1)" }))?.pageUrl).toBeNull();
    expect(parseBroadcast(broadcast({ pageUrl: "https://evil.example/" }))?.pageUrl).toBeNull();
  });

  it("refuses broadcasts with missing or nonsensical fields", () => {
    expect(parseBroadcast(null)).toBeNull();
    expect(parseBroadcast(broadcast({ title: "  " }))).toBeNull();
    expect(parseBroadcast(broadcast({ durationSec: 0 }))).toBeNull();
    expect(parseBroadcast(broadcast({ startedAt: "now" }))).toBeNull();
  });
});

describe("pickCurrentBroadcast", () => {
  it("plays the most recently started broadcast that has not finished", () => {
    const presences = new Map<string, unknown>([
      ["a", { radio: broadcast({ id: "older", startedAt: 1_000_000 }) }],
      ["b", { isMe: true, radio: broadcast({ id: "newer", startedAt: 1_060_000 }) }],
      ["c", { radio: broadcast({ id: "finished", startedAt: 1_100_000, durationSec: 10 }) }],
      ["d", { radio: { title: "junk" } }],
      ["e", {}],
    ]);
    const current = pickCurrentBroadcast(presences, 1_200_000);
    expect(current?.broadcast.id).toBe("newer");
    expect(current?.isMine).toBe(true);
  });

  it("is silent once every broadcast has run its length", () => {
    const presences = new Map<string, unknown>([["a", { radio: broadcast() }]]);
    expect(pickCurrentBroadcast(presences, 1_000_000 + 341_000)).toBeNull();
  });
});
