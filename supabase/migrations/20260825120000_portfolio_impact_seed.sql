-- Seed Impact & Contributions metrics in portfolio_content (optional — skipped if row exists)
-- Uses the same storage model as articles, projects, experiences, and skills.

insert into public.portfolio_content (content_key, body)
values (
  'impact',
  '[
    {"id":"impact-onboarded","value":"150+","label":"People onboarded into the Cardano ecosystem","display_order":1,"is_visible":true,"is_featured":true,"created_at":"2026-08-25T00:00:00.000Z","updated_at":"2026-08-25T00:00:00.000Z"},
    {"id":"impact-articles","value":"30+","label":"Cardano & Web3 articles published","display_order":2,"is_visible":true,"is_featured":true,"created_at":"2026-08-25T00:00:00.000Z","updated_at":"2026-08-25T00:00:00.000Z"},
    {"id":"impact-proposals","value":"417","label":"Project Catalyst proposals reviewed","display_order":3,"is_visible":true,"is_featured":true,"created_at":"2026-08-25T00:00:00.000Z","updated_at":"2026-08-25T00:00:00.000Z"},
    {"id":"impact-milestones","value":"75+","label":"Project Catalyst milestones reviewed","display_order":4,"is_visible":true,"is_featured":true,"created_at":"2026-08-25T00:00:00.000Z","updated_at":"2026-08-25T00:00:00.000Z"},
    {"id":"impact-events-hosted","value":"5+","label":"Cardano & Web3 events hosted","display_order":5,"is_visible":true,"is_featured":false,"created_at":"2026-08-25T00:00:00.000Z","updated_at":"2026-08-25T00:00:00.000Z"},
    {"id":"impact-events-speaker","value":"10+","label":"Cardano & Web3 events co-hosted or joined as speaker","display_order":6,"is_visible":true,"is_featured":false,"created_at":"2026-08-25T00:00:00.000Z","updated_at":"2026-08-25T00:00:00.000Z"},
    {"id":"impact-cardano-projects","value":"3","label":"Cardano-focused projects contributed to","display_order":7,"is_visible":true,"is_featured":false,"created_at":"2026-08-25T00:00:00.000Z","updated_at":"2026-08-25T00:00:00.000Z"},
    {"id":"impact-web2-projects","value":"3","label":"Web2 projects contributed to","display_order":8,"is_visible":true,"is_featured":false,"created_at":"2026-08-25T00:00:00.000Z","updated_at":"2026-08-25T00:00:00.000Z"}
  ]'::jsonb
)
on conflict (content_key) do nothing;

comment on table public.portfolio_content is
  'Une ligne par clé : projects | articles | experiences | skills | impact (body = tableau ou objet JSON)';
