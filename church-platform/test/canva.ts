// Runs the canva server function against stand-ins for Supabase and Canva: linking with PKCE, opening a graphic in
// Canva, listing designs, bringing one back as a picture, the editor's Return button, unlinking, and who may do what.
// Run: deno run -A test/canva.ts   (needs Deno; nothing leaves this computer)
import { exportJWK, generateKeyPair, SignJWT } from "npm:jose@5.9.6";

const realServe = Deno.serve.bind(Deno);
let failures = 0;
const ok = (name: string, cond: unknown, detail?: unknown) => {
  if (cond) console.log(`ok   ${name}`);
  else { failures++; console.log(`FAIL ${name}`, detail === undefined ? "" : JSON.stringify(detail).slice(0, 500)); }
};
const sj = (status: number, body?: unknown, headers: Record<string, string> = {}) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const bearer = (req: Request) => (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");

// ---------------------------------------------------------------- Supabase stand-in
type Row = Record<string, any>;
const tables: Record<string, Row[]> = { churches: [], canva_pending: [], integration_keys: [] };
const vault = new Map<string, string>(), files = new Map<string, Uint8Array>();
const users: Record<string, { id: string; email: string }> = {}, perms: Record<string, string[]> = {};
function filtered(rows: Row[], q: URLSearchParams) {
  let out = rows;
  for (const [k, v] of q) {
    if (["select", "on_conflict", "order", "limit"].includes(k)) continue;
    if (v.startsWith("eq.")) out = out.filter((r) => String(r[k]) === v.slice(3));
    else if (v.startsWith("lt.")) out = out.filter((r) => String(r[k]) < v.slice(3));
  }
  return out;
}
const supabase = realServe({ port: 0, onListen() {} }, async (req) => {
  const u = new URL(req.url), p = u.pathname;
  if (p === "/auth/v1/user") { const who = users[bearer(req)]; return who ? sj(200, { ...who, aud: "authenticated", role: "authenticated" }) : sj(401, { msg: "bad token" }); }
  if (p.startsWith("/storage/v1/object/media/") && req.method === "POST") { files.set(p.slice("/storage/v1/object/media/".length), new Uint8Array(await req.arrayBuffer())); return sj(200, { Key: p }); }
  if (p.startsWith("/rest/v1/rpc/")) {
    const fn = p.slice(13), a = await req.json();
    if (fn === "can") { const who = users[bearer(req)]; return sj(200, !!who && (perms[who.id] || []).includes(a.perm)); }
    if (fn === "integration_key_get") return sj(200, vault.get(`${a.c}/${a.p}`) ?? null);
    if (fn === "integration_key_set") { vault.set(`${a.c}/${a.p}`, a.s); if (!tables.integration_keys.some((r) => r.church_id === a.c && r.provider === a.p)) tables.integration_keys.push({ church_id: a.c, provider: a.p }); return sj(204); }
    return sj(404, { message: `no rpc ${fn}` });
  }
  const table = p.replace("/rest/v1/", ""), rows = tables[table];
  if (!rows) return sj(404, { message: `no table ${table}` });
  const single = (req.headers.get("accept") || "").includes("vnd.pgrst.object");
  if (req.method === "GET") {
    const hit = filtered(rows, u.searchParams);
    if (single) return hit.length === 1 ? sj(200, hit[0]) : hit.length === 0 && u.searchParams.get("limit") !== null ? sj(200, null) : sj(406, { code: "PGRST116", message: `${hit.length} rows` });
    return sj(200, hit);
  }
  if (req.method === "POST") { for (const r of [].concat(await req.json()) as Row[]) rows.push({ created_at: new Date().toISOString(), ...r }); return sj(201); }
  if (req.method === "PATCH") { const body = await req.json(); filtered(rows, u.searchParams).forEach((r) => Object.assign(r, body)); return sj(204); }
  if (req.method === "DELETE") {
    const gone = new Set(filtered(rows, u.searchParams));
    tables[table] = rows.filter((r) => !gone.has(r));
    if (table === "integration_keys") gone.forEach((r) => vault.delete(`${r.church_id}/${r.provider}`));
    return sj(204);
  }
  return sj(405);
});

// ---------------------------------------------------------------- Canva stand-in
const { publicKey, privateKey } = await generateKeyPair("RS256");
const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
const canva = { codes: new Map<string, string>(), access: "", refresh: "", n: 0, designs: [] as any[], uploads: [] as any[], exports: [] as any[], revoked: [] as string[], refreshed: 0, calls: [] as string[] };
const canvaApi = realServe({ port: 0, onListen() {} }, async (req) => {
  const u = new URL(req.url), p = u.pathname.replace(/^\/rest\/v1/, ""), text = await req.text();
  canva.calls.push(`${req.method} ${p}`);
  if (p === "/connect/keys") return sj(200, { keys: [jwk] });
  if (p === "/files/export.png") return new Response(new Uint8Array([137, 80, 78, 71, 1, 2, 3]), { headers: { "content-type": "image/png" } });
  if (p === "/oauth/token" || p === "/oauth/revoke") {
    if (req.headers.get("authorization") !== `Basic ${btoa("cid:csecret")}`) return sj(401, { error: "invalid_client" });
    const f = new URLSearchParams(text);
    if (p === "/oauth/revoke") { canva.revoked.push(f.get("token")!); return sj(200, {}); }
    if (f.get("grant_type") === "authorization_code") {
      const challenge = canva.codes.get(f.get("code")!);
      const got = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(f.get("code_verifier") || ""))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      if (!challenge || challenge !== got) return sj(400, { error: "invalid_grant", error_description: "The code verifier doesn't match" });
    } else if (f.get("grant_type") === "refresh_token") {
      if (f.get("refresh_token") !== canva.refresh) return sj(400, { error: "invalid_grant", error_description: "Refresh token already used" });
      canva.refreshed++;
    } else return sj(400, { error: "unsupported_grant_type" });
    canva.access = `acc-${++canva.n}`; canva.refresh = `ref-${canva.n}`;
    return sj(200, { access_token: canva.access, refresh_token: canva.refresh, expires_in: canva.n === 1 ? 1 : 14400, token_type: "Bearer" });
  }
  if (req.headers.get("authorization") !== `Bearer ${canva.access}`) return sj(401, { code: "invalid_access_token", message: "Access token is invalid" });
  const body = text ? JSON.parse(text) : null;
  if (p === "/users/me/profile") return sj(200, { profile: { display_name: "Grace Media Team" } });
  if (p === "/url-asset-uploads" && req.method === "POST") { const id = `up${canva.uploads.length + 1}`; canva.uploads.push({ id, ...body, polls: 0 }); return sj(200, { job: { id, status: "in_progress" } }); }
  const up = p.match(/^\/url-asset-uploads\/(.+)$/);
  if (up) { const j = canva.uploads.find((x) => x.id === up[1]); return sj(200, { job: j.polls++ ? { id: j.id, status: "success", asset: { id: `asset-${j.id}`, type: "image", name: j.name } } : { id: j.id, status: "in_progress" } }); }
  if (p === "/designs" && req.method === "POST") {
    const d = { id: `D${canva.designs.length + 1}`, title: body.title, request: body, page_count: 1, urls: { edit_url: `https://www.canva.com/api/design/tok${canva.designs.length + 1}/edit`, view_url: "x" }, updated_at: 1764400000, thumbnail: { url: "https://thumb/1.png", width: 400, height: 400 } };
    canva.designs.push(d); return sj(200, { design: d });
  }
  if (p === "/designs" && req.method === "GET") {
    const q = u.searchParams.get("query"), list = canva.designs.filter((d) => !q || d.title.toLowerCase().includes(q.toLowerCase()));
    return sj(200, { items: list, ...(list.length > 1 && !u.searchParams.get("continuation") ? { continuation: "next" } : {}) });
  }
  const one = p.match(/^\/designs\/([^/]+)$/);
  if (one) { const d = canva.designs.find((x) => x.id === one[1]); return d ? sj(200, { design: d }) : sj(404, { code: "design_not_found", message: "Design not found" }); }
  if (p === "/exports" && req.method === "POST") { const id = `ex${canva.exports.length + 1}`; canva.exports.push({ id, ...body }); return sj(200, { job: { id, status: "in_progress" } }); }
  const ex = p.match(/^\/exports\/(.+)$/);
  if (ex) return sj(200, { job: { id: ex[1], status: "success", urls: [`${canvaBase}/files/export.png`] } });
  return sj(404, { message: `no route ${req.method} ${p}` });
});
const canvaBase = `http://localhost:${canvaApi.addr.port}/rest/v1`;

// ---------------------------------------------------------------- The function
const sbUrl = `http://localhost:${supabase.addr.port}`;
Deno.env.set("SUPABASE_URL", sbUrl);
Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: "sb_secret_test" }));
Deno.env.set("SUPABASE_PUBLISHABLE_KEYS", JSON.stringify({ default: "sb_publishable_test" }));
Deno.env.set("APP_URL", "https://example.org/Apps/");
Deno.env.set("CANVA_API_OVERRIDE", canvaBase);
let handler: (req: Request) => Response | Promise<Response> = () => new Response();
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (a: any, b: any) => { handler = typeof a === "function" ? a : b; return { finished: Promise.resolve(), shutdown() {} }; };
await import("../supabase/functions/canva/index.ts");
const self = `${sbUrl}/functions/v1/canva`;
async function call(body: Record<string, unknown>, who?: string) {
  const res = await handler(new Request(self, { method: "POST", headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${who}` } : {}) }, body: JSON.stringify({ churchId: "gp", ...body }) }));
  return { status: res.status, body: await res.json() };
}
const visit = async (query: string) => { const res = await handler(new Request(`${self}?${query}`)); return { status: res.status, to: res.headers.get("location") || "", text: res.status >= 300 && res.status < 400 ? "" : await res.text() }; };
const church = () => tables.churches.find((c) => c.id === "gp")!;
const tokens = () => JSON.parse(vault.get("gp/canva") || "null");

users["tok-admin"] = { id: "11111111-0000-4000-8000-000000000001", email: "admin@example.org" };
users["tok-maker"] = { id: "11111111-0000-4000-8000-000000000002", email: "media@example.org" };
users["tok-member"] = { id: "11111111-0000-4000-8000-000000000003", email: "member@example.org" };
perms[users["tok-admin"].id] = ["manage.church"];
perms[users["tok-maker"].id] = ["manage.page"];
perms[users["tok-member"].id] = [];
tables.churches.push({ id: "gp", name: "Grace and Peace", data: { email: "office@example.org" } });

// ----- Not set up -----
{
  Deno.env.delete("CANVA_CLIENT_ID");
  const r = await call({ op: "start", returnTo: "https://example.org/Apps/#graphics" }, "tok-admin");
  ok("without the Canva keys it says what to add", r.status === 501 && /CANVA_CLIENT_ID/.test(r.body.error), r);
  Deno.env.set("CANVA_CLIENT_ID", "cid"); Deno.env.set("CANVA_CLIENT_SECRET", "csecret");
}
// ----- Linking -----
let started: URL;
{
  let r = await call({ op: "start", returnTo: "https://example.org/Apps/#graphics" });
  ok("linking needs someone signed in", r.status === 401, r);
  r = await call({ op: "start", returnTo: "https://example.org/Apps/#graphics" }, "tok-maker");
  ok("someone who only makes graphics can't link the church's account", r.status === 403, r);
  r = await call({ op: "start", returnTo: "https://evil.example.com/#graphics" }, "tok-admin");
  ok("it won't send people back to another site", r.status === 400, r);
  r = await call({ op: "start", returnTo: "https://example.org/Apps/#graphics" }, "tok-admin");
  started = new URL(r.body.url);
  const s = started.searchParams;
  ok("linking starts at Canva's sign-in with PKCE and the needed permissions", r.status === 200 && started.origin === "https://www.canva.com" && s.get("client_id") === "cid"
    && s.get("code_challenge_method") === "S256" && (s.get("code_challenge") || "").length >= 43 && s.get("redirect_uri") === self
    && ["design:content:write", "design:content:read", "asset:write", "design:meta:read"].every((x) => (s.get("scope") || "").split(" ").includes(x)), r.body);
  const pending = tables.canva_pending.find((p) => p.state === s.get("state"));
  ok("the code verifier stays on the server, not in the link", pending && !r.body.url.includes(pending.verifier), pending);
  // Canva sends the person back with a code for that challenge.
  canva.codes.set("code-1", s.get("code_challenge")!);
  const v = await visit(`code=code-1&state=${s.get("state")}`);
  ok("after approving, the church is linked and the person goes back to Graphics", v.status === 302 && v.to === "https://example.org/Apps/#graphics-canva-linked"
    && church().data.canva?.name === "Grace Media Team" && church().data.canva.app === "https://example.org/Apps/", { v, c: church().data });
  ok("the tokens are kept in Vault, not in the church's settings", tokens()?.refresh === "ref-1" && !JSON.stringify(church().data).includes("acc-1"), tokens());
  ok("the sign-in handshake is used once", !tables.canva_pending.some((p) => p.state === s.get("state")));
  const again = await visit(`code=code-1&state=${s.get("state")}`);
  ok("an old link back is turned away", again.status === 400, again);
  // Saying no at Canva.
  r = await call({ op: "start", returnTo: "https://example.org/Apps/#graphics" }, "tok-admin");
  const no = await visit(`error=access_denied&state=${new URL(r.body.url).searchParams.get("state")}`);
  ok("saying no at Canva comes back without linking anything new", no.to === "https://example.org/Apps/#graphics-canva-cancelled" && tokens()?.refresh === "ref-1", no);
}
// ----- Opening a graphic in Canva -----
let designId = "";
{
  let r = await call({ op: "open", graphicId: "g1", imageUrl: "https://cdn/x.png", width: 1080, height: 1350 }, "tok-member");
  ok("a member who doesn't make graphics can't use the church's Canva", r.status === 403, r);
  r = await call({ op: "open", graphicId: "g1", imageUrl: "https://cdn/graphic.png", width: 1080, height: 1350, title: "Fall Festival" }, "tok-maker");
  designId = r.body.designId;
  ok("the first token ran out, so it was refreshed and the new pair saved", canva.refreshed === 1 && tokens()?.refresh === "ref-2", { refreshed: canva.refreshed, t: tokens() });
  const d = canva.designs[0];
  ok("the graphic goes up as a picture and becomes a design the same size", r.status === 200 && canva.uploads[0]?.url === "https://cdn/graphic.png"
    && d.request.asset_id === "asset-up1" && d.request.design_type.width === 1080 && d.request.design_type.height === 1350 && d.request.title === "Fall Festival", { r, d });
  const ts = new URL(r.body.editUrl).searchParams.get("target_state") || "";
  const state = JSON.parse(atob(ts.replace(/-/g, "+").replace(/_/g, "/")));
  ok("the editor link brings the person back to this graphic", r.body.editUrl.startsWith(d.urls.edit_url) && state.return_navigation.correlation_state === "gp.g1", { url: r.body.editUrl, state });
  r = await call({ op: "open", graphicId: "g1", designId, width: 1080, height: 1350 }, "tok-maker");
  ok("opening it again goes to the same design, not a new one", r.status === 200 && r.body.designId === designId && canva.designs.length === 1, r);
}
// ----- Listing and bringing back -----
{
  canva.designs.push({ id: "D9", title: "Easter series", page_count: 3, urls: { edit_url: "e", view_url: "v" }, updated_at: 1764000000, thumbnail: { url: "https://thumb/9.png", width: 1920, height: 1080 } });
  let r = await call({ op: "designs" }, "tok-maker");
  ok("the church's designs are listed with a way to see more", r.status === 200 && r.body.items.length === 2 && r.body.continuation === "next" && r.body.items[1].pages === 3, r);
  r = await call({ op: "designs", query: "easter" }, "tok-maker");
  ok("designs can be searched", r.body.items.length === 1 && r.body.items[0].id === "D9", r);
  r = await call({ op: "export", designId }, "tok-maker");
  const saved = [...files.keys()].find((k) => k.startsWith(`gp/canva/${designId}-1-`));
  ok("bringing a design back saves its picture with the church's files", r.status === 200 && saved && r.body.url.includes(saved) && files.get(saved!)?.[0] === 137 && canva.exports[0].format.type === "png", { r, files: [...files.keys()] });
}
// ----- The Return button in the Canva editor -----
{
  const jwt = (claims: Record<string, unknown>, aud = "cid") => new SignJWT({ type: "rti", design_id: designId, correlation_state: "gp.g1", team_id: "T1", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" }).setAudience(aud).setSubject("U1").setIssuedAt().setExpirationTime("1d").sign(privateKey);
  const v = await visit(`correlation_jwt=${await jwt({})}`);
  ok("Return in Canva comes back to the graphic, ready to bring the design in", v.status === 302 && v.to === `https://example.org/Apps/#canvaback-g1-${designId}`, v);
  const bad = await visit(`correlation_jwt=${await jwt({}, "someone-else")}`);
  ok("a return token made for another app is refused, with a plain explanation", bad.status === 400 && /saved in Canva/.test(bad.text), bad);
}
// ----- Unlinking -----
{
  let r = await call({ op: "unlink" }, "tok-maker");
  ok("only someone who manages integrations can unlink", r.status === 403, r);
  r = await call({ op: "unlink" }, "tok-admin");
  ok("unlinking signs the app out of Canva and forgets the tokens", r.status === 200 && canva.revoked.includes("ref-2") && !vault.has("gp/canva") && !church().data.canva, { r, revoked: canva.revoked });
  r = await call({ op: "designs" }, "tok-maker");
  ok("once unlinked it says to link Canva first", r.status === 500 && /isn't linked/.test(r.body.error), r);
}

console.log(failures ? `\n${failures} failed` : "\nAll Canva checks passed.");
Deno.exit(failures ? 1 : 0);
