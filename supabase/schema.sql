-- Wild Movement Training · sincronización entre dispositivos
-- Pega TODO este archivo en Supabase → SQL Editor → «Run». Es seguro ejecutarlo más de una vez.
-- Crea una única tabla de registros (una fila por dato de la app), las reglas de acceso (cada cuenta solo ve y toca lo suyo)
-- y la función que guarda un registro SOLO si es más reciente que el que ya hay.

create table if not exists public.records (
  id                text        not null,                                  -- id del registro (UUID de la app)
  store             text        not null check (store ~ '^[A-Za-z]{1,40}$'),  -- programs, exercises, workoutLogs…
  owner_id          uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  data              jsonb       not null,                                  -- el registro completo
  client_updated_at timestamptz not null,                                  -- cuándo se modificó en el dispositivo
  server_updated_at timestamptz not null default clock_timestamp(),        -- cuándo llegó al servidor (para bajar cambios)
  deleted           boolean     not null default false,                    -- borrado lógico
  primary key (owner_id, store, id)
);

create index if not exists records_pull_idx on public.records (owner_id, server_updated_at);

alter table public.records enable row level security;

drop policy if exists "records: leer lo propio"      on public.records;
drop policy if exists "records: insertar lo propio"  on public.records;
drop policy if exists "records: actualizar lo propio" on public.records;
drop policy if exists "records: borrar lo propio"    on public.records;

create policy "records: leer lo propio"       on public.records for select to authenticated using      (owner_id = (select auth.uid()));
create policy "records: insertar lo propio"   on public.records for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "records: actualizar lo propio" on public.records for update to authenticated using      (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "records: borrar lo propio"     on public.records for delete to authenticated using      (owner_id = (select auth.uid()));

revoke all on public.records from anon;
grant select, insert, update, delete on public.records to authenticated;

-- Guarda un lote de registros. Solo sustituye uno existente si el nuevo es MÁS RECIENTE (gana el último cambio).
create or replace function public.sync_push(rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  r jsonb;
  c integer;
  n integer := 0;
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '28000';
  end if;
  for r in select * from jsonb_array_elements(coalesce(rows, '[]'::jsonb)) loop
    insert into public.records as t (id, store, owner_id, data, client_updated_at, deleted, server_updated_at)
    values (r->>'id', r->>'store', auth.uid(), r->'data', (r->>'client_updated_at')::timestamptz, coalesce((r->>'deleted')::boolean, false), clock_timestamp())
    on conflict (owner_id, store, id) do update
      set data              = excluded.data,
          client_updated_at = excluded.client_updated_at,
          deleted           = excluded.deleted,
          server_updated_at = clock_timestamp()
      where t.client_updated_at < excluded.client_updated_at;
    get diagnostics c = row_count;
    n := n + c;
  end loop;
  return n;
end;
$$;

revoke all on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;
