import { studioBase } from "./studio-base";

const storageKey = "gh0st-forkroom-workspace-v1";
const validKey = /^fr_guest_[0-9a-f]{64}$/;
let pendingKey: Promise<string> | undefined;
let memoryOnly = false;

function loadOrCreateKey() {
  let stored: string | null = null;
  try { stored = localStorage.getItem(storageKey); } catch {}
  if (stored && validKey.test(stored)) return stored;
  const random = crypto.getRandomValues(new Uint8Array(32));
  const key = "fr_guest_" + Array.from(random, n => n.toString(16).padStart(2, "0")).join("");
  try {
    localStorage.setItem(storageKey, key);
    memoryOnly = localStorage.getItem(storageKey) !== key;
  } catch { memoryOnly = true; }
  return key;
}

export function guestWorkspaceDurable() { return !memoryOnly; }

export async function workspaceFetch(query?: URLSearchParams, init: RequestInit = {}) {
  // The lock lets two newly opened tabs choose one shared browser workspace.
  pendingKey ??= navigator.locks
    ? navigator.locks.request(storageKey, loadOrCreateKey).catch(loadOrCreateKey)
    : Promise.resolve(loadOrCreateKey());
  const headers = new Headers(init.headers);
  const key = await pendingKey;
  if (studioBase === "/") headers.set("X-Forkroom-Guest", key);
  else headers.set("Authorization", "Bearer " + key);
  const path = studioBase + "api/workspace" + (query ? "?" + query.toString() : "");
  return fetch(path, {
    ...init, headers, credentials: studioBase === "/" ? "same-origin" : "omit",
    cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
  });
}
