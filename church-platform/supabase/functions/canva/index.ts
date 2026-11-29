// Canva: a church links its Canva account, then staff open graphics in Canva and bring finished designs back.
// Uses the Canva Connect API (OAuth 2.0 with PKCE). Set as function secrets (see SETUP.md, "Canva"):
//   CANVA_CLIENT_ID, CANVA_CLIENT_SECRET  from the integration in Canva's Developer Portal
//   APP_URL                               where the app lives, for coming back after linking or editing
// In the Developer Portal, the redirect URL and the return navigation URL are both this function's address:
//   https://<project>.supabase.co/functions/v1/canva
//
// POST (signed in):  { op: "start" | "unlink" | "open" | "designs" | "export", churchId, ... }
// GET from Canva:    ?code&state            after the person approves the link
//                    ?correlation_jwt       when someone presses Return in the Canva editor
import { admin, caller, can, env, fail, handle, json } from "../_shared/util.ts";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

// The tests point this at a stand-in for Canva (test/canva.ts).
const API = env("CANVA_API_OVERRIDE") || "https://api.canva.com/rest/v1";
const SCOPES = "design:content:read design:content:write design:meta:read asset:read asset:write profile:read";
const self = () => `${env("SUPABASE_URL")}/functions/v1/canva`;
const appUrl = () => env("APP_URL").replace(/\/+$/, "");
const basic = () => "Basic " + btoa(`${env("CANVA_CLIENT_ID")}:${env("CANVA_CLIENT_SECRET")}`);
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Tokens = { access: string; refresh: string; exp: number };
const MAKERS = ["manage.church", "manage.integrations", "manage.page", "manage.content", "manage.sermons", "services.plan", "qr.create", "manage.classes", "manage.devices", "manage.locations"];

async function canAny(client: any, church: string, perms: string[]) {
  for (const p of perms) if (await can(client, church, p)) return true;
  return false;
}
/** Swaps a code or refresh token for new tokens. Each refresh token works once, so the new pair is saved right away. */
async function tokenCall(body: Record<string, string>): Promise<Tokens> {
  const r = await fetch(`${API}/oauth/token`, { method: "POST", headers: { Authorization: basic(), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) throw new Error(t.error_description || t.message || "Canva didn't accept the link. Link the account again.");
  return { access: t.access_token, refresh: t.refresh_token, exp: Date.now() + (t.expires_in || 3600) * 1000 };
}
async function saveTokens(db: any, church: string, t: Tokens) {
  const { error } = await db.rpc("integration_key_set", { c: church, p: "canva", s: JSON.stringify(t) });
  if (error) throw new Error(error.message);
}
/** A working access token for the church's linked account, refreshed when it's about to run out. */
async function access(db: any, church: string) {
  const { data } = await db.rpc("integration_key_get", { c: church, p: "canva" });
  if (!data) throw new Error("Canva isn't linked for this church. Link it under Graphics first.");
  let t: Tokens = JSON.parse(data);
  if (t.exp - Date.now() < 60_000) { t = await tokenCall({ grant_type: "refresh_token", refresh_token: t.refresh }); await saveTokens(db, church, t); }
  return t.access;
}
async function canva(token: string, path: string, init: RequestInit = {}) {
  const r = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error("Canva signed this church out. Link the account again under Graphics.");
  if (!r.ok) throw new Error(body.message || body.error?.message || `Canva said no (${r.status})`);
  return body;
}
/** Waits for an upload or export job to finish. */
async function waitFor(token: string, path: string, pick: (b: any) => any) {
  for (let i = 0; i < 40; i++) {
    const job = pick(await canva(token, path));
    if (job.status === "success") return job;
    if (job.status === "failed") throw new Error(job.error?.message || "Canva couldn't finish it");
    await sleep(i < 5 ? 600 : 1500);
  }
  throw new Error("Canva is taking a while. Try again in a minute.");
}
/** Adds where to come back to, so the Canva editor's Return button brings the person to this graphic. */
function withReturn(editUrl: string, state: string) {
  const ts = b64url(new TextEncoder().encode(JSON.stringify({ schema: "v1", return_navigation: { correlation_state: state.slice(0, 50) } })));
  return `${editUrl}${editUrl.includes("?") ? "&" : "?"}target_state=${ts}`;
}
const sameApp = (url: string) => { try { const u = new URL(url), a = new URL(appUrl() || url); return u.protocol === "https:" && u.host === a.host || u.hostname === "localhost" || u.hostname === "127.0.0.1"; } catch { return false; } };
const back = (to: string, note: string) => Response.redirect(`${to.split("#")[0]}#graphics-canva-${note}`, 302);

handle(async (req) => {
  if (!env("CANVA_CLIENT_ID") || !env("CANVA_CLIENT_SECRET")) return fail("Canva isn't set up for this app yet. Add CANVA_CLIENT_ID and CANVA_CLIENT_SECRET (see SETUP.md).", 501);
  const db = admin();

  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    // ----- Back from approving the link -----
    if (q.get("state")) {
      const { data: p } = await db.from("canva_pending").select("*").eq("state", q.get("state")).maybeSingle();
      if (!p) return new Response("This link has expired. Start again from Graphics in the app.", { status: 400 });
      await db.from("canva_pending").delete().eq("state", p.state);
      if (q.get("error") || !q.get("code")) return back(p.return_to, "cancelled");
      if (Date.now() - Date.parse(p.created_at) > 15 * 60_000) return back(p.return_to, "expired");
      const t = await tokenCall({ grant_type: "authorization_code", code: q.get("code")!, code_verifier: p.verifier, redirect_uri: self() });
      await saveTokens(db, p.church_id, t);
      const me = await canva(t.access, "/users/me/profile").catch(() => ({}));
      const { data: c } = await db.from("churches").select("data").eq("id", p.church_id).single();
      await db.from("churches").update({ data: { ...c!.data, canva: { name: me?.profile?.display_name || "Canva", linkedAt: new Date().toISOString(), by: p.user_id, app: p.return_to.split("#")[0] } } }).eq("id", p.church_id);
      return back(p.return_to, "linked");
    }
    // ----- Return button in the Canva editor -----
    if (q.get("correlation_jwt")) {
      const payload = await jwtVerify(q.get("correlation_jwt")!, createRemoteJWKSet(new URL(`${API}/connect/keys`)), { audience: env("CANVA_CLIENT_ID") }).then((r) => r.payload).catch(() => null);
      if (!payload) return new Response("This link back from Canva isn't valid. Your design is saved in Canva; open the app to bring it in.", { status: 400 });
      const state = String(payload.correlation_state || ""), design = String(payload.design_id || "");
      const [church, graphic] = state.split(".");
      const { data: c } = church ? await db.from("churches").select("data").eq("id", church).maybeSingle() : { data: null };
      const app = c?.data?.canva?.app || appUrl();
      if (!app) return new Response("Your design is saved in Canva. Open the app to bring it in.", { status: 200 });
      return Response.redirect(`${app.split("#")[0]}#canvaback-${encodeURIComponent(graphic || "new")}-${encodeURIComponent(design)}`, 302);
    }
    return fail("Nothing to do", 400);
  }

  const { user, client } = await caller(req);
  if (!user) return fail("Sign in first", 401);
  const body = await req.json();
  const church = String(body.churchId || "");
  if (!church) return fail("Which church?");

  if (body.op === "start" || body.op === "unlink") {
    if (!(await canAny(client, church, ["manage.church", "manage.integrations"]))) return fail("Ask someone who manages the church's integrations to link Canva", 403);
    if (body.op === "unlink") {
      const { data } = await db.rpc("integration_key_get", { c: church, p: "canva" });
      if (data) {
        const t: Tokens = JSON.parse(data);
        await fetch(`${API}/oauth/revoke`, { method: "POST", headers: { Authorization: basic(), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t.refresh }) }).catch(() => {});
      }
      await db.from("integration_keys").delete().eq("church_id", church).eq("provider", "canva");
      const { data: c } = await db.from("churches").select("data").eq("id", church).single();
      const { canva: _, ...rest } = c!.data || {};
      await db.from("churches").update({ data: rest }).eq("id", church);
      return json({ ok: true });
    }
    const returnTo = String(body.returnTo || "");
    if (!sameApp(returnTo)) return fail("That isn't this app's address");
    const verifier = random(48), state = random(24);
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    await db.from("canva_pending").delete().lt("created_at", new Date(Date.now() - 3600_000).toISOString());
    await db.from("canva_pending").insert({ state, church_id: church, user_id: user.id, verifier, return_to: returnTo });
    const u = new URL("https://www.canva.com/api/oauth/authorize");
    Object.entries({ client_id: env("CANVA_CLIENT_ID"), redirect_uri: self(), scope: SCOPES, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state })
      .forEach(([k, v]) => u.searchParams.set(k, v));
    return json({ url: u.toString() });
  }

  if (!(await canAny(client, church, MAKERS))) return fail("Your role doesn't include making graphics", 403);
  const token = await access(db, church);

  // ----- Open a graphic in Canva: as it is the first time, then the same design after that -----
  if (body.op === "open") {
    const state = `${church}.${String(body.graphicId || "new")}`;
    if (body.designId) {
      const d = await canva(token, `/designs/${encodeURIComponent(body.designId)}`).catch(() => null);
      if (d?.design?.urls?.edit_url) return json({ designId: d.design.id, editUrl: withReturn(d.design.urls.edit_url, state) });
    }
    const w = Math.max(40, Math.min(8000, Math.round(+body.width || 1080))), h = Math.max(40, Math.min(8000, Math.round(+body.height || 1080)));
    let asset_id: string | undefined;
    if (body.imageUrl) {
      const up = await canva(token, "/url-asset-uploads", { method: "POST", body: JSON.stringify({ name: String(body.title || "Graphic").slice(0, 255), url: String(body.imageUrl) }) });
      asset_id = (await waitFor(token, `/url-asset-uploads/${up.job.id}`, (b) => b.job)).asset?.id;
    }
    const made = await canva(token, "/designs", { method: "POST", body: JSON.stringify({ type: "type_and_asset", design_type: { type: "custom", width: w, height: h }, asset_id, title: String(body.title || "Church graphic").slice(0, 255) }) });
    return json({ designId: made.design.id, editUrl: withReturn(made.design.urls.edit_url, state) });
  }

  // ----- The church's Canva designs, newest first, to bring one in -----
  if (body.op === "designs") {
    const q = new URLSearchParams({ sort_by: "modified_descending", ownership: "any" });
    if (body.query) q.set("query", String(body.query).slice(0, 255));
    if (body.continuation) q.set("continuation", String(body.continuation));
    const r = await canva(token, `/designs?${q}`);
    return json({ continuation: r.continuation || null,
      items: (r.items || []).map((d: any) => ({ id: d.id, title: d.title || "Untitled", thumb: d.thumbnail?.url || "", width: d.thumbnail?.width, height: d.thumbnail?.height, updated: d.updated_at, pages: d.page_count || 1 })) });
  }

  // ----- A design as a picture, saved with the church's files -----
  if (body.op === "export") {
    const id = String(body.designId || ""); if (!id) return fail("Which design?");
    const page = Math.max(1, Math.round(+body.page || 1));
    const job = await canva(token, "/exports", { method: "POST", body: JSON.stringify({ design_id: id, format: { type: "png", pages: [page] } }) });
    const done = await waitFor(token, `/exports/${job.job.id}`, (b) => b.job);
    const file = await fetch(done.urls[0]);
    if (!file.ok) throw new Error("The picture from Canva didn't download");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const path = `${church}/canva/${id}-${page}-${Date.now()}.png`;
    const { error } = await db.storage.from("media").upload(path, bytes, { contentType: "image/png", upsert: false });
    if (error) throw new Error(error.message);
    const meta = await canva(token, `/designs/${encodeURIComponent(id)}`).catch(() => null);
    return json({ url: db.storage.from("media").getPublicUrl(path).data.publicUrl, title: meta?.design?.title || "", pages: meta?.design?.page_count || 1 });
  }
  return fail("Nothing to do");
});
