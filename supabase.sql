-- Tables pour partager les données de la plateforme entre tous les enseignants.
-- À exécuter une fois dans Supabase > SQL Editor.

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

alter table app_state enable row level security;
alter table reservations enable row level security;

-- Accès lecture/écriture avec la clé publique (site interne à l'établissement).
create policy "lecture config" on app_state for select using (true);
create policy "ecriture config" on app_state for insert with check (true);
create policy "maj config" on app_state for update using (true);
create policy "lecture res" on reservations for select using (true);
create policy "ajout res" on reservations for insert with check (true);
create policy "maj res" on reservations for update using (true);
create policy "suppr res" on reservations for delete using (true);
