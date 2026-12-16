-- Executar uma vez no SQL Editor do Supabase de produção.
begin;
alter table public.bipagens enable row level security;
revoke delete on public.bipagens from public, anon;
revoke truncate on public.bipagens from public, anon, authenticated;
grant delete on public.bipagens to authenticated;
drop policy if exists hudson_excluir_bipagem on public.bipagens;
create policy hudson_excluir_bipagem on public.bipagens for delete to authenticated
using ((select public.hudson_perfil()) in ('admin','hudson'));
drop policy if exists hudson_excluir_bipagem_restrita on public.bipagens;
create policy hudson_excluir_bipagem_restrita on public.bipagens as restrictive for delete to authenticated
using ((select public.hudson_perfil()) in ('admin','hudson'));
commit;
