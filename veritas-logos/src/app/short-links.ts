/**
 * Short share links. A signed-in teacher saves a read-only copy of a guide under a short code on the account service
 * (table shared_guides); anyone with the link opens it through get_shared_guide, without signing in. The owner can stop
 * sharing at any time. Anyone can report a link, which hides it until the site owner reviews it.
 */
import type { Guide } from "../core/guide";
import { ACCOUNTS_ON, account } from "./account";
import { appBase } from "./files";

const cfg = (window as any).VERITAS_CONFIG?.accounts as { url?: string; key?: string } | undefined;
/** True where short links can be made and opened: the website with accounts set up. */
export const SHORT_LINKS_ON = ACCOUNTS_ON;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export function newShortCode(length = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}
export const shortLinkUrl = (code: string) => `${appBase()}#s-${code}`;

/** Leader notes are the sections a guide marks for the leader; a shared copy can leave them out. */
export const isLeaderNote = (heading: string) => /^leader notes?\b/i.test(heading.trim());
export function withoutLeaderNotes(guide: Guide): Guide {
  return { ...guide, sections: guide.sections.filter((s) => !isLeaderNote(s.heading)) };
}

/** Saves a short link for the guide and returns its address. */
export async function createShortLink(guide: Guide, withNotes: boolean): Promise<string> {
  const copy = withNotes ? guide : withoutLeaderNotes(guide);
  for (let tries = 0; ; tries++) {
    const code = newShortCode();
    try {
      await account().shares.create(code, guide.title, copy, withNotes);
      return code;
    } catch (e) {
      if (tries < 2 && /duplicate|already exists/i.test(String((e as Error)?.message))) continue;
      throw e;
    }
  }
}

async function rpc<T>(fn: string, body: unknown): Promise<T> {
  if (!cfg?.url || !cfg.key) throw new Error("Short links aren't available on this copy of Veritas Logos.");
  const res = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Couldn't reach Veritas Logos. Check your connection and try again.");
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Opens a short link. Null when it doesn't exist, was taken down, or was reported. */
export async function openShortLink(code: string): Promise<{ title: string; guide: unknown; createdAt: string } | null> {
  if (!/^[A-Za-z0-9]{8,16}$/.test(code)) return null;
  const rows = await rpc<{ title: string; guide: unknown; created_at: string }[]>("get_shared_guide", { p_code: code });
  const r = rows?.[0];
  return r ? { title: r.title, guide: r.guide, createdAt: r.created_at } : null;
}

export const reportShortLink = (code: string, reason: string) => rpc<null>("report_shared_guide", { p_code: code, p_reason: reason.slice(0, 1000) });
