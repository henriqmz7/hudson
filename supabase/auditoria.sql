-- Executar no SQL Editor do Supabase após conferir o esquema de produção.
begin;
create table if not exists public.hudson_auditoria (
 id bigint generated always as identity primary key,
 ocorrido_em timestamptz not null default clock_timestamp(),
 ator_id uuid,
 ator_email text,
 tabela text not null,
 acao text not null check (acao in ('INSERT','UPDATE','DELETE','LOGIN')),
 registro_id text,
 antes jsonb,
 depois jsonb
);
alter table public.hudson_auditoria enable row level security;
revoke all on public.hudson_auditoria from public, anon, authenticated;
grant select on public.hudson_auditoria to authenticated;
drop policy if exists auditoria_admin on public.hudson_auditoria;
create policy auditoria_admin on public.hudson_auditoria for select to authenticated
using ((select public.hudson_perfil()) in ('admin','hudson'));
create index if not exists hudson_auditoria_data on public.hudson_auditoria(ocorrido_em desc,id desc);
create or replace function public.hudson_auditar_mutacao() returns trigger
language plpgsql security definer set search_path='' as $$
declare a jsonb; d jsonb;
begin
 if TG_OP <> 'INSERT' then a := to_jsonb(OLD); end if;
 if TG_OP <> 'DELETE' then d := to_jsonb(NEW); end if;
 if TG_OP = 'UPDATE' and a = d then return NEW; end if;
 insert into public.hudson_auditoria(ator_id,ator_email,tabela,acao,registro_id,antes,depois)
 values(auth.uid(),auth.jwt()->>'email',TG_TABLE_NAME,TG_OP,coalesce(d->>'id',a->>'id'),a,d);
 if TG_OP='DELETE' then return OLD; end if;
 return NEW;
end $$;
revoke all on function public.hudson_auditar_mutacao() from public, anon, authenticated;
drop trigger if exists hudson_auditar_bipagens on public.bipagens;
create trigger hudson_auditar_bipagens after insert or update or delete on public.bipagens
for each row execute function public.hudson_auditar_mutacao();
drop trigger if exists hudson_auditar_entregadores on public.entregadores;
create trigger hudson_auditar_entregadores after insert or update or delete on public.entregadores
for each row execute function public.hudson_auditar_mutacao();
create or replace function public.hudson_auditar_acesso() returns void
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(public.hudson_perfil(),'') not in ('admin','hudson','operador') then
 raise exception 'Acesso não autorizado' using errcode='42501'; end if;
 insert into public.hudson_auditoria(ator_id,ator_email,tabela,acao)
 values(auth.uid(),auth.jwt()->>'email','hudson','LOGIN');
end $$;
revoke all on function public.hudson_auditar_acesso() from public, anon;
grant execute on function public.hudson_auditar_acesso() to authenticated;
commit;
