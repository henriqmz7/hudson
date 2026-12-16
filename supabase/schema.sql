-- Hudson Bipagem: esquema do banco (Supabase / Postgres)

create table if not exists public.bipagens (
  id          bigint generated always as identity primary key,
  codigo      text not null check (char_length(codigo) between 4 and 60),
  tipo        text not null default 'recebimento'
              check (tipo in ('recebimento','expedicao','entrega','devolucao','problema','outro')),
  origem      text not null default 'manual' check (origem in ('imile','manual')),
  lote        text,
  observacao  text,
  pagina      text,
  usuario_id  uuid not null default auth.uid() references auth.users(id),
  usuario_email text default (auth.jwt() ->> 'email'),
  criado_em   timestamptz not null default now()
);

create index if not exists bipagens_codigo_idx on public.bipagens (codigo);
create index if not exists bipagens_criado_idx on public.bipagens (criado_em desc);

alter table public.bipagens enable row level security;

drop policy if exists "equipe le" on public.bipagens;
create policy "equipe le" on public.bipagens
  for select to authenticated using (true);

drop policy if exists "equipe bipa" on public.bipagens;
create policy "equipe bipa" on public.bipagens
  for insert to authenticated with check (usuario_id = (select auth.uid()));

-- Situação atual de cada encomenda = última bipagem dela
create or replace view public.encomendas
with (security_invoker = true) as
select distinct on (codigo)
  codigo,
  tipo        as situacao,
  lote,
  criado_em   as ultima_bipagem,
  usuario_email as ultimo_usuario,
  (select min(b2.criado_em) from public.bipagens b2 where b2.codigo = b.codigo) as primeira_bipagem,
  (select count(*) from public.bipagens b2 where b2.codigo = b.codigo) as total_bipagens
from public.bipagens b
order by codigo, criado_em desc;

grant select on public.encomendas to authenticated;

-- Atualização em tempo real do painel
do $$ begin
  alter publication supabase_realtime add table public.bipagens;
exception when duplicate_object then null; end $$;
