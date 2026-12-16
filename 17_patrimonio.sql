-- ============================================================
-- Finanzas Familiares - 17: Patrimonio completo
-- Ejecutar una vez en Supabase > SQL Editor > New query (requiere el 16).
-- Si Supabase advierte "destructive operations", elegir "Run without RLS":
-- este script no borra datos (solo crea tablas nuevas y carga los deptos).
--
-- Agrega lo que la app no tenia para calcular el patrimonio:
--   * patrimonio_items: departamentos, hipotecas, CAE y cualquier otro bien o
--     deuda, en UF o en pesos, con su dueño. Se editan desde la app.
--   * patrimonio_fotos: una "foto" del patrimonio por mes, para ver como
--     evoluciona (la app la guarda sola al abrir la pantalla).
-- Inversiones, fondos, cuenta corriente y tarjeta NO se cargan aqui: la
-- pantalla los toma de lo que ya registra la app.
--
-- Carga inicial (datos del proyecto Departamentos, diciembre 2026):
--   Depto 630 + est. 129  - Lalo  - 2.800 UF / Hipoteca MetLife 2.769 UF, 323 cuotas
--   Depto 543 + est. 85   - Lalo  - 2.800 UF / Hipoteca BCI     2.793 UF, 327 cuotas
--   Depto 535 + est. 149  - Rocha - 2.800 UF / Hipoteca MetLife 2.753 UF, 322 cuotas
--   CAE                   - Lalo  - saldo por confirmar (queda en 0 hasta que se ingrese)
-- Correrlo de nuevo no duplica nada.
-- ============================================================


-- ---------- 1. TABLAS ----------
create table if not exists patrimonio_items (
  id                serial primary key,
  tipo              text not null check (tipo in ('ACTIVO', 'DEUDA')),
  clase             text not null check (clase in ('PROPIEDAD', 'HIPOTECA', 'CREDITO', 'VEHICULO', 'OTRO')),
  nombre            text not null,
  detalle           text,
  moneda            text not null default 'UF' check (moneda in ('UF', 'CLP')),
  valor             numeric(14, 2) not null default 0 check (valor >= 0),
  valor_fecha       date not null default current_date,      -- cuando se actualizo el valor
  persona_id        int references personas(id),              -- null = de los dos (50/50)
  propiedad_id      int references patrimonio_items(id),      -- hipoteca: de que depto es
  cuotas_restantes  int,
  opcional          boolean not null default false,           -- se puede ver el patrimonio con o sin (CAE)
  orden             int not null default 0,
  activo            boolean not null default true,
  actualizado_en    timestamptz not null default now()
);

create table if not exists patrimonio_fotos (
  periodo         text primary key,        -- YYYY-MM
  uf              numeric(10, 2) not null,
  total           bigint not null,         -- patrimonio neto (con todo)
  detalle         jsonb not null,          -- totales por persona y por rubro
  actualizado_en  timestamptz not null default now()
);


-- ---------- 2. SEGURIDAD: solo la familia ----------
alter table patrimonio_items enable row level security;
alter table patrimonio_fotos enable row level security;
revoke all on patrimonio_items, patrimonio_fotos from anon;
grant select, insert, update, delete on patrimonio_items, patrimonio_fotos to authenticated;
grant usage, select on sequence patrimonio_items_id_seq to authenticated;

do $$
declare t text;
begin
  foreach t in array array['patrimonio_items', 'patrimonio_fotos']
  loop
    if not exists (select 1 from pg_policies where tablename = t and policyname = 'familia_lee_' || t) then
      execute format('create policy "familia_lee_%1$s" on public.%1$I for select to authenticated using (es_familia())', t);
    end if;
    if not exists (select 1 from pg_policies where tablename = t and policyname = 'familia_escribe_' || t) then
      execute format('create policy "familia_escribe_%1$s" on public.%1$I for all to authenticated using (es_familia()) with check (es_familia())', t);
    end if;
  end loop;
end $$;

-- quien cambio el valor de un depto o una deuda queda registrado
drop trigger if exists trg_auditoria on patrimonio_items;
create trigger trg_auditoria after insert or update or delete on patrimonio_items
  for each row execute function registrar_auditoria();

-- sincronizacion entre telefonos
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'patrimonio_items') then
    alter publication supabase_realtime add table patrimonio_items;
  end if;
end $$;


-- ---------- 3. CARGA INICIAL ----------
do $$
declare
  v_rocha int;
  v_lalo  int;
  v_630   int;
  v_543   int;
  v_535   int;
begin
  if exists (select 1 from patrimonio_items) then
    raise notice 'Ya habia bienes y deudas cargados: no se carga nada de nuevo.';
    return;
  end if;

  select id into v_rocha from personas where nombre ilike 'roc%' order by id limit 1;
  select id into v_lalo  from personas where nombre ilike 'lalo%' order by id limit 1;
  if v_rocha is null or v_lalo is null then
    raise exception 'No encontre a Rocha o a Lalo en la tabla personas.';
  end if;

  insert into patrimonio_items (tipo, clase, nombre, detalle, moneda, valor, persona_id, orden)
  values ('ACTIVO', 'PROPIEDAD', 'Depto 630', 'Edificio Vivaceta, Conchali. 3D/1B, terraza, est. 129. Compra 3.600 UF con bono pie; valor real aprox. 2.800 UF', 'UF', 2800, v_lalo, 1)
  returning id into v_630;
  insert into patrimonio_items (tipo, clase, nombre, detalle, moneda, valor, persona_id, orden)
  values ('ACTIVO', 'PROPIEDAD', 'Depto 543', 'Edificio Vivaceta, Conchali. 3D/1B, terraza, est. 85. Compra 3.600 UF con bono pie; valor real aprox. 2.800 UF', 'UF', 2800, v_lalo, 2)
  returning id into v_543;
  insert into patrimonio_items (tipo, clase, nombre, detalle, moneda, valor, persona_id, orden)
  values ('ACTIVO', 'PROPIEDAD', 'Depto 535', 'Edificio Vivaceta, Conchali. 3D/1B, terraza, est. 149. Compra 3.600 UF con bono pie; valor real aprox. 2.800 UF', 'UF', 2800, v_rocha, 3)
  returning id into v_535;

  insert into patrimonio_items (tipo, clase, nombre, detalle, moneda, valor, persona_id, propiedad_id, cuotas_restantes, orden) values
    ('DEUDA', 'HIPOTECA', 'Hipoteca MetLife Lalo', 'Saldo estimado con el dividendo de diciembre pagado', 'UF', 2769, v_lalo,  v_630, 323, 1),
    ('DEUDA', 'HIPOTECA', 'Hipoteca BCI',          'Saldo segun tabla del banco, con diciembre pagado',   'UF', 2793, v_lalo,  v_543, 327, 2),
    ('DEUDA', 'HIPOTECA', 'Hipoteca MetLife Rocha', 'Saldo estimado con el dividendo de diciembre pagado', 'UF', 2753, v_rocha, v_535, 322, 3);

  insert into patrimonio_items (tipo, clase, nombre, detalle, moneda, valor, persona_id, opcional, orden)
  values ('DEUDA', 'CREDITO', 'CAE', 'Credito universitario. Falta ingresar el saldo', 'CLP', 0, v_lalo, true, 4);
end $$;


-- ---------- 4. PERMISOS DE FUNCIONES (igual que en los scripts anteriores) ----------
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function ping() to anon;

select nombre, tipo, moneda, valor, cuotas_restantes from patrimonio_items order by tipo, orden;
