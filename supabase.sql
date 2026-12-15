-- =====================================================================
-- Plateforme des salles de TP : base de données partagée et accès privé.
-- À exécuter une fois dans Supabase > SQL Editor > New query > Run.
-- AVANT d'exécuter : remplacez VOTRE_EMAIL@exemple.com (tout en bas)
-- par votre propre adresse email (vous serez administrateur).
-- =====================================================================

-- Membres autorisés : seuls ces emails peuvent voir et utiliser la plateforme.
create table if not exists membres (
  email text primary key,
  teacher_id text,               -- identifiant du professeur (t1, t2…) lié au compte
  is_admin boolean not null default false,
  created_at timestamptz default now()
);

create table if not exists app_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz default now()
);

create table if not exists reservations (
  id text primary key,
  data jsonb not null,
  created_at timestamptz default now()
);

-- Fonctions d'aide (exécutées avec les droits du propriétaire pour lire "membres").
create or replace function public.mon_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function public.est_membre() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from membres where email = public.mon_email())
$$;

create or replace function public.est_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from membres where email = public.mon_email() and is_admin)
$$;

create or replace function public.mon_professeur() returns text
language sql stable security definer set search_path = public as $$
  select teacher_id from membres where email = public.mon_email()
$$;

alter table membres enable row level security;
alter table app_state enable row level security;
alter table reservations enable row level security;

-- Supprime d'anciennes règles éventuelles (version sans connexion).
drop policy if exists "lecture config" on app_state;
drop policy if exists "ecriture config" on app_state;
drop policy if exists "maj config" on app_state;
drop policy if exists "lecture res" on reservations;
drop policy if exists "ajout res" on reservations;
drop policy if exists "maj res" on reservations;
drop policy if exists "suppr res" on reservations;

-- membres : chacun voit sa ligne, l'administrateur gère tout.
create policy "membres_lecture" on membres for select to authenticated
  using (email = public.mon_email() or public.est_admin());
create policy "membres_gestion" on membres for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

-- configuration (salles, professeurs, vacances…) : lecture membres, écriture admin.
create policy "config_lecture" on app_state for select to authenticated using (public.est_membre());
create policy "config_ajout" on app_state for insert to authenticated with check (public.est_admin());
create policy "config_maj" on app_state for update to authenticated using (public.est_admin());

-- réservations : tous les membres voient tout ; chacun gère les siennes ; l'admin gère tout.
create policy "res_lecture" on reservations for select to authenticated using (public.est_membre());
create policy "res_ajout" on reservations for insert to authenticated
  with check (public.est_admin() or (public.est_membre() and data ->> 'teacherId' = public.mon_professeur()));
create policy "res_maj" on reservations for update to authenticated
  using (public.est_admin() or data ->> 'teacherId' = public.mon_professeur())
  with check (public.est_admin() or data ->> 'teacherId' = public.mon_professeur());
create policy "res_suppr" on reservations for delete to authenticated
  using (public.est_admin() or data ->> 'teacherId' = public.mon_professeur());

-- Premier administrateur (KARAMI Mohamed = t8 dans la liste initiale).
insert into membres (email, teacher_id, is_admin)
values (lower('VOTRE_EMAIL@exemple.com'), 't8', true)
on conflict (email) do update set is_admin = true;
