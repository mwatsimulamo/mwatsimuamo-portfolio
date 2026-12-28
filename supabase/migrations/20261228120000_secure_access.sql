-- ============================================================
-- Sécurisation des accès du portfolio
-- À exécuter dans Supabase → SQL Editor (tout le fichier, en une fois).
--
-- AVANT D'EXÉCUTER : remplacer REMPLACER_PAR_EMAIL_ADMIN (une seule
-- occurrence, plus bas) par l'email du compte utilisé sur /admin.
-- Ne pas committer l'email dans le dépôt public.
--
-- Si l'email ne correspond à aucun compte, tout est annulé : rien ne change.
-- Le script peut être relancé sans erreur.
-- ============================================================

begin;

-- 1) Liste des administrateurs ------------------------------------------
create table if not exists public.portfolio_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Aucune policy : la table est illisible et non modifiable depuis le site.
alter table public.portfolio_admins enable row level security;
revoke all on public.portfolio_admins from public, anon, authenticated;

do $$
declare
  admin_email constant text := 'REMPLACER_PAR_EMAIL_ADMIN';
begin
  insert into public.portfolio_admins (user_id)
  select id from auth.users where lower(email) = lower(trim(admin_email))
  on conflict (user_id) do nothing;

  if not exists (select 1 from public.portfolio_admins) then
    raise exception 'Aucun compte trouvé pour "%". Mettez l''email du compte /admin. Rien n''a été modifié.', admin_email;
  end if;
end
$$;

create or replace function public.is_portfolio_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.portfolio_admins where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_portfolio_admin() from public, anon;
grant execute on function public.is_portfolio_admin() to authenticated, service_role;

-- 2) Suppression de toutes les anciennes policies de ces tables ----------
do $$
declare
  p record;
begin
  for p in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('portfolio_content', 'article_engagement', 'newsletter_subscribers')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end
$$;

alter table public.portfolio_content enable row level security;
alter table public.article_engagement enable row level security;
alter table public.newsletter_subscribers enable row level security;

-- 3) Contenus : lecture publique, écriture admin -------------------------
create policy "portfolio_content_read_all"
  on public.portfolio_content for select
  using (true);

create policy "portfolio_content_write_admin"
  on public.portfolio_content for all
  to authenticated
  using ((select public.is_portfolio_admin()))
  with check ((select public.is_portfolio_admin()));

-- 4) Images : lecture publique, écriture admin ---------------------------
drop policy if exists "portfolio_inline_images_auth_insert" on storage.objects;
drop policy if exists "portfolio_inline_images_auth_update" on storage.objects;
drop policy if exists "portfolio_inline_images_auth_delete" on storage.objects;
drop policy if exists "portfolio_inline_images_admin_write" on storage.objects;
create policy "portfolio_inline_images_admin_write"
  on storage.objects for all
  to authenticated
  using (bucket_id = 'portfolio-inline-images' and (select public.is_portfolio_admin()))
  with check (bucket_id = 'portfolio-inline-images' and (select public.is_portfolio_admin()));

-- 5) Newsletter : inscription publique, lecture admin --------------------
create policy "newsletter_subscribe_all"
  on public.newsletter_subscribers for insert
  with check (
    active = true
    and char_length(trim(email)) >= 5
    and email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
    and lang in ('fr', 'en')
  );

create policy "newsletter_read_admin"
  on public.newsletter_subscribers for select
  to authenticated
  using ((select public.is_portfolio_admin()));

-- 6) Likes et commentaires : lecture publique, écriture par fonctions ----
create policy "article_engagement_read_all"
  on public.article_engagement for select
  using (true);

revoke insert, update, delete, truncate on public.article_engagement
  from public, anon, authenticated;

-- Interne : crée la ligne si besoin et la verrouille.
create or replace function public.lock_article_engagement(p_slug text)
returns public.article_engagement
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.article_engagement;
begin
  if p_slug is null or p_slug !~ '^[^[:space:][:cntrl:]]{1,200}$' then
    raise exception 'invalid_slug';
  end if;
  insert into public.article_engagement (article_slug) values (p_slug)
  on conflict (article_slug) do nothing;
  select * into r from public.article_engagement where article_slug = p_slug for update;
  return r;
end
$$;

create or replace function public.add_article_like(p_slug text)
returns public.article_engagement
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.article_engagement;
begin
  perform public.lock_article_engagement(p_slug);
  update public.article_engagement
  set likes = likes + 1, updated_at = now()
  where article_slug = p_slug
  returning * into r;
  return r;
end
$$;

create or replace function public.add_article_reaction(p_slug text, p_emoji text)
returns public.article_engagement
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.article_engagement;
begin
  if p_emoji is null or p_emoji not in ('👍', '🔥', '❤️', '👏', '🎉') then
    raise exception 'invalid_reaction';
  end if;
  perform public.lock_article_engagement(p_slug);
  update public.article_engagement
  set reactions = jsonb_set(
        reactions, array[p_emoji],
        to_jsonb(coalesce((reactions ->> p_emoji)::bigint, 0) + 1)
      ),
      updated_at = now()
  where article_slug = p_slug
  returning * into r;
  return r;
end
$$;

create or replace function public.add_article_comment(p_slug text, p_name text, p_text text)
returns public.article_engagement
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.article_engagement;
  v_name text := coalesce(nullif(trim(p_name), ''), 'Lecteur');
  v_text text := trim(coalesce(p_text, ''));
begin
  if char_length(v_text) not between 1 and 2000 or char_length(v_name) > 80 then
    raise exception 'invalid_comment';
  end if;
  r := public.lock_article_engagement(p_slug);
  -- On refuse au-delà de la limite plutôt que d'effacer d'anciens commentaires.
  if jsonb_array_length(r.comments) >= 500 then
    raise exception 'too_many_comments';
  end if;
  -- Frein anti-spam simple : 5 commentaires par minute et par article.
  if (select count(*) from jsonb_array_elements(r.comments) c
      where (c ->> 'created_at')::timestamptz > now() - interval '1 minute') >= 5 then
    raise exception 'too_fast';
  end if;
  update public.article_engagement
  set comments = jsonb_build_array(jsonb_build_object(
        'id', gen_random_uuid()::text,
        'name', v_name,
        'text', v_text,
        'date', to_char(now() at time zone 'UTC', 'DD/MM/YYYY HH24:MI') || ' UTC',
        'created_at', now()
      )) || comments,
      updated_at = now()
  where article_slug = p_slug
  returning * into r;
  return r;
end
$$;

create or replace function public.delete_article_comment(p_slug text, p_comment_id text)
returns public.article_engagement
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.article_engagement;
begin
  if not public.is_portfolio_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  perform public.lock_article_engagement(p_slug);
  -- Les anciens commentaires sans id sont désignés par « legacy-<position> ».
  update public.article_engagement e
  set comments = coalesce((
        select jsonb_agg(c.item order by c.n)
        from jsonb_array_elements(e.comments) with ordinality as c(item, n)
        where coalesce(nullif(c.item ->> 'id', ''), 'legacy-' || (c.n - 1))
              is distinct from p_comment_id
      ), '[]'::jsonb),
      updated_at = now()
  where e.article_slug = p_slug
  returning * into r;
  return r;
end
$$;

revoke all on function public.lock_article_engagement(text) from public, anon, authenticated;
revoke all on function public.add_article_like(text) from public;
revoke all on function public.add_article_reaction(text, text) from public;
revoke all on function public.add_article_comment(text, text, text) from public;
revoke all on function public.delete_article_comment(text, text) from public, anon;
grant execute on function public.add_article_like(text) to anon, authenticated;
grant execute on function public.add_article_reaction(text, text) to anon, authenticated;
grant execute on function public.add_article_comment(text, text, text) to anon, authenticated;
grant execute on function public.delete_article_comment(text, text) to authenticated;

commit;

-- 7) Contrôle : le résultat doit lister votre seul compte admin ----------
select u.email as compte_admin
from public.portfolio_admins a join auth.users u on u.id = a.user_id;
