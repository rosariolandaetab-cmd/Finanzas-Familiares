-- ============================================================
-- Finanzas Familiares - 14: Fase 1 "que todo cuadre"
-- Ejecutar una vez en Supabase > SQL Editor > New query (requiere el 13).
-- Si Supabase advierte "destructive operations", elegir "Run without RLS":
-- este script no borra datos.
--
-- 1. Cada operacion de varios pasos (aporte a inversion o a un fondo, retiros,
--    traspasos, pagar la tarjeta...) pasa a ser UNA funcion de la base de
--    datos: se guarda completa o no se guarda nada. Antes la app hacia 3 a 5
--    guardados separados y, si se cortaba la señal, quedaban a medias.
-- 2. Pagar tarjeta de verdad: crea el movimiento "Pago tarjeta credito" desde
--    la cuenta corriente, marca las compras como pagadas con la FECHA DEL PAGO
--    y deja el pago registrado como ciclo de la tarjeta.
-- 3. Registro de cambios: quien creo, edito o borro cada movimiento y cuando.
-- 4. Sincronizacion: lo que anota uno aparece solo en el telefono del otro.
-- ============================================================


-- ============ HELPERS ============

-- valor cuota actual del portafolio (1000 si todavia no hay cuotas)
create or replace function _valor_cuota() returns numeric
language sql stable as $$
  select case when coalesce((select sum(cuotas) from inversion_cuotas), 0) > 0
              then coalesce((select sum(monto) from inversion_activo_movs), 0) / (select sum(cuotas) from inversion_cuotas)
              else 1000 end
$$;

-- compra (monto > 0) o vende (monto < 0) cuotas para una persona al valor dado
create or replace function _mover_cuotas(p_op uuid, p_fecha date, p_participante int, p_monto bigint, p_valor numeric)
returns void language sql as $$
  insert into inversion_cuotas (operacion_id, fecha, participante_id, cuotas, valor_cuota, monto)
  values (p_op, p_fecha, p_participante, p_monto / p_valor, p_valor, p_monto)
$$;

create or replace function _pesos(p_monto bigint) returns text
language sql immutable as $$ select '$' || replace(to_char(p_monto, 'FM999,999,999,999'), ',', '.') $$;

-- reparte p_monto entre participantes segun pesos, sin perder pesos por redondeo
create or replace function _repartir(p_monto bigint, p_ids int[], p_pesos numeric[])
returns table (participante_id int, monto bigint) language plpgsql immutable as $$
declare
  v_total numeric := 0;
  v_asignado bigint := 0;
  v_parte bigint;
  i int;
begin
  for i in 1 .. coalesce(array_length(p_ids, 1), 0) loop v_total := v_total + p_pesos[i]; end loop;
  if v_total <= 0 then raise exception 'No hay a quien repartir.'; end if;
  for i in 1 .. array_length(p_ids, 1) loop
    if i = array_length(p_ids, 1) then v_parte := p_monto - v_asignado;
    else v_parte := round(p_monto * p_pesos[i] / v_total); end if;
    v_asignado := v_asignado + v_parte;
    participante_id := p_ids[i]; monto := v_parte;
    return next;
  end loop;
end $$;

create or replace function _id_categoria(p_codigo text) returns int
language sql stable as $$ select id from categorias where codigo = p_codigo $$;

create or replace function _cuenta_corriente() returns int
language sql stable as $$ select id from cuentas where tipo = 'CORRIENTE' and activa order by id limit 1 $$;


-- ============ INVERSION ============

-- Aporte a una inversion ligado a un movimiento de la caja. Reparte entre Rocha
-- y Lalo segun los sueldos del mes (50/50 si no hay), o todo para un participante.
create or replace function _aporte_inversion(p_mov uuid, p_activo int, p_monto bigint, p_fecha date,
                                             p_comentario text, p_participante int)
returns void language plpgsql as $$
declare
  v_op     uuid := gen_random_uuid();
  v_valor  numeric := _valor_cuota();
  v_rocha  int := (select id from inversion_participantes where nombre = 'Rocha' and activo);
  v_lalo   int := (select id from inversion_participantes where nombre = 'Lalo' and activo);
  v_sr     bigint;
  v_sl     bigint;
  v_nota   text := p_comentario;
  r        record;
begin
  if not exists (select 1 from inversion_activos where id = p_activo and activo) then
    raise exception 'Elige a que inversion va el aporte.';
  end if;

  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, movimiento_id, comentario, creado_por)
  values (v_op, p_fecha, p_activo, 'APORTE', p_monto, p_mov, null, mi_persona_id());

  if p_participante is not null then
    perform _mover_cuotas(v_op, p_fecha, p_participante, p_monto, v_valor);
  else
    if v_rocha is null or v_lalo is null then raise exception 'No encontre a Rocha y Lalo en la inversion.'; end if;
    select coalesce(sum(m.monto) filter (where c.codigo = 'IN-01'), 0),
           coalesce(sum(m.monto) filter (where c.codigo = 'IN-02'), 0)
      into v_sr, v_sl
      from movimientos m join categorias c on c.id = m.categoria_id
     where c.codigo in ('IN-01', 'IN-02') and date_trunc('month', m.fecha_compra) = date_trunc('month', p_fecha);
    if v_sr + v_sl = 0 then
      v_sr := 1; v_sl := 1;
      v_nota := concat_ws(' · ', p_comentario, 'Reparto 50/50 (sin sueldos registrados ese mes)');
    end if;
    for r in select * from _repartir(p_monto, array[v_rocha, v_lalo], array[v_sr, v_sl]::numeric[]) loop
      perform _mover_cuotas(v_op, p_fecha, r.participante_id, r.monto, v_valor);
    end loop;
  end if;

  update inversion_activo_movs set comentario = v_nota where operacion_id = v_op;
end $$;

-- Retiro: sale del portafolio (no entra a la caja), vendiendo cuotas de quienes
-- retiran segun lo que tiene cada uno. Opcional: directo a un fondo.
create or replace function retirar_inversion(p_activo int, p_monto bigint, p_fecha date, p_comentario text,
                                             p_participantes int[], p_fondo_destino int default null)
returns void language plpgsql as $$
declare
  v_op      uuid := gen_random_uuid();
  v_valor   numeric := _valor_cuota();
  v_activo  record;
  v_ids     int[];
  v_cuotas  numeric[];
  v_disp    numeric;
  v_detalle text;
  r         record;
begin
  if p_monto <= 0 then raise exception 'El monto debe ser mayor a cero.'; end if;
  select a.nombre, coalesce(sum(m.monto), 0) as valor into v_activo
    from inversion_activos a left join inversion_activo_movs m on m.activo_id = a.id
   where a.id = p_activo group by a.id;
  if v_activo is null then raise exception 'No encontre esa inversion.'; end if;
  if p_monto > v_activo.valor then raise exception '% tiene solo %.', v_activo.nombre, _pesos(v_activo.valor::bigint); end if;

  select array_agg(participante_id order by participante_id), array_agg(c order by participante_id)
    into v_ids, v_cuotas
    from (select participante_id, sum(cuotas) as c from inversion_cuotas
           where participante_id = any(p_participantes) group by 1 having sum(cuotas) > 0) x;
  if v_ids is null then raise exception 'Los elegidos no tienen cuotas en la inversion.'; end if;
  select sum(x) * v_valor into v_disp from unnest(v_cuotas) x;
  if p_monto > round(v_disp) then raise exception 'Entre los elegidos tienen solo %.', _pesos(round(v_disp)::bigint); end if;

  select string_agg(p.nombre || ' ' || _pesos(r2.monto), ', ' order by p.id) into v_detalle
    from _repartir(p_monto, v_ids, v_cuotas) r2 join inversion_participantes p on p.id = r2.participante_id;

  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, comentario, creado_por)
  values (v_op, p_fecha, p_activo, 'RETIRO', -p_monto, concat_ws(' · ', p_comentario, v_detalle), mi_persona_id());
  for r in select * from _repartir(p_monto, v_ids, v_cuotas) loop
    perform _mover_cuotas(v_op, p_fecha, r.participante_id, -r.monto, v_valor);
  end loop;

  if p_fondo_destino is not null then
    insert into fondos_movimientos (fecha, tipo, fondo_id, monto, movimiento_id, comentario, creado_por)
    values (p_fecha, 'APORTE', p_fondo_destino, p_monto, null,
            concat_ws(' · ', 'Desde la inversion (' || v_activo.nombre || ')', p_comentario), mi_persona_id());
  end if;
end $$;

create or replace function traspasar_inversion(p_origen int, p_destino int, p_monto bigint, p_fecha date, p_comentario text)
returns void language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
  v_valor bigint;
begin
  if p_origen = p_destino then raise exception 'Elige dos inversiones distintas.'; end if;
  if p_monto <= 0 then raise exception 'El monto debe ser mayor a cero.'; end if;
  select coalesce(sum(monto), 0) into v_valor from inversion_activo_movs where activo_id = p_origen;
  if p_monto > v_valor then raise exception 'La inversion de origen tiene solo %.', _pesos(v_valor); end if;
  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, comentario, creado_por) values
    (v_op, p_fecha, p_origen, 'TRASPASO', -p_monto, p_comentario, mi_persona_id()),
    (v_op, p_fecha, p_destino, 'TRASPASO', p_monto, p_comentario, mi_persona_id());
end $$;

-- registra cuanto vale hoy una inversion; devuelve la ganancia (o perdida)
create or replace function actualizar_valor_inversion(p_activo int, p_valor_nuevo bigint, p_fecha date, p_comentario text)
returns bigint language plpgsql as $$
declare v_dif bigint;
begin
  select p_valor_nuevo - coalesce(sum(monto), 0) into v_dif from inversion_activo_movs where activo_id = p_activo;
  if v_dif = 0 then raise exception 'El valor es el mismo que ya estaba registrado.'; end if;
  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, comentario, creado_por)
  values (gen_random_uuid(), p_fecha, p_activo, 'VALOR', v_dif, p_comentario, mi_persona_id());
  return v_dif;
end $$;

-- plata que ya estaba invertida en otro lado; p_asignaciones = [{"participante_id": 1, "monto": 100}, ...]
create or replace function agregar_saldo_inversion(p_activo int, p_fecha date, p_comentario text, p_asignaciones jsonb)
returns void language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
  v_valor numeric := _valor_cuota();
  v_total bigint;
  v_detalle text;
  r record;
begin
  select coalesce(sum((a->>'monto')::bigint), 0),
         string_agg(p.nombre || ' ' || _pesos((a->>'monto')::bigint), ', ')
    into v_total, v_detalle
    from jsonb_array_elements(p_asignaciones) a
    join inversion_participantes p on p.id = (a->>'participante_id')::int
   where (a->>'monto')::bigint > 0;
  if v_total <= 0 then raise exception 'Asigna el monto a al menos una persona.'; end if;

  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, comentario, creado_por)
  values (v_op, p_fecha, p_activo, 'SALDO_INICIAL', v_total, concat_ws(' · ', p_comentario, v_detalle), mi_persona_id());
  for r in select (a->>'participante_id')::int as pid, (a->>'monto')::bigint as m
             from jsonb_array_elements(p_asignaciones) a where (a->>'monto')::bigint > 0 loop
    perform _mover_cuotas(v_op, p_fecha, r.pid, r.m, v_valor);
  end loop;
end $$;

-- vuelve a calcular las cuotas en el orden en que se ingresaron las operaciones
create or replace function recalcular_cuotas() returns void
language plpgsql as $$
declare
  v_total numeric := 0;
  v_cuotas numeric := 0;
  v_valor numeric;
  op record;
  c record;
begin
  for op in select operacion_id, sum(monto) as monto, min(creado_en) as creado
              from inversion_activo_movs group by operacion_id order by min(creado_en), operacion_id loop
    v_valor := case when v_cuotas > 0 then v_total / v_cuotas else 1000 end;
    for c in select id, monto from inversion_cuotas where operacion_id = op.operacion_id loop
      update inversion_cuotas set cuotas = c.monto / v_valor, valor_cuota = v_valor where id = c.id;
      v_cuotas := v_cuotas + c.monto / v_valor;
    end loop;
    v_total := v_total + op.monto;
  end loop;
end $$;

create or replace function eliminar_operacion_inversion(p_op uuid) returns void
language plpgsql as $$
declare v_movs uuid[];
begin
  select array_agg(movimiento_id) filter (where movimiento_id is not null) into v_movs
    from inversion_activo_movs where operacion_id = p_op;
  delete from inversion_cuotas where operacion_id = p_op;
  delete from inversion_activo_movs where operacion_id = p_op;
  if v_movs is not null then delete from movimientos where id = any(v_movs); end if;
  perform recalcular_cuotas();
end $$;


-- ============ REGISTRAR (caja) ============

-- Registra un movimiento de la cuenta familiar con todo lo que conlleva, en un
-- solo paso: si es "Aporte a inversion" reparte las cuotas; si es la categoria
-- de un fondo, registra el aporte al fondo. Si llega un "id" que ya existe (un
-- reintento sin señal), no lo duplica.
create or replace function registrar_movimiento(p jsonb) returns uuid
language plpgsql as $$
declare
  v_id   uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  v_cat  record;
  v_fondo int;
begin
  if exists (select 1 from movimientos where id = v_id) then return v_id; end if;
  select * into v_cat from categorias where id = (p->>'categoria_id')::int;
  if v_cat is null then raise exception 'Categoria no encontrada.'; end if;

  insert into movimientos (id, fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia,
                           comentario, origen, creado_por)
  values (v_id, (p->>'fecha_compra')::date, (p->>'fecha_caja')::date, v_cat.id, (p->>'monto')::bigint,
          (p->>'cuenta_id')::int, coalesce(p->>'estado', 'PAGADO')::estado_mov,
          (case when v_cat.tipo = 'TRANSFERENCIA' then 'TRANSFERENCIA' else coalesce(p->>'recurrencia', 'RECURRENTE') end)::recurrencia,
          nullif(p->>'comentario', ''), coalesce(p->>'origen', 'MANUAL'),
          coalesce((p->>'creado_por')::int, mi_persona_id()));

  if v_cat.codigo = 'TR-01' then
    perform _aporte_inversion(v_id, (p->>'activo_id')::int, (p->>'monto')::bigint, (p->>'fecha_compra')::date,
                              nullif(p->>'comentario', ''), (p->>'participante_id')::int);
  elsif v_cat.grupo = 'Fondos' and v_cat.tipo = 'TRANSFERENCIA' then
    select id into v_fondo from fondos where categoria_id = v_cat.id and activo;
    if v_fondo is not null then
      insert into fondos_movimientos (fecha, tipo, fondo_id, monto, movimiento_id, comentario, creado_por)
      values ((p->>'fecha_compra')::date, 'APORTE', v_fondo, (p->>'monto')::bigint, v_id,
              nullif(p->>'comentario', ''), mi_persona_id());
    end if;
  end if;
  return v_id;
end $$;

-- Borra un movimiento de la caja junto con lo que cuelga de el (aporte al
-- fondo, operacion de inversion), para que nada quede descuadrado. Si es un
-- pago de tarjeta, lo deshace: las compras vuelven a quedar pendientes.
create or replace function eliminar_movimiento(p_id uuid) returns void
language plpgsql as $$
declare
  v_op uuid;
  v_ciclo int;
begin
  select ciclo_id into v_ciclo from movimientos
   where id = p_id and categoria_id = _id_categoria('TR-03') and ciclo_id is not null;
  if v_ciclo is not null then
    delete from movimientos where ciclo_id = v_ciclo and origen = 'AJUSTE';
    update movimientos set estado = 'PENDIENTE', fecha_caja = null, ciclo_id = null, actualizado_en = now()
     where ciclo_id = v_ciclo and id <> p_id;
    update movimientos set ciclo_id = null where id = p_id;
    delete from ciclos_tarjeta where id = v_ciclo;
  end if;

  for v_op in select distinct operacion_id from inversion_activo_movs where movimiento_id = p_id loop
    delete from inversion_cuotas where operacion_id = v_op;
    delete from inversion_activo_movs where operacion_id = v_op;
  end loop;
  delete from fondos_movimientos where movimiento_id = p_id;
  update inversion_movimientos set movimiento_id = null where movimiento_id = p_id;
  delete from movimientos where id = p_id;
  if v_op is not null then perform recalcular_cuotas(); end if;
end $$;


-- ============ FONDOS ============

create or replace function retirar_fondo(p_fondo int, p_monto bigint, p_fecha date, p_comentario text)
returns void language plpgsql as $$
declare v_mov uuid;
begin
  if p_monto <= 0 then raise exception 'El monto debe ser mayor a cero.'; end if;
  if _id_categoria('TR-06') is null or _cuenta_corriente() is null then
    raise exception 'Falta la categoria "Retiro de fondo" o la cuenta corriente.';
  end if;
  insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen, creado_por)
  values (p_fecha, p_fecha, _id_categoria('TR-06'), p_monto, _cuenta_corriente(), 'PAGADO', 'TRANSFERENCIA',
          p_comentario, 'MANUAL', mi_persona_id())
  returning id into v_mov;
  insert into fondos_movimientos (fecha, tipo, fondo_id, monto, movimiento_id, comentario, creado_por)
  values (p_fecha, 'RETIRO', p_fondo, p_monto, v_mov, p_comentario, mi_persona_id());
end $$;

create or replace function crear_fondo(p_nombre text) returns int
language plpgsql as $$
declare v_cat int; v_fondo int;
begin
  if exists (select 1 from fondos where activo and lower(nombre) = lower(trim(p_nombre))) then
    raise exception 'Ya existe un fondo con ese nombre.';
  end if;
  insert into categorias (codigo, tipo, grupo, nombre, orden, activa, presupuestable)
  select 'FO-' || lpad((coalesce(max(substring(codigo from 4)::int), 0) + 1)::text, 2, '0'),
         'TRANSFERENCIA', 'Fondos', trim(p_nombre), coalesce(max(orden), 0) + 1, true, false
    from categorias where codigo like 'FO-%'
  returning id into v_cat;
  insert into fondos (nombre, activo, saldo_inicial, categoria_id) values (trim(p_nombre), true, 0, v_cat)
  returning id into v_fondo;
  return v_fondo;
end $$;


-- ============ CUENTAS PERSONALES ============

-- pasa un gasto/ingreso anotado por error en la cuenta familiar a las cuentas
-- personales de quien esta conectado
create or replace function mover_a_personal(p_mov uuid, p_categoria int, p_cuenta int, p_estado text)
returns void language plpgsql as $$
declare m record;
begin
  select * into m from movimientos where id = p_mov;
  if m is null then raise exception 'No encontre ese movimiento.'; end if;
  insert into personal_movimientos (fecha, categoria_id, cuenta_id, monto, estado, fecha_pago, comentario)
  values (m.fecha_compra, p_categoria, p_cuenta, m.monto, p_estado,
          case when p_estado = 'PAGADO' then coalesce(m.fecha_caja, m.fecha_compra) end, m.comentario);
  perform eliminar_movimiento(p_mov);
end $$;


-- ============ PAGAR TARJETA ============

-- Paga la tarjeta: crea "Pago tarjeta credito" (Transferencia, no es gasto)
-- desde la cuenta corriente, marca las compras elegidas como pagadas con la
-- fecha del pago y guarda el pago como ciclo cerrado de la tarjeta.
-- Si se pago mas que las compras elegidas, la diferencia son compras sin
-- registrar: con p_ajuste se registra como gasto "Otro (sin identificar)".
create or replace function pagar_tarjeta(p_tarjeta int, p_fecha date, p_monto bigint, p_compras uuid[], p_ajuste boolean default false)
returns jsonb language plpgsql as $$
declare
  v_suma     bigint;
  v_n        int;
  v_ciclo    int;
  v_periodo  text;
  v_pago     uuid;
  v_dif      bigint;
  v_nombre   text := (select nombre from cuentas where id = p_tarjeta and tipo = 'TARJETA_CREDITO');
begin
  if v_nombre is null then raise exception 'Esa cuenta no es una tarjeta de credito.'; end if;
  if p_monto <= 0 then raise exception 'El monto pagado debe ser mayor a cero.'; end if;
  if _id_categoria('TR-03') is null or _cuenta_corriente() is null then
    raise exception 'Falta la categoria "Pago tarjeta credito" o la cuenta corriente.';
  end if;

  select coalesce(sum(monto), 0), count(*) into v_suma, v_n
    from movimientos where id = any(p_compras) and cuenta_id = p_tarjeta and estado = 'PENDIENTE';
  if v_n <> coalesce(array_length(p_compras, 1), 0) then
    raise exception 'Algunas compras elegidas ya no estan pendientes en esta tarjeta. Recarga e intenta de nuevo.';
  end if;
  v_dif := p_monto - v_suma;
  if v_dif < 0 then
    raise exception 'Pagaste % pero las compras elegidas suman %: deja fuera las que no entran en este pago.',
      _pesos(p_monto), _pesos(v_suma);
  end if;

  -- un ciclo por pago (periodo con sufijo si ya hubo otro pago ese mes)
  v_periodo := to_char(p_fecha, 'YYYY-MM');
  if exists (select 1 from ciclos_tarjeta where cuenta_id = p_tarjeta and periodo = v_periodo) then
    v_periodo := v_periodo || '-' || (select count(*) + 1 from ciclos_tarjeta where cuenta_id = p_tarjeta and periodo like v_periodo || '%');
  end if;
  insert into ciclos_tarjeta (cuenta_id, periodo, fecha_facturacion, fecha_vencimiento, total_facturado, total_pagado, fecha_pago, cerrado)
  values (p_tarjeta, v_periodo, p_fecha, p_fecha, p_monto, p_monto, p_fecha, true)
  returning id into v_ciclo;

  insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen, creado_por, ciclo_id)
  values (p_fecha, p_fecha, _id_categoria('TR-03'), p_monto, _cuenta_corriente(), 'PAGADO', 'TRANSFERENCIA',
          'Pago ' || v_nombre || ' (' || v_n || ' compras)', 'MANUAL', mi_persona_id(), v_ciclo)
  returning id into v_pago;

  update movimientos set estado = 'PAGADO', fecha_caja = p_fecha, ciclo_id = v_ciclo, actualizado_en = now()
   where id = any(p_compras);

  if v_dif > 0 and p_ajuste then
    insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen, creado_por, ciclo_id)
    values (p_fecha, p_fecha, _id_categoria('VA-99'), v_dif, p_tarjeta, 'PAGADO', 'RECURRENTE',
            'Compras sin registrar (diferencia del pago de tarjeta)', 'AJUSTE', mi_persona_id(), v_ciclo);
  end if;

  return jsonb_build_object('pago', v_pago, 'compras', v_n, 'suma', v_suma, 'diferencia', v_dif);
end $$;


-- ============ REGISTRO DE CAMBIOS ============

alter table movimientos alter column creado_por set default mi_persona_id();

create table if not exists auditoria (
  id          bigserial primary key,
  tabla       text not null,
  registro_id text not null,
  accion      text not null,           -- CREAR | EDITAR | BORRAR
  persona_id  int references personas(id),
  fecha       timestamptz not null default now(),
  antes       jsonb,
  despues     jsonb
);
create index if not exists auditoria_registro on auditoria (tabla, registro_id);
alter table auditoria enable row level security;
grant select on auditoria to authenticated;
revoke all on auditoria from anon;
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'auditoria' and policyname = 'familia_lee_auditoria') then
    create policy "familia_lee_auditoria" on auditoria for select to authenticated using (es_familia());
  end if;
end $$;

create or replace function registrar_auditoria() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into auditoria (tabla, registro_id, accion, persona_id, antes, despues)
  values (tg_table_name,
          coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id'),
          case tg_op when 'INSERT' then 'CREAR' when 'UPDATE' then 'EDITAR' else 'BORRAR' end,
          mi_persona_id(),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['movimientos', 'fondos_movimientos', 'inversion_activo_movs', 'presupuestos']
  loop
    execute format('drop trigger if exists trg_auditoria on %I', t);
    execute format('create trigger trg_auditoria after insert or update or delete on %I for each row execute function registrar_auditoria()', t);
  end loop;
end $$;


-- ============ SINCRONIZACION ENTRE TELEFONOS ============

do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'No existe la publicacion supabase_realtime: se salta la sincronizacion.';
    return;
  end if;
  foreach t in array array['movimientos', 'fondos_movimientos', 'inversion_activo_movs', 'presupuestos', 'personal_movimientos']
  loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;

-- ============ PERMISOS ============
-- solo la familia (con sesion) ejecuta funciones; sin sesion, solo el despertador
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function ping() to anon;

select 'Fase 1 aplicada' as resultado;
