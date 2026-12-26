-- Scoped Nexora preferences. Provision the server-only token digest out of band.
create schema nexora_private;
revoke all on schema nexora_private from public, anon, authenticated;
create table nexora_private.reader_preference_token (
  id smallint primary key check (id=1),
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$')
);
alter table nexora_private.reader_preference_token enable row level security;
revoke all on table nexora_private.reader_preference_token from public, anon, authenticated;

create table public.nexora_reader_preferences (
  id smallint primary key check (id=1),
  categories text[] not null check (categories <@ array['technology','science','economy','world','books','classics','health','social','social_media','culture','education','environment','sports','galatasaray','series']::text[] and array_position(categories,null) is null),
  updated_at timestamptz not null default now()
);
alter table public.nexora_reader_preferences enable row level security;
revoke all on table public.nexora_reader_preferences from public, anon, authenticated;
grant select on table public.nexora_reader_preferences to anon;
grant update(categories,updated_at) on table public.nexora_reader_preferences to anon;

create function nexora_private.reader_preferences_authorized()
returns boolean language sql stable security definer set search_path = pg_catalog
as $$
  select coalesce((
    select encode(extensions.digest(coalesce(
      (nullif(current_setting('request.headers',true),'')::jsonb ->> 'x-nexora-preferences-token'), ''
    ),'sha256'),'hex')=token_hash
    from nexora_private.reader_preference_token where id=1
  ), false);
$$;
revoke all on function nexora_private.reader_preferences_authorized() from public, anon, authenticated;
grant usage on schema nexora_private to anon;
grant execute on function nexora_private.reader_preferences_authorized() to anon;
create policy "Nexora protected server can read preferences" on public.nexora_reader_preferences
for select to anon using (id=1 and (select nexora_private.reader_preferences_authorized()));
create policy "Nexora protected server can change preferences" on public.nexora_reader_preferences
for update to anon using (id=1 and (select nexora_private.reader_preferences_authorized()))
with check (id=1 and (select nexora_private.reader_preferences_authorized()));
insert into public.nexora_reader_preferences(id,categories) values
(1,array['technology','science','economy','world','books','classics','health','social','social_media','culture','education','environment','sports','galatasaray','series']::text[]);
