-- Run once in the Supabase SQL editor.
create table public.progress (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null check (octet_length(data::text) < 1000000),
  rev int not null default 1
);

alter table public.progress enable row level security;
revoke all on public.progress from anon, authenticated;
grant select, insert, update, delete on public.progress to authenticated;

create policy "read own" on public.progress for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "add own" on public.progress for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "change own" on public.progress for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own" on public.progress for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Players can't delete their login record themselves, so this runs with higher rights but only on the caller.
create function public.delete_my_account() returns void
  language sql security definer set search_path = '' as
  $$ delete from auth.users where id = (select auth.uid()) $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
