-- Run once in the Supabase SQL editor. Safe to run again.
create table if not exists public.flights (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 80),
  date date not null,
  airline text not null default '' check (char_length(airline) <= 80),
  operator text not null default '' check (char_length(operator) <= 80),
  number text not null default '' check (char_length(number) <= 12),
  origin text not null check (origin ~ '^[A-Z]{3}$'),
  destination text not null default '' check (destination ~ '^([A-Z]{3})?$'),
  time text not null default '' check (char_length(time) <= 60),
  note text not null default '' check (char_length(note) <= 500),
  needs_check boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Each signed-in person can see and change their own flights, and nothing else. Signed-out visitors get nothing.
alter table public.flights enable row level security;
revoke all on public.flights from anon, authenticated;
grant select, insert, update, delete on public.flights to authenticated;
drop policy if exists "own flights" on public.flights;
create policy "own flights" on public.flights for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- A ceiling per person, so one account cannot fill the free database.
create or replace function public.limit_flights() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.flights where user_id = new.user_id) >= 5000
     and not exists (select 1 from public.flights where user_id = new.user_id and id = new.id) then
    raise exception 'Flight limit reached';
  end if;
  return new;
end $$;
drop trigger if exists limit_flights on public.flights;
create trigger limit_flights before insert on public.flights for each row execute function public.limit_flights();

-- Lets people erase their own account; their flights go with it.
create or replace function public.delete_my_account() returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
