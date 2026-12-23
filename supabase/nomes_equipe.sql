begin;
create or replace function public.hudson_nomes_equipe()
returns table(email text,nome text)
language sql stable security definer set search_path='' as $$
 select u.email::text, coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),nullif(trim(u.raw_user_meta_data->>'name'),''),nullif(trim(u.raw_user_meta_data->>'display_name'),''),case when u.email='hudson.dono@example.com' then 'Hudson' else u.email::text end)
 from auth.users u join public.equipe e on e.email=u.email
 where public.hudson_perfil() in ('admin','hudson','operador')
$$;
revoke all on function public.hudson_nomes_equipe() from public,anon;
grant execute on function public.hudson_nomes_equipe() to authenticated;
commit;
