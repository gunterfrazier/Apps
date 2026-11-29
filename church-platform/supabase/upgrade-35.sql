-- Version 35: Canva, and security cameras.
-- Canva: A church links its Canva account once; staff who make graphics can then open a graphic in Canva and
-- bring the finished design back. The account's tokens live encrypted in Vault (integration_keys), and the short-lived
-- sign-in handshake in canva_pending. Only server functions (the canva function) read either.
-- Run after upgrade-34.sql. New projects get the same from schema.sql.
begin;

create table if not exists integration_keys (church_id text not null references churches on delete cascade, provider text not null,
  secret_id uuid not null, updated_at timestamptz not null default now(), primary key (church_id, provider));
create table if not exists canva_pending (state text primary key, church_id text not null references churches on delete cascade,
  user_id uuid not null, verifier text not null, return_to text not null, created_at timestamptz not null default now());

create or replace function integration_key_set(c text, p text, s text) returns void language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  select secret_id into sid from integration_keys where church_id = c and provider = p;
  if sid is null then
    sid := vault.create_secret(s, 'integrations/' || c || '/' || p || '/' || gen_random_uuid(), 'Linked account tokens');
    insert into integration_keys (church_id, provider, secret_id) values (c, p, sid);
  else
    perform vault.update_secret(sid, s);
    update integration_keys set updated_at = now() where church_id = c and provider = p;
  end if;
end $$;
create or replace function integration_key_get(c text, p text) returns text language sql stable security definer set search_path = public as $$
  select d.decrypted_secret from integration_keys k join vault.decrypted_secrets d on d.id = k.secret_id where k.church_id = c and k.provider = p $$;
create or replace function integration_key_forget() returns trigger language plpgsql security definer set search_path = public as $$
begin delete from vault.secrets where id = old.secret_id; return old; end $$;
drop trigger if exists integration_keys_forget on integration_keys;
create trigger integration_keys_forget after delete on integration_keys for each row execute function integration_key_forget();

alter table integration_keys enable row level security;
alter table canva_pending enable row level security;
revoke all on integration_keys, canva_pending from anon, authenticated;
revoke execute on function integration_key_set(text, text, text), integration_key_get(text, text), integration_key_forget() from public, anon, authenticated;

-- Security cameras (kind securityCameras): each camera's web address. Everyone on the security team watches them;
-- supervisors (level 2 and up) add, change and remove them. Nobody else can read the addresses.
drop policy if exists "read security cameras" on records;
create policy "read security cameras" on records for select to authenticated using (
  kind = 'securityCameras' and (is_primary(church_id) or church_live(church_id)) and security_access(church_id, auth.uid()) >= 1);
drop policy if exists "add security cameras" on records;
create policy "add security cameras" on records for insert to authenticated with check (
  kind = 'securityCameras' and (is_primary(church_id) or church_live(church_id)) and security_access(church_id, auth.uid()) >= 2);
drop policy if exists "change security cameras" on records;
create policy "change security cameras" on records for update to authenticated
  using (kind = 'securityCameras' and security_access(church_id, auth.uid()) >= 2) with check (kind = 'securityCameras' and security_access(church_id, auth.uid()) >= 2);
drop policy if exists "remove security cameras" on records;
create policy "remove security cameras" on records for delete to authenticated using (kind = 'securityCameras' and security_access(church_id, auth.uid()) >= 2);

commit;
