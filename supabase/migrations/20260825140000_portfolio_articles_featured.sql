-- Articles featured fields (is_featured, display_order) live inside portfolio_content.body JSON.
-- No schema change required — body remains a JSONB array of article objects.
--
-- Source of truth after deploy: Supabase row content_key = 'articles'.
-- Seed file: articles.json (fallback + default featured metadata when fields are absent on remote).
--
-- To push the current portfolio articles (including featured flags) to Supabase:
--   1. Open /admin while signed in to Supabase
--   2. Go to Articles — any save (toggle featured, reorder, edit) persists the full body via upsert
--   3. Or use Export articles.json then upsert manually in SQL Editor if needed

comment on table public.portfolio_content is
  'Contenu portfolio par clé (projects, articles, experiences, skills, impact). Articles : is_featured + display_order dans body JSON.';
