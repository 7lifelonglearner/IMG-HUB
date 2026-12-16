-- IMG-HUB · V2 · À coller dans SQL Editor APRÈS le fichier _v1.sql.
-- Emploi du temps, « ce que j'ai raté », commentaires et signalements, notifications.

begin;

-- ---------------------------------------------------------------- Tables

create table public.slots (
  id         uuid primary key default gen_random_uuid(),
  class_id   uuid not null references public.classes on delete cascade,
  subject_id uuid not null,
  weekday    smallint not null check (weekday between 1 and 7),   -- 1 = lundi
  starts     time not null,
  ends       time not null check (ends > starts),
  foreign key (subject_id, class_id) references public.subjects (id, class_id) on delete cascade
);
create index slots_class on public.slots (class_id);
create index slots_subject on public.slots (subject_id);

-- Jusqu'où chacun a tout vu. Personne d'autre ne le voit.
create table public.visits (
  user_id  uuid not null references public.profiles on delete cascade,
  class_id uuid not null references public.classes on delete cascade,
  seen_at  timestamptz not null default now(),
  primary key (user_id, class_id)
);

alter table public.photos add constraint photos_id_class unique (id, class_id);

-- Un mot sur une photo (commentaire, illisible, signalement), ou une demande sur un salon (il manque une photo).
create table public.notes (
  id          uuid primary key,
  class_id    uuid not null references public.classes on delete cascade,
  photo_id    uuid,
  room_id     uuid,
  author_id   uuid default auth.uid() references public.profiles on delete set null,
  kind        text not null check (kind in ('commentaire', 'illisible', 'signalement', 'manque')),
  body        text not null default '' check (char_length(body) <= 500),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  foreign key (photo_id, class_id) references public.photos (id, class_id) on delete cascade,
  foreign key (room_id, class_id) references public.rooms (id, class_id) on delete cascade,
  check (case when kind = 'manque' then room_id is not null and photo_id is null
              else photo_id is not null and room_id is null end),
  check (kind = 'illisible' or btrim(body) <> '')
);
create index notes_photo on public.notes (photo_id) where photo_id is not null;
create index notes_room on public.notes (room_id) where room_id is not null;
create index notes_class on public.notes (class_id);

create table public.push_subscriptions (
  endpoint   text primary key check (
    char_length(endpoint) < 1000 and
    -- seulement les vrais services de notification : le serveur ne doit pas pouvoir appeler n'importe quelle adresse
    endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'),
  user_id    uuid not null references public.profiles on delete cascade,
  p256dh     text not null check (char_length(p256dh) between 80 and 100),
  auth       text not null check (char_length(auth) between 16 and 40),
  created_at timestamptz not null default now()
);
create index push_user on public.push_subscriptions (user_id);

create table public.mutes (
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  subject_id uuid not null references public.subjects on delete cascade,
  primary key (user_id, subject_id)
);

-- Notifications à envoyer. Plusieurs photos du même envoi n'en font qu'une.
create table private.notices (
  id         bigint generated always as identity primary key,
  class_id   uuid not null references public.classes on delete cascade,
  author_id  uuid references public.profiles on delete cascade,
  room_id    uuid references public.rooms on delete cascade,
  note_id    uuid references public.notes on delete cascade,
  photos     integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index notices_batch on private.notices (room_id, author_id) where note_id is null;

-- Clés d'envoi, créées par la fonction « notifier » à son premier appel.
alter table private.settings add column push_public text, add column push_private text;

-- ---------------------------------------------------------------- Remplissage de la file

create function private.notice_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select push_public from private.settings) is not null then
    insert into private.notices (class_id, author_id, room_id, photos) values (new.class_id, new.author_id, new.room_id, 1)
    on conflict (room_id, author_id) where note_id is null
    do update set photos = private.notices.photos + 1;
  end if;
  return null;
end $$;
create trigger notice_photo after insert on public.photos for each row execute function private.notice_photo();

create function private.notice_note() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select push_public from private.settings) is not null then
    insert into private.notices (class_id, author_id, note_id) values (new.class_id, new.author_id, new.id);
  end if;
  return null;
end $$;
create trigger notice_note after insert on public.notes for each row execute function private.notice_note();

-- ---------------------------------------------------------------- Fonctions de l'appli

create function public.class_news(p_class uuid) returns table (seen_at timestamptz, photo_count bigint)
language sql stable security definer set search_path = '' as $$
  with s as (
    select coalesce(v.seen_at, m.joined_at) as seen_at
    from public.memberships m
    left join public.visits v on v.user_id = m.user_id and v.class_id = m.class_id
    where m.class_id = p_class and m.user_id = (select auth.uid()) and m.status = 'actif'
  )
  select s.seen_at, (select count(*) from public.photos p
                     where p.class_id = p_class and p.deleted_at is null and p.created_at > s.seen_at
                       and p.author_id is distinct from (select auth.uid()))
  from s
$$;

-- L'heure vient de l'écran affiché : une photo arrivée pendant la lecture reste nouvelle.
create function public.mark_seen(p_class uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_class not in (select private.my_classes()) then raise exception 'MEMBRE_INCONNU'; end if;
  insert into public.visits (user_id, class_id, seen_at) values (auth.uid(), p_class, least(p_at, now()))
  on conflict (user_id, class_id) do update set seen_at = greatest(public.visits.seen_at, excluded.seen_at);
end $$;

-- Réglé : par l'auteur de la demande, celui de la photo, ou un délégué. Signalement : délégué seulement.
create function public.resolve_note(p_note uuid, p_resolved boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.notes;
begin
  select * into n from public.notes where id = p_note and class_id in (select private.my_classes());
  if not found or n.kind = 'commentaire' or not (
    n.class_id in (select private.my_delegate_classes())
    or (n.kind <> 'signalement' and (n.author_id = auth.uid()
        or exists (select 1 from public.photos p where p.id = n.photo_id and p.author_id = auth.uid())))
  ) then raise exception 'NOTE_REFUSEE'; end if;
  update public.notes set resolved_at = case when p_resolved then now() end where id = p_note;
end $$;

create function public.push_key() returns text
language sql stable security definer set search_path = '' as $$ select push_public from private.settings $$;

-- Un téléphone prêté change de propriétaire : l'abonnement suit la dernière personne connectée.
create function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'CONNEXION_REQUISE'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

-- ---------------------------------------------------------------- Fonctions du serveur d'envoi (clé de service seulement)

create function public.push_setup(p_public text, p_private text) returns table (push_public text, push_private text)
language plpgsql security definer set search_path = '' as $$
begin
  -- la première paire enregistrée gagne : en changer couperait tous les abonnements
  update private.settings s set push_public = p_public, push_private = p_private
  where s.push_public is null and p_public is not null;
  return query select s.push_public, s.push_private from private.settings s;
end $$;

create function public.push_drop(p_endpoint text) returns void
language sql security definer set search_path = '' as $$ delete from public.push_subscriptions where endpoint = p_endpoint $$;

-- Retire les notifications en attente de la file et rend une ligne par téléphone à prévenir.
create function public.push_claim()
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
      when x.kind is null then x.who || ' a publié ' || x.photos || case when x.photos > 1 then ' photos' else ' photo' end || ' dans « ' || x.room_name || ' »'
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

-- ---------------------------------------------------------------- Règles d'accès

alter table public.slots              enable row level security;
alter table public.visits             enable row level security;
alter table public.notes              enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.mutes              enable row level security;

create policy voir on public.slots for select to authenticated using (class_id in (select private.my_classes()));
create policy ajouter on public.slots for insert to authenticated with check (class_id in (select private.my_delegate_classes()));
create policy supprimer on public.slots for delete to authenticated using (class_id in (select private.my_delegate_classes()));

-- La photo doit être visible (règles de la V1), et un signalement reste entre son auteur et les délégués.
create policy voir on public.notes for select to authenticated
  using (class_id in (select private.my_classes())
         and (photo_id is null or exists (select 1 from public.photos p where p.id = photo_id))
         and (kind <> 'signalement' or author_id = (select auth.uid()) or class_id in (select private.my_delegate_classes())));
create policy ajouter on public.notes for insert to authenticated
  with check (class_id in (select private.my_classes()) and author_id = (select auth.uid())
              and (photo_id is null or exists (select 1 from public.photos p where p.id = photo_id and p.deleted_at is null)));
create policy supprimer on public.notes for delete to authenticated
  using (class_id in (select private.my_delegate_classes())
         or (author_id = (select auth.uid()) and class_id in (select private.my_classes())));

create policy voir on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy supprimer on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));
create policy voir on public.mutes for select to authenticated using (user_id = (select auth.uid()));
create policy ajouter on public.mutes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.subjects s where s.id = subject_id));
create policy supprimer on public.mutes for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.slots, public.visits, public.notes, public.push_subscriptions, public.mutes from anon, authenticated;
grant select, insert (id, class_id, subject_id, weekday, starts, ends), delete on public.slots to authenticated;
grant select, insert (id, class_id, photo_id, room_id, kind, body), delete on public.notes to authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant select, insert (subject_id), delete on public.mutes to authenticated;

revoke execute on function public.class_news(uuid), public.mark_seen(uuid, timestamptz), public.resolve_note(uuid, boolean),
  public.push_key(), public.save_push(text, text, text), public.push_setup(text, text), public.push_drop(text), public.push_claim(),
  private.notice_photo(), private.notice_note() from public, anon, authenticated;
grant execute on function public.class_news(uuid), public.mark_seen(uuid, timestamptz), public.resolve_note(uuid, boolean),
  public.push_key(), public.save_push(text, text, text) to authenticated;
grant execute on function public.push_setup(text, text), public.push_drop(text), public.push_claim() to service_role;

commit;
