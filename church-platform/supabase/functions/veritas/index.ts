// Veritas Logos as a source for game night questions. Reads the public data files of the Veritas Logos site
// (VERITAS_URL, https://veritaslogos.com unless set) and keeps them in memory while the function stays warm.
// For people who can host game nights at the church:
//   { action: "search", churchId, type, q }   specific people, places, stories, church history, topics or timeline
//   { action: "material", churchId, sources, picks, level, count }
//        short source cards for the drafting AI to write questions from, with the credit lines to show
// Nothing here writes to Veritas Logos; it only reads what its site already publishes.
import { caller, can, env, fail, handle, json } from "../_shared/util.ts";
import { material, search, unpack, type Level } from "./material.ts";

const BASE = () => env("VERITAS_URL", "https://veritaslogos.com").replace(/\/$/, "");
const files = new Map<string, Promise<unknown>>();
/** A Veritas Logos data file, fetched once and kept. A failed fetch is tried again next time. */
function load(path: string) {
  if (!files.has(path)) {
    files.set(path, fetch(`${BASE()}/${path}`).then(async (r) => {
      if (!r.ok) throw new Error(`Veritas Logos answered ${r.status} for ${path}`);
      return unpack(await r.text());
    }).catch((e) => { files.delete(path); throw e; }));
  }
  return files.get(path)!;
}
const LEVELS = ["kids", "easy", "medium", "hard", "mixed"];

handle(async (req) => {
  const body = await req.json().catch(() => ({}));
  const { user, client } = await caller(req);
  if (!user) return fail("Sign in first", 401);
  const churchId = String(body.churchId || "");
  if (!(await can(client, churchId, "host.games")) && !(await can(client, churchId, "manage.church"))) return fail("This is for people who host game nights.", 403);
  try {
    if (body.action === "search") return json({ results: await search(load, String(body.type || ""), String(body.q || "").slice(0, 60)) });
    if (body.action === "material") {
      const level = (LEVELS.includes(body.level) ? body.level : "mixed") as Level;
      const out = await material(load, { sources: Array.isArray(body.sources) ? body.sources.map(String) : [], picks: Array.isArray(body.picks) ? body.picks.slice(0, 30).map((p: { type: unknown; id: unknown }) => ({ type: String(p?.type || ""), id: String(p?.id || "").slice(0, 80) })) : [],
        level, count: Number(body.count) || 8 });
      return json(out);
    }
    return fail("Unknown action");
  } catch (e) {
    console.error(e);
    return fail("Veritas Logos couldn't be reached just now. Try again in a minute.", 502);
  }
});
