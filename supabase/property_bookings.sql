-- Agistment/training online bookings — run once in Supabase → SQL Editor → New query → Run.
-- Safe to run more than once.

create table if not exists property_bookings (
  id              text primary key,
  account_id      text,
  account_name    text,
  horse_name      text,
  status          text default 'pending',   -- pending | accepted | declined
  data            jsonb,                      -- all form answers + signatures
  signed_at       timestamptz,
  deposit_paid    boolean default false,
  deposit_paid_at timestamptz,
  deposit_amount  numeric,
  horse_id        text,                       -- set when accepted
  decided_at      timestamptz,
  created_at      timestamptz default now()
);

alter table accounts add column if not exists email text;
alter table property_horses add column if not exists account_id text;

alter table property_bookings enable row level security;
drop policy if exists "anon all" on property_bookings;
create policy "anon all" on property_bookings for all to anon, authenticated using (true) with check (true);
grant all on property_bookings to anon, authenticated;
