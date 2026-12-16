-- IMG-HUB v3 : vidéos.
-- Une vidéo est une ligne de public.photos avec media = 'video'. Son fichier est
-- <classe>/<id>.mp4 ou .webm, et sa miniature reste <classe>/<id>.min.jpg.
-- Limites : 3 minutes, 30 Mo par fichier (voir docs/VIDEOS.md).

-- ---------------------------------------------------------------- Colonnes

alter table public.photos
  add column media text not null default 'photo' check (media in ('photo', 'video')),
  add column mime text check (mime in ('video/mp4', 'video/webm')),
  add column duration real check (duration > 0 and duration <= 200);

alter table public.photos drop constraint photos_bytes_check;
alter table public.photos add constraint photos_media_bytes_check check (
  case media
    when 'photo' then mime is null and duration is null and bytes between 1 and 4000000
    else mime is not null and duration is not null and bytes between 1 and 31000000
  end);

grant insert (media, mime, duration) on public.photos to authenticated;

-- ---------------------------------------------------------------- Fichiers

update storage.buckets
set file_size_limit = 30000000, allowed_mime_types = array['image/jpeg', 'video/mp4', 'video/webm']
where id = 'photos';

create or replace function private.path_class(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select (substring(p_name from '^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\.min\.jpg|\.jpg|\.mp4|\.webm)$'))::uuid
$$;
create or replace function private.path_photo(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select (substring(p_name from '^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\.min\.jpg|\.jpg|\.mp4|\.webm)$'))::uuid
$$;

-- ---------------------------------------------------------------- Copie Drive : le script a besoin du type

drop function public.drive_tasks(integer, bigint);
create function public.drive_tasks(p_limit integer, p_max_bytes bigint)
returns table (task text, photo_id uuid, drive_id text, class_id uuid, class_name text, subject_id uuid,
               subject_name text, room_id uuid, room_name text, taken_on date, author text, created_at timestamptz,
               mime text)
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
           null::date as taken_on, null::text as author, d.created_at, null::text as mime
    from private.drive_deletions d
    union all
    select 2, 'copier', id, live.drive_id, live.class_id, live.class_name, live.subject_id, live.subject_name,
           live.room_id, live.room_name, live.taken_on, live.author, live.created_at, live.mime
    from live where live.drive_id is null and deleted_at is null
    union all
    select 3, 'deplacer', id, live.drive_id, live.class_id, live.class_name, live.subject_id, live.subject_name,
           live.room_id, live.room_name, live.taken_on, live.author, live.created_at, live.mime
    from live where live.drive_id is not null and (drive_room, drive_day) is distinct from (live.room_id, live.taken_on)
    union all
    select 4, 'liberer', id, live.drive_id, live.class_id, live.class_name, live.subject_id, live.subject_name,
           live.room_id, live.room_name, live.taken_on, live.author, live.created_at, live.mime
    from live where live.drive_id is not null and offloaded_at is null and kept > p_max_bytes
  )
  select task, photo_id, drive_id, class_id, class_name, subject_id, subject_name, room_id, room_name, taken_on, author, created_at, mime
  from todo order by rank, created_at limit least(p_limit, 200);
end $$;
revoke execute on function public.drive_tasks(integer, bigint) from public, anon;
grant execute on function public.drive_tasks(integer, bigint) to authenticated;

-- ---------------------------------------------------------------- Notifications : « 2 photos et 1 vidéo »

alter table private.notices add column videos integer not null default 0;

create or replace function private.notice_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v integer := case when new.media = 'video' then 1 else 0 end;
begin
  if (select push_public from private.settings) is not null then
    insert into private.notices (class_id, author_id, room_id, photos, videos)
    values (new.class_id, new.author_id, new.room_id, 1 - v, v)
    on conflict (room_id, author_id) where note_id is null
    do update set photos = private.notices.photos + 1 - v, videos = private.notices.videos + v;
  end if;
  return null;
end $$;

create or replace function public.push_claim()
returns table (endpoint text, p256dh text, auth text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with taken as (delete from private.notices where id > 0 returning *),
  fresh as (select * from taken where created_at > now() - interval '1 day'),
  full_ as (
    select f.*, n.kind, n.body as note_body, n.photo_id, r.id as room, r.name as room_name, r.subject_id,
           s.name as subject_name, ph.author_id as photo_author, coalesce(a.name, 'Un ancien membre') as who
    from fresh f
    left join public.notes n on n.id = f.note_id
    left join public.photos ph on ph.id = n.photo_id
    join public.rooms r on r.id = coalesce(f.room_id, n.room_id, ph.room_id)
    join public.subjects s on s.id = r.subject_id
    left join public.profiles a on a.id = f.author_id
    where ph.id is null or ph.deleted_at is null
  )
  select ps.endpoint, ps.p256dh, ps.auth, x.subject_name,
    case
      when x.kind is null then x.who || ' a publié '
        || concat_ws(' et ',
             case when x.photos > 0 then x.photos || case when x.photos > 1 then ' photos' else ' photo' end end,
             case when x.videos > 0 then x.videos || case when x.videos > 1 then ' vidéos' else ' vidéo' end end)
        || ' dans « ' || x.room_name || ' »'
      when x.kind = 'commentaire' then x.who || ' : ' || left(x.note_body, 120)
      when x.kind = 'illisible' then x.who || ' n’arrive pas à lire ta photo dans « ' || x.room_name || ' »'
      when x.kind = 'manque' then x.who || ' cherche une photo dans « ' || x.room_name || ' » : ' || left(x.note_body, 100)
      else 'Photo signalée dans « ' || x.room_name || ' »'
    end,
    '#/salon/' || x.room || coalesce('/' || x.photo_id, ''),
    coalesce(x.note_id::text, x.room::text)
  from full_ x
  join public.memberships m on m.class_id = x.class_id and m.status = 'actif' and m.user_id is distinct from x.author_id
  join public.push_subscriptions ps on ps.user_id = m.user_id
  where not exists (select 1 from public.mutes mu where mu.user_id = m.user_id and mu.subject_id = x.subject_id and x.kind is distinct from 'signalement')
    and case
      when x.kind is null then true
      when x.kind = 'commentaire' then m.user_id = x.photo_author
        or exists (select 1 from public.notes o where o.photo_id = x.photo_id and o.kind = 'commentaire' and o.author_id = m.user_id)
      when x.kind = 'illisible' then m.user_id = x.photo_author
      when x.kind = 'manque' then exists (select 1 from public.photos p where p.room_id = x.room and p.author_id = m.user_id and p.deleted_at is null)
      else m.role = 'delegue'
    end;
end $$;
