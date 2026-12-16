-- Aplicar sobre o banco Hudson em uso, onde equipe e entregadores já existem.
begin;

do $$ begin
 if (select count(*) from auth.users where email_confirmed_at is not null and
 ((id='05ab4b27-2195-45c0-b1c1-359fd58a27e7' and email='henriqmz7@gmail.com') or
 (id='b0789923-e365-4123-9e9e-15427cf45107' and email='hudson.dono@example.com'))) <> 2 then
 raise exception 'Confira os dois usuários'; end if;
 update public.equipe set admin=true where email in ('henriqmz7@gmail.com','hudson.dono@example.com');
 if (select count(*) from public.equipe where admin and email in ('henriqmz7@gmail.com','hudson.dono@example.com'))<>2 then raise exception 'Confira a equipe'; end if;
end $$;
create or replace function public.hudson_perfil() returns text
language sql stable security definer set search_path = '' as $$
 select case
 when e.admin and u.id='05ab4b27-2195-45c0-b1c1-359fd58a27e7' and e.email='henriqmz7@gmail.com' then 'admin'
 when e.admin and u.id='b0789923-e365-4123-9e9e-15427cf45107' and e.email='hudson.dono@example.com' then 'hudson'
 else 'operador' end
 from auth.users u join public.equipe e on e.email=u.email
 where u.id=auth.uid() and u.email_confirmed_at is not null
$$;
revoke all on function public.hudson_perfil() from public, anon;
grant execute on function public.hudson_perfil() to authenticated;

-- As políticas restritivas também se aplicam se já houver uma política ampla.
alter table public.entregadores enable row level security;
revoke all on public.entregadores from anon, public;
revoke truncate, delete on public.entregadores from authenticated;
grant select, insert, update on public.entregadores to authenticated;
drop policy if exists hudson_le on public.entregadores;
create policy hudson_le on public.entregadores for select to authenticated using (true);
drop policy if exists hudson_visibilidade on public.entregadores;
create policy hudson_visibilidade on public.entregadores as restrictive for select to authenticated
 using ((select public.hudson_perfil()) in ('admin','hudson')
   or ((select public.hudson_perfil())='operador' and ativo));
drop policy if exists hudson_admin on public.entregadores;
create policy hudson_admin on public.entregadores for all to authenticated
 using ((select public.hudson_perfil()) in ('admin','hudson'))
 with check ((select public.hudson_perfil()) in ('admin','hudson'));
drop policy if exists hudson_inserir on public.entregadores;
create policy hudson_inserir on public.entregadores as restrictive for insert to authenticated
 with check ((select public.hudson_perfil()) in ('admin','hudson'));
drop policy if exists hudson_editar on public.entregadores;
create policy hudson_editar on public.entregadores as restrictive for update to authenticated
 using ((select public.hudson_perfil()) in ('admin','hudson'))
 with check ((select public.hudson_perfil()) in ('admin','hudson'));

create or replace function public.hudson_desempenho(inicio timestamptz, fim timestamptz)
returns table(nome text,total bigint,entregue bigint,problema bigint,pendente bigint)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if coalesce(public.hudson_perfil(),'') not in ('admin','hudson') then
    raise exception 'Acesso exclusivo de administrador' using errcode='42501';
  end if;
  return query
  with saidas as (
    select distinct on (b.entregador_id, case when b.entregador_id is null then b.observacao end,b.codigo)
      b.entregador_id, b.observacao, b.codigo, b.criado_em
    from public.bipagens b
    where b.tipo='expedicao' and b.criado_em >= inicio and b.criado_em < fim
    order by b.entregador_id, case when b.entregador_id is null then b.observacao end,b.codigo,b.criado_em desc,b.id desc
  ), resultados as (
    select s.entregador_id, coalesce(e.nome,s.observacao,'Sem entregador')::text as motorista,
      coalesce(max(case when b.tipo='entrega' then 2 when b.tipo in ('problema','devolucao') then 1 else 0 end),0) as estado
    from saidas s left join public.entregadores e on e.id=s.entregador_id
    left join public.bipagens b on b.codigo=s.codigo and b.criado_em>s.criado_em
    group by s.entregador_id,e.nome,s.observacao,s.codigo
  )
  select r.motorista,count(*),count(*) filter(where estado=2),count(*) filter(where estado=1),count(*) filter(where estado=0)
  from resultados r group by r.entregador_id,r.motorista order by count(*) desc,r.motorista;
end $$;
revoke all on function public.hudson_desempenho(timestamptz,timestamptz) from public, anon;
grant execute on function public.hudson_desempenho(timestamptz,timestamptz) to authenticated;
commit;
