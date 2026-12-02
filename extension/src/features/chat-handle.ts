// ABOUTME: Reads and changes the background-owned chat names, one kind per supported site.
// ABOUTME: Relays storage changes so every open tab of a site stays in sync.

import browser from "webextension-polyfill";
import { normalizeBandcampUrl } from "../utils/bandcampUrl";

const STORAGE_KEY = "wiki_chat_handle";

function readHandleResponse(response: unknown): string {
  if (
    response &&
    typeof response === "object" &&
    typeof (response as { error?: unknown }).error === "string"
  ) {
    throw new Error((response as { error: string }).error);
  }
  if (
    !response ||
    typeof response !== "object" ||
    typeof (response as { handle?: unknown }).handle !== "string"
  ) {
    throw new Error("Chat name response is missing a handle.");
  }
  return (response as { handle: string }).handle;
}

export async function getOrCreateHandle(): Promise<string> {
  return readHandleResponse(
    await browser.runtime.sendMessage({
      type: "GET_OR_CREATE_WIKIPEDIA_HANDLE",
    }),
  );
}

export async function rerollHandle(): Promise<string> {
  return readHandleResponse(
    await browser.runtime.sendMessage({ type: "REROLL_WIKIPEDIA_HANDLE" }),
  );
}

export async function setHandle(title: string): Promise<string> {
  return readHandleResponse(
    await browser.runtime.sendMessage({
      type: "SET_WIKIPEDIA_HANDLE",
      title,
    }),
  );
}

export function onHandleChange(listener: (handle: string) => void): () => void {
  const handleStorageChange = (
    changes: Record<string, { newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== "local") return;
    const next = changes[STORAGE_KEY]?.newValue;
    if (typeof next === "string" && next.length > 0) listener(next);
  };
  browser.storage.onChanged.addListener(handleStorageChange);
  return () => browser.storage.onChanged.removeListener(handleStorageChange);
}

// A chat name and, when the name is a thing with its own page, a link to it.
export interface ChatHandle {
  name: string;
  url: string | null;
}

// Where a site's chat names come from. "wikipedia" names are article titles
// (linked and previewed by title); "bandcamp" names are releases with a URL.
export interface ChatHandleSource {
  kind: "wikipedia" | "bandcamp";
  getOrCreate: () => Promise<ChatHandle>;
  reroll: () => Promise<ChatHandle>;
  // Adopt the current page as the name; only sites that support it define this.
  setToPage?: (title: string) => Promise<ChatHandle>;
  onChange: (listener: (handle: ChatHandle) => void) => () => void;
}

export const wikipediaHandleSource: ChatHandleSource = {
  kind: "wikipedia",
  getOrCreate: async () => ({ name: await getOrCreateHandle(), url: null }),
  reroll: async () => ({ name: await rerollHandle(), url: null }),
  setToPage: async (title) => ({ name: await setHandle(title), url: null }),
  onChange: (listener) => onHandleChange((name) => listener({ name, url: null })),
};

const BANDCAMP_STORAGE_KEY = "bandcamp_chat_handle";

function readBandcampHandle(response: unknown): ChatHandle {
  const name = readHandleResponse(response);
  return {
    name,
    url: normalizeBandcampUrl((response as { url?: unknown }).url),
  };
}

export const bandcampHandleSource: ChatHandleSource = {
  kind: "bandcamp",
  getOrCreate: async () =>
    readBandcampHandle(
      await browser.runtime.sendMessage({ type: "GET_OR_CREATE_BANDCAMP_HANDLE" }),
    ),
  reroll: async () =>
    readBandcampHandle(
      await browser.runtime.sendMessage({ type: "REROLL_BANDCAMP_HANDLE" }),
    ),
  onChange: (listener) => {
    const handleStorageChange = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName !== "local") return;
      const next = changes[BANDCAMP_STORAGE_KEY]?.newValue as
        | { name?: unknown; url?: unknown }
        | undefined;
      if (!next || typeof next.name !== "string" || next.name.length === 0) return;
      listener({ name: next.name, url: normalizeBandcampUrl(next.url) });
    };
    browser.storage.onChanged.addListener(handleStorageChange);
    return () => browser.storage.onChanged.removeListener(handleStorageChange);
  },
};
