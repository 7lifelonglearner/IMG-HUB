-- IMG-HUB · V1 · Base de données complète
-- À coller en une seule fois dans Supabase > SQL Editor > Run (projet neuf).
--
-- Principe : l'application n'a que la clé publique. Tout ce qui protège les
-- photos est ici, dans la base, et pas dans le code de l'appli.

begin;

create extension if not exists pgcrypto with schema extensions;

-- Schéma non exposé par l'API : fonctions internes et secrets.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------- Tables

create table public.profiles (
  id         uuid primary key references auth.users on delete cascade,
  pseudo     text unique,                       -- vide pour un compte Google
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);

create function private.new_code() returns text
language sql volatile set search_path = '' as $$
  -- 8 signes sans 0/O/1/I/L pour pouvoir le dicter à l'oral
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + get_byte(b, i) % 31, 1), '')
  from extensions.gen_random_bytes(8) b, generate_series(0, 7) i
$$;

create table public.classes (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 2 and 60),
  school     text check (char_length(school) <= 80),
  code       text not null unique default private.new_code(),
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

create table public.memberships (
  class_id  uuid not null references public.classes on delete cascade,
  user_id   uuid not null references public.profiles on delete cascade,
  role      text not null default 'membre' check (role in ('membre', 'delegue')),
  status    text not null default 'actif' check (status in ('actif', 'parti', 'exclu')),
  joined_at timestamptz not null default now(),
  primary key (class_id, user_id)
);
create index memberships_user on public.memberships (user_id) where status = 'actif';

create table public.subjects (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  teacher     text check (char_length(teacher) <= 60),
  color       smallint not null default 0 check (color between 0 and 9),
  position    integer not null default 0,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (id, class_id)
);
create index subjects_class on public.subjects (class_id);

create table public.rooms (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes on delete cascade,
  subject_id  uuid not null,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  kind        text not null default 'cours'
              check (kind in ('cours', 'td', 'correction', 'tp', 'epreuve', 'autre')),
  teacher     text check (char_length(teacher) <= 60),
  held_on     date not null default current_date,
  created_by  uuid default auth.uid() references public.profiles on delete set null,
  created_at  timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, class_id),
  -- une matière d'une autre classe est impossible
  foreign key (subject_id, class_id) references public.subjects (id, class_id)
);
create index rooms_class on public.rooms (class_id);
create index rooms_subject on public.rooms (subject_id);

create table public.photos (
  id         uuid primary key,                  -- choisi par le téléphone : un renvoi ne crée pas de doublon
  class_id   uuid not null references public.classes on delete cascade,
  room_id    uuid not null,
  author_id  uuid default auth.uid() references public.profiles on delete set null,
  taken_on   date not null default current_date,
  position   double precision not null,
  width      integer not null check (width between 1 and 10000),
  height     integer not null check (height between 1 and 10000),
  bytes      integer not null check (bytes between 1 and 4000000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles on delete set null,
  -- Copie dans le Drive, remplie par drive/Code.gs (jamais par l'appli)
  drive_id     text,
  drive_room   uuid,                            -- où la copie est rangée aujourd'hui
  drive_day    date,
  offloaded_at timestamptz,                     -- l'original a quitté Supabase, il ne reste que la miniature
  foreign key (room_id, class_id) references public.rooms (id, class_id)
);
create index photos_room on public.photos (room_id, taken_on, position) where deleted_at is null;
create index photos_trash on public.photos (class_id, deleted_at) where deleted_at is not null;
create index photos_class on public.photos (class_id);

create table public.favorites (
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  photo_id   uuid not null references public.photos on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, photo_id)
);
create index favorites_photo on public.favorites (photo_id);

create table private.reset_codes (
  user_id    uuid primary key references public.profiles on delete cascade,
  code_hash  text not null,
  attempts   smallint not null default 0,
  expires_at timestamptz not null,
  created_by uuid
);

-- Copies Drive à jeter : remplie quand une photo est effacée définitivement.
create table private.drive_deletions (
  drive_id   text primary key,
  created_at timestamptz not null default now()
);

-- Une seule ligne. false = plus personne ne peut créer de classe une fois la
-- première créée, pour que des inconnus ne remplissent pas le stockage.
-- Pour ouvrir à d'autres classes : update private.settings set open_classes = true;
create table private.settings (
  only_row      boolean primary key default true check (only_row),
  open_classes  boolean not null default false,
  -- Compte utilisé par le script Google Drive (voir drive/LISEZMOI.md). Il ne peut
  -- que lire les photos, noter sa copie, et retirer un original déjà copié.
  drive_account uuid references public.profiles on delete set null
);
insert into private.settings default values;

-- ---------------------------------------------------------------- Fonctions de droits

create function private.my_classes() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select class_id from public.memberships
  where user_id = (select auth.uid()) and status = 'actif'
$$;

create function private.my_delegate_classes() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select class_id from public.memberships
  where user_id = (select auth.uid()) and status = 'actif' and role = 'delegue'
$$;

-- Personnes visibles : moi, et toute personne passée dans une de mes classes
-- (les photos d'un ancien membre gardent leur auteur).
create function private.visible_people() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select (select auth.uid())
  union
  select user_id from public.memberships where class_id in (select private.my_classes())
$$;

create function private.require_delegate(p_class uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_class is null or not exists (select 1 from private.my_delegate_classes() c where c = p_class) then
    raise exception 'DELEGUE_REQUIS';
  end if;
end $$;

-- ---------------------------------------------------------------- Profil créé avec le compte

create function private.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_pseudo text := case when new.email like '%@img-hub.invalid' then split_part(new.email, '@', 1) end;
  v_name   text := btrim(coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'full_name', ''));
begin
  if v_pseudo is not null and v_pseudo !~ '^[a-z0-9][a-z0-9._-]{2,23}$' then
    raise exception 'PSEUDO_INVALIDE';
  end if;
  insert into public.profiles (id, pseudo, name)
  values (new.id, v_pseudo, left(coalesce(nullif(v_name, ''), v_pseudo, 'Sans nom'), 60));
  return new;
end $$;

create trigger img_hub_new_user after insert on auth.users
for each row execute function private.on_new_user();

-- ---------------------------------------------------------------- Classe et membres

create function public.create_class(p_name text, p_school text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'CONNEXION_REQUISE'; end if;
  -- verrou : deux créations simultanées ne contournent pas la limite
  perform 1 from private.settings for update;
  if not (select open_classes from private.settings) and exists (select 1 from public.classes) then
    raise exception 'CREATION_FERMEE';
  end if;
  insert into public.classes (name, school, created_by)
  values (btrim(p_name), nullif(btrim(p_school), ''), auth.uid()) returning id into v_id;
  insert into public.memberships (class_id, user_id, role) values (v_id, auth.uid(), 'delegue');
  return v_id;
end $$;

-- Nom de la classe derrière une invitation, avant de s'inscrire.
create function public.class_preview(p_code text) returns text
language sql stable security definer set search_path = '' as $$
  select name from public.classes where code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'))
$$;

create function public.join_class(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_class uuid; v_status text;
begin
  if auth.uid() is null then raise exception 'CONNEXION_REQUISE'; end if;
  select id into v_class from public.classes
  where code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  if v_class is null then raise exception 'CODE_INCONNU'; end if;

  select status into v_status from public.memberships
  where class_id = v_class and user_id = auth.uid() for update;
  if v_status = 'exclu' then raise exception 'EXCLU'; end if;
  insert into public.memberships (class_id, user_id) values (v_class, auth.uid())
  on conflict (class_id, user_id) do update set status = 'actif'
    where public.memberships.status = 'parti';
  return v_class;
end $$;

-- Verrouille la classe puis vérifie qu'il restera un délégué.
create function private.require_other_delegate(p_class uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.classes where id = p_class for update;
  if not exists (select 1 from public.memberships
                 where class_id = p_class and role = 'delegue' and status = 'actif' and user_id <> p_user) then
    raise exception 'DERNIER_DELEGUE';
  end if;
end $$;

create function public.set_role(p_class uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_delegate(p_class);
  if p_role not in ('membre', 'delegue') then raise exception 'ROLE_INCONNU'; end if;
  if p_role = 'membre' then perform private.require_other_delegate(p_class, p_user); end if;
  update public.memberships set role = p_role
  where class_id = p_class and user_id = p_user and status = 'actif';
  if not found then raise exception 'MEMBRE_INCONNU'; end if;
end $$;

create function public.exclude_member(p_class uuid, p_user uuid, p_excluded boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_delegate(p_class);
  if p_excluded then
    perform private.require_other_delegate(p_class, p_user);
    update public.memberships set status = 'exclu', role = 'membre'
    where class_id = p_class and user_id = p_user and status = 'actif';
  else
    update public.memberships set status = 'actif'
    where class_id = p_class and user_id = p_user and status = 'exclu';
  end if;
  if not found then raise exception 'MEMBRE_INCONNU'; end if;
end $$;

create function public.leave_class(p_class uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.my_delegate_classes() c where c = p_class) then
    perform private.require_other_delegate(p_class, auth.uid());
  end if;
  update public.memberships set status = 'parti', role = 'membre'
  where class_id = p_class and user_id = auth.uid() and status = 'actif';
end $$;

create function public.renew_code(p_class uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  perform private.require_delegate(p_class);
  update public.classes set code = private.new_code() where id = p_class returning code into v_code;
  return v_code;
end $$;

-- ---------------------------------------------------------------- Mot de passe oublié
-- Les comptes à pseudo n'ont pas d'e-mail : un délégué donne un code à usage
-- unique, et l'étudiant choisit lui-même son nouveau mot de passe.

create function public.create_reset_code(p_class uuid, p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  perform private.require_delegate(p_class);
  if p_user = auth.uid() then raise exception 'POUR_SOI'; end if;
  if not exists (select 1 from public.memberships m join public.profiles p on p.id = m.user_id
                 where m.class_id = p_class and m.user_id = p_user and m.status = 'actif'
                   and p.pseudo is not null) then
    raise exception 'MEMBRE_INCONNU';
  end if;
  -- Sinon un délégué de la classe A pourrait entrer dans la classe B par ce compte.
  if exists (select 1 from public.memberships where user_id = p_user and status = 'actif'
             and class_id not in (select private.my_delegate_classes())) then
    raise exception 'AUTRE_CLASSE';
  end if;
  v_code := private.new_code();
  insert into private.reset_codes (user_id, code_hash, expires_at, created_by)
  values (p_user, extensions.crypt(v_code, extensions.gen_salt('bf', 8)), now() + interval '24 hours', auth.uid())
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at,
        created_by = excluded.created_by, attempts = 0;
  return v_code;
end $$;

-- Renvoie false sans dire pourquoi (pseudo inconnu, code faux ou périmé).
-- Pas d'exception : elle annulerait le compteur d'essais.
create function public.use_reset_code(p_pseudo text, p_code text, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_reset private.reset_codes;
begin
  if char_length(p_password) not between 8 and 72 then raise exception 'MOT_DE_PASSE_COURT'; end if;
  select r.* into v_reset from private.reset_codes r join public.profiles p on p.id = r.user_id
  where p.pseudo = lower(btrim(p_pseudo)) for update of r;
  if not found or v_reset.expires_at < now() or v_reset.attempts >= 5 then return false; end if;
  if extensions.crypt(upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')), v_reset.code_hash) <> v_reset.code_hash then
    update private.reset_codes set attempts = attempts + 1 where user_id = v_reset.user_id;
    return false;
  end if;
  update auth.users
  set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
  where id = v_reset.user_id;
  delete from auth.sessions where user_id = v_reset.user_id;   -- déconnecte les autres appareils
  delete from private.reset_codes where user_id = v_reset.user_id;
  return true;
end $$;

-- ---------------------------------------------------------------- Salons et photos

create function public.archive_room(p_room uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_delegate((select class_id from public.rooms where id = p_room));
  update public.rooms set archived_at = case when p_archived then now() end where id = p_room;
end $$;

-- Tout le contenu de l'accueil en une requête, calculé avec les droits du demandeur.
create function public.room_stats(p_class uuid)
returns table (room_id uuid, photo_count bigint, last_photo_at timestamptz, cover_id uuid)
language sql stable security invoker set search_path = '' as $$
  select room_id, count(*), max(created_at), (array_agg(id order by taken_on desc, position desc))[1]
  from public.photos where class_id = p_class and deleted_at is null
  group by room_id
$$;

create function public.class_bytes(p_class uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  -- un original parti dans le Drive ne laisse que sa miniature (environ 30 Ko)
  select coalesce(sum(case when offloaded_at is null then bytes else 30000 end), 0)::bigint from public.photos
  where class_id = p_class and p_class in (select private.my_classes())
$$;

create function public.trash_photos(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  update public.photos set deleted_at = now(), deleted_by = auth.uid()
  where id = any (p_ids) and deleted_at is null
    and (class_id in (select private.my_delegate_classes())
         or (author_id = auth.uid() and class_id in (select private.my_classes())));
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Un membre restaure ce qu'il a lui-même supprimé ; un délégué restaure tout.
create function public.restore_photos(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  update public.photos set deleted_at = null, deleted_by = null
  where id = any (p_ids) and deleted_at is not null
    and (class_id in (select private.my_delegate_classes())
         or (author_id = auth.uid() and deleted_by = auth.uid()
             and class_id in (select private.my_classes())));
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- ---------------------------------------------------------------- Copie vers Google Drive
-- Réservé au compte du script Google, désigné dans private.settings.

create function private.is_drive() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select drive_account = (select auth.uid()) from private.settings), false)
$$;

create function private.require_drive() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_drive() then raise exception 'COMPTE_DRIVE_REQUIS'; end if;
end $$;

create function private.on_photo_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.drive_id is not null then
    insert into private.drive_deletions (drive_id) values (old.drive_id) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger drive_deleted after delete on public.photos
for each row execute function private.on_photo_deleted();

-- Liste de travail : effacer, copier, déplacer, puis libérer les plus anciennes
-- si les originaux dépassent p_max_bytes dans Supabase.
create function public.drive_tasks(p_limit integer, p_max_bytes bigint)
returns table (task text, photo_id uuid, drive_id text, class_id uuid, class_name text, subject_id uuid,
               subject_name text, room_id uuid, room_name text, taken_on date, author text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_drive();
  return query
  with live as (
    select p.*, c.name as class_name, s.id as subject_id, s.name as subject_name, r.name as room_name,
           coalesce(a.name, 'Ancien membre') as author,
           -- poids des originaux encore dans Supabase, du plus récent au plus ancien
           sum(p.bytes) filter (where p.offloaded_at is null)
             over (order by p.created_at desc, p.id) as kept
    from public.photos p
    join public.classes c on c.id = p.class_id
    join public.rooms r on r.id = p.room_id
    join public.subjects s on s.id = r.subject_id
    left join public.profiles a on a.id = p.author_id
  ), todo as (
    select 1 as rank, 'effacer' as task, null::uuid as photo_id, d.drive_id, null::uuid as class_id, null::text as class_name,
           null::uuid as subject_id, null::text as subject_name, null::uuid as room_id, null::text as room_name,
           null::date as taken_on, null::text as author, d.created_at
    from private.drive_deletions d
    union all
    select 2, 'copier', id, live.drive_id, live.class_id, live.class_name, live.subject_id, live.subject_name,
           live.room_id, live.room_name, live.taken_on, live.author, live.created_at
    from live where live.drive_id is null and deleted_at is null
    union all
    select 3, 'deplacer', id, live.drive_id, live.class_id, live.class_name, live.subject_id, live.subject_name,
           live.room_id, live.room_name, live.taken_on, live.author, live.created_at
    from live where live.drive_id is not null and (drive_room, drive_day) is distinct from (live.room_id, live.taken_on)
    union all
    select 4, 'liberer', id, live.drive_id, live.class_id, live.class_name, live.subject_id, live.subject_name,
           live.room_id, live.room_name, live.taken_on, live.author, live.created_at
    from live where live.drive_id is not null and offloaded_at is null and kept > p_max_bytes
  )
  select task, photo_id, drive_id, class_id, class_name, subject_id, subject_name, room_id, room_name, taken_on, author, created_at
  from todo order by rank, created_at limit least(p_limit, 200);
end $$;

create function public.drive_done(p_task text, p_photo uuid, p_drive_id text, p_room uuid, p_day date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_drive();
  if p_task = 'effacer' then
    delete from private.drive_deletions where drive_id = p_drive_id;
  elsif p_task in ('copier', 'deplacer') then
    update public.photos set drive_id = p_drive_id, drive_room = p_room, drive_day = p_day where id = p_photo;
    -- effacée pendant la copie : la copie doit disparaître aussi
    if not found and p_drive_id is not null then
      insert into private.drive_deletions (drive_id) values (p_drive_id) on conflict do nothing;
    end if;
  elsif p_task = 'liberer' then
    update public.photos set offloaded_at = now() where id = p_photo and drive_id is not null;
  else
    raise exception 'TACHE_INCONNUE';
  end if;
end $$;

-- ---------------------------------------------------------------- Règles d'accès aux lignes

alter table public.profiles    enable row level security;
alter table public.classes     enable row level security;
alter table public.memberships enable row level security;
alter table public.subjects    enable row level security;
alter table public.rooms       enable row level security;
alter table public.photos      enable row level security;
alter table public.favorites   enable row level security;

create policy voir on public.profiles for select to authenticated
  using (id in (select private.visible_people()));
create policy renommer on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy voir on public.classes for select to authenticated
  using (id in (select private.my_classes()));
create policy renommer on public.classes for update to authenticated
  using (id in (select private.my_delegate_classes()))
  with check (id in (select private.my_delegate_classes()));

create policy voir on public.memberships for select to authenticated
  using (class_id in (select private.my_classes()));

create policy voir on public.subjects for select to authenticated
  using (class_id in (select private.my_classes()));
create policy ajouter on public.subjects for insert to authenticated
  with check (class_id in (select private.my_delegate_classes()));
create policy modifier on public.subjects for update to authenticated
  using (class_id in (select private.my_delegate_classes()))
  with check (class_id in (select private.my_delegate_classes()));
create policy supprimer on public.subjects for delete to authenticated
  using (class_id in (select private.my_delegate_classes()));

create policy voir on public.rooms for select to authenticated
  using (class_id in (select private.my_classes()));
create policy ajouter on public.rooms for insert to authenticated
  with check (class_id in (select private.my_classes()) and created_by = (select auth.uid()));
create policy modifier on public.rooms for update to authenticated
  using (class_id in (select private.my_delegate_classes())
         or (created_by = (select auth.uid()) and class_id in (select private.my_classes())))
  with check (class_id in (select private.my_classes()));
-- Un salon qui contient encore des photos (corbeille comprise) est retenu par la clé étrangère.
create policy supprimer on public.rooms for delete to authenticated
  using (class_id in (select private.my_delegate_classes())
         or (created_by = (select auth.uid()) and class_id in (select private.my_classes())));

create policy voir on public.photos for select to authenticated
  using (class_id in (select private.my_classes())
         and (deleted_at is null or author_id = (select auth.uid())
              or class_id in (select private.my_delegate_classes())));
create policy ajouter on public.photos for insert to authenticated
  with check (class_id in (select private.my_classes()) and author_id = (select auth.uid())
              and exists (select 1 from public.rooms r where r.id = room_id and r.archived_at is null));
create policy ranger on public.photos for update to authenticated
  using (deleted_at is null
         and (class_id in (select private.my_delegate_classes())
              or (author_id = (select auth.uid()) and class_id in (select private.my_classes()))))
  with check (exists (select 1 from public.rooms r where r.id = room_id and r.archived_at is null));
-- Effacement définitif : seulement depuis la corbeille.
create policy vider on public.photos for delete to authenticated
  using (deleted_at is not null
         and (class_id in (select private.my_delegate_classes())
              or (author_id = (select auth.uid()) and deleted_by = (select auth.uid())
                  and class_id in (select private.my_classes()))));

create policy voir on public.favorites for select to authenticated using (user_id = (select auth.uid()));
create policy ajouter on public.favorites for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.photos p where p.id = photo_id));
create policy supprimer on public.favorites for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- Colonnes autorisées
-- Les droits par défaut de Supabase sont larges : on repart de zéro.

revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

grant select on public.profiles, public.classes, public.memberships, public.subjects,
                public.rooms, public.photos, public.favorites to authenticated;
grant update (name) on public.profiles to authenticated;
grant update (name, school) on public.classes to authenticated;
grant insert (id, class_id, name, teacher, color, position),
      update (name, teacher, color, position, archived_at), delete on public.subjects to authenticated;
grant insert (id, class_id, subject_id, name, kind, teacher, held_on),
      update (subject_id, name, kind, teacher, held_on), delete on public.rooms to authenticated;
grant insert (id, class_id, room_id, taken_on, position, width, height, bytes),
      update (room_id, taken_on, position), delete on public.photos to authenticated;
grant insert (photo_id), delete on public.favorites to authenticated;

grant execute on function private.my_classes(), private.my_delegate_classes(), private.visible_people()
  to authenticated;
grant execute on function public.class_preview(text), public.use_reset_code(text, text, text)
  to anon, authenticated;
grant execute on function public.create_class(text, text), public.join_class(text),
  public.set_role(uuid, uuid, text), public.exclude_member(uuid, uuid, boolean),
  public.leave_class(uuid), public.renew_code(uuid), public.create_reset_code(uuid, uuid),
  public.archive_room(uuid, boolean), public.room_stats(uuid), public.class_bytes(uuid),
  public.trash_photos(uuid[]), public.restore_photos(uuid[]),
  public.drive_tasks(integer, bigint), public.drive_done(text, uuid, text, uuid, date)
  to authenticated;

-- ---------------------------------------------------------------- Fichiers
-- Rangement : <classe>/<photo>.jpg et <classe>/<photo>.min.jpg, dans un espace privé.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 3000000, array['image/jpeg']);

create function private.path_class(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select (substring(p_name from '^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\.min)?\.jpg$'))::uuid
$$;
create function private.path_photo(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select (substring(p_name from '^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\.min)?\.jpg$'))::uuid
$$;

-- Photo à la corbeille : le fichier n'est plus lisible par les autres membres.
create function private.can_read_file(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_drive()
      or (private.path_class(p_name) in (select private.my_classes())
          and not exists (select 1 from public.photos p
                          where p.id = private.path_photo(p_name) and p.deleted_at is not null
                            and p.author_id is distinct from (select auth.uid())
                            and p.class_id not in (select private.my_delegate_classes())))
$$;

-- Effacer un fichier : photo à la corbeille que j'ai le droit de vider,
-- ou mon propre envoi resté sans photo (envoi refusé).
-- Le compte Drive ne retire qu'un original (jamais la miniature) dont la copie est notée.
create function private.can_delete_file(p_name text, p_owner text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (private.is_drive() and p_name not like '%.min.jpg'
          and exists (select 1 from public.photos p where p.id = private.path_photo(p_name) and p.drive_id is not null))
      or private.path_class(p_name) in (select private.my_classes())
     and case when exists (select 1 from public.photos p where p.id = private.path_photo(p_name))
         then exists (select 1 from public.photos p
                      where p.id = private.path_photo(p_name) and p.deleted_at is not null
                        and p.class_id = private.path_class(p_name)
                        and (p.class_id in (select private.my_delegate_classes())
                             or (p.author_id = (select auth.uid()) and p.deleted_by = (select auth.uid()))))
         else p_owner = (select auth.uid())::text end
$$;

revoke execute on function private.path_class(text), private.path_photo(text),
  private.can_read_file(text), private.can_delete_file(text, text) from public;
grant execute on function private.path_class(text), private.can_read_file(text),
  private.can_delete_file(text, text) to authenticated;

create policy img_hub_lire on storage.objects for select to authenticated
  using (bucket_id = 'photos' and private.can_read_file(name));
create policy img_hub_envoyer on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and private.path_class(name) in (select private.my_classes()));
create policy img_hub_effacer on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and private.can_delete_file(name, owner_id));

commit;
