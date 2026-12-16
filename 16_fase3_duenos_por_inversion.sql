-- ============================================================
-- Finanzas Familiares - 16: Fase 3 "duenos por inversion"
-- Ejecutar UNA vez en Supabase > SQL Editor > New query (requiere el 15).
-- Si Supabase advierte "destructive operations", elegir "Run without RLS".
--
-- Hasta ahora toda la inversion era una bolsa comun: cada uno tenia un % de
-- TODO. Desde aqui cada inversion tiene sus propios duenos (cuotas por
-- inversion): las ganancias de una inversion son solo de sus duenos, un
-- terreno puede ser 50/50, Ariel o Banco 2 pueden ser de uno solo, y la app
-- muestra donde esta la plata de cada uno. Bajo Lalo pasa a ser una META:
-- su plata sigue invertida (y ganando) en el Fondo banco y en Banco 2.
--
-- PASO A - Correcciones acordadas (revision del 16-12-2026):
--   * 09-11: los 2.537.478 "aportados" a Banco 2 salieron del Fondo banco: se
--     registran como traspaso (no era plata nueva de Rocha y Lalo).
--   * 09-11: los aportes de 464.538 (Bajo Lalo) y 1.500.000 (Lalo, ingreso
--     de Ariel) no salieron de la cuenta familiar: se borran los "Aporte a
--     inversion" que habian quedado en la cuenta corriente.
--   * Fondo banco: queda en lo que hay de verdad (10.887.934). La diferencia
--     restante (770.257) se descuenta a Rocha y Lalo segun sus totales.
--
-- PASO B - Reparto por inversion. Totales que se conservan EXACTOS:
--   Rocha 47.493.117 · Lalo 39.121.325 · Bajo Lalo 3.238.030 (= 89.852.472)
--   Terreno 1 y 2 ......... Rocha 50% · Lalo 50%
--   Inversion Ariel ....... el resto de lo de Rocha (para que nadie le deba a
--                           nadie); lo demas es de Lalo
--   Banco 2 ............... Bajo Lalo 464.538 · Lalo 1.500.000 (Ariel) · los
--                           2.000.000 del Fondo banco segun % de Rocha y Lalo
--   Fondo banco ........... Bajo Lalo 2.773.492 · el resto segun % de Rocha y Lalo
--   Quecho ($0) ........... se archiva
--
-- Si los datos no son los revisados, o algo no cuadra al peso, el script se
-- detiene con un mensaje y NO cambia nada.
-- ============================================================


-- ============ 1. ESTRUCTURA ============

alter table inversion_cuotas add column if not exists activo_id int references inversion_activos(id);
create index if not exists inversion_cuotas_activo on inversion_cuotas (activo_id, participante_id);

alter table inversion_participantes add column if not exists tipo text not null default 'PERSONA';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'inversion_participantes_tipo_check') then
    alter table inversion_participantes add constraint inversion_participantes_tipo_check check (tipo in ('PERSONA', 'META'));
  end if;
end $$;

alter table inversion_activo_movs drop constraint if exists inversion_activo_movs_tipo_check;
alter table inversion_activo_movs add constraint inversion_activo_movs_tipo_check
  check (tipo in ('SALDO_INICIAL', 'APORTE', 'RETIRO', 'TRASPASO', 'VALOR', 'REPARTO'));


-- ============ 2. CORRECCIONES + REPARTO ============

do $$
declare
  c_fb_real    constant bigint := 10887934;
  c_ariel_ing  constant bigint := 1500000;
  c_bajo_b2    constant bigint := 464538;
  v_precio     numeric;
  v_rocha      int := (select id from inversion_participantes where nombre = 'Rocha');
  v_lalo       int := (select id from inversion_participantes where nombre = 'Lalo');
  v_bajo       int := (select id from inversion_participantes where nombre = 'Bajo Lalo');
  v_fb         int := (select id from inversion_activos where activo and nombre = 'Fondo banco');
  v_b2         int := (select id from inversion_activos where activo and nombre = 'Banco 2');
  v_ariel      int := (select id from inversion_activos where activo and nombre = 'Inversión Ariel');
  v_t1         int := (select id from inversion_activos where activo and nombre = 'Terreno 1 - Puerto Varas');
  v_t2         int := (select id from inversion_activos where activo and nombre = 'Terreno 2 - Puerto Varas');
  v_quecho     int := (select id from inversion_activos where activo and nombre = 'Quecho');
  v_r0 numeric; v_l0 numeric; v_b0 numeric;
  v_op_trasp   record;
  v_op         record;
  v_xr numeric; v_xl numeric;
  v_r1 numeric; v_l1 numeric; v_dif numeric; v_pr numeric; v_pl numeric;
  v_r2 numeric; v_l2 numeric; v_rl numeric;
  v_b2_rl numeric; v_fb_rl numeric; v_rb2 numeric; v_lb2 numeric; v_rfb numeric; v_lfb numeric; v_ar numeric;
  v_ahora timestamptz := clock_timestamp();
  fila record;
  v_suma numeric;
begin
  -- ya aplicado?
  if exists (select 1 from inversion_cuotas where activo_id is not null) then
    raise exception 'Este script ya se aplico (ya hay duenos por inversion). No se cambio nada.';
  end if;
  if v_rocha is null or v_lalo is null or v_bajo is null or v_fb is null or v_b2 is null
     or v_ariel is null or v_t1 is null or v_t2 is null then
    raise exception 'No encontre a todos los participantes o inversiones revisados (Fondo banco, Banco 2, Inversión Ariel, Terreno 1 y 2). No se cambio nada.';
  end if;
  if exists (select 1 from inversion_activos a where a.activo
               and a.id not in (v_fb, v_b2, v_ariel, v_t1, v_t2, coalesce(v_quecho, -1))) then
    raise exception 'Hay una inversion que no estaba en la revision. Avisale a Claude. No se cambio nada.';
  end if;

  -- ---- totales de hoy (bolsa comun) y verificacion contra la revision ----
  select sum(monto)::numeric / (select sum(cuotas) from inversion_cuotas) into v_precio from inversion_activo_movs;
  select sum(cuotas) * v_precio into v_r0 from inversion_cuotas where participante_id = v_rocha;
  select sum(cuotas) * v_precio into v_l0 from inversion_cuotas where participante_id = v_lalo;
  select sum(cuotas) * v_precio into v_b0 from inversion_cuotas where participante_id = v_bajo;
  if abs(v_r0 - 48787126) > 2 or abs(v_l0 - 41135051) > 2 or abs(v_b0 - 3238030) > 2
     or (select sum(monto) from inversion_activo_movs where activo_id = v_fb) <> 14195669
     or (select sum(monto) from inversion_activo_movs where activo_id = v_b2) <> 3964538
     or (select sum(monto) from inversion_activo_movs where activo_id = v_ariel) <> 15000000
     or (select sum(monto) from inversion_activo_movs where activo_id = v_t1) <> 30000000
     or (select sum(monto) from inversion_activo_movs where activo_id = v_t2) <> 30000000 then
    raise exception 'Los montos cambiaron desde la revision (Rocha %, Lalo %, Bajo Lalo %). Avisale a Claude. No se cambio nada.',
      round(v_r0), round(v_l0), round(v_b0);
  end if;

  -- ============ PASO A: correcciones ============

  -- A1. aporte de 2.537.478 a Banco 2 -> traspaso desde el Fondo banco
  select * into v_op_trasp from inversion_activo_movs
   where activo_id = v_b2 and tipo = 'APORTE' and monto = 2537478;
  if v_op_trasp is null then raise exception 'No encontre el aporte de 2.537.478 en Banco 2. No se cambio nada.'; end if;
  select coalesce(sum(cuotas) filter (where participante_id = v_rocha), 0) * v_precio,
         coalesce(sum(cuotas) filter (where participante_id = v_lalo), 0) * v_precio
    into v_xr, v_xl from inversion_cuotas where operacion_id = v_op_trasp.operacion_id;
  update inversion_activo_movs
     set tipo = 'TRASPASO', movimiento_id = null,
         comentario = concat_ws(' · ', comentario, 'Salio del Fondo banco (corregido el 16-12-2026)')
   where id = v_op_trasp.id;
  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, comentario, creado_en)
  values (v_op_trasp.operacion_id, v_op_trasp.fecha, v_fb, 'TRASPASO', -2537478,
          'A Banco 2 (corregido el 16-12-2026)', v_op_trasp.creado_en);
  delete from inversion_cuotas where operacion_id = v_op_trasp.operacion_id;
  if v_op_trasp.movimiento_id is not null then delete from movimientos where id = v_op_trasp.movimiento_id; end if;

  -- A2. ingresos de Ariel y de Bajo Lalo en Banco 2: no salieron de la cuenta familiar
  for v_op in select * from inversion_activo_movs
               where activo_id = v_b2 and tipo = 'APORTE' and monto in (c_bajo_b2, c_ariel_ing)
  loop
    update inversion_activo_movs
       set tipo = 'SALDO_INICIAL', movimiento_id = null,
           comentario = concat_ws(' · ', comentario, 'No salio de la cuenta familiar (corregido el 16-12-2026)')
     where id = v_op.id;
    if v_op.movimiento_id is not null then delete from movimientos where id = v_op.movimiento_id; end if;
  end loop;

  -- A3. diferencia del Fondo banco, proporcional a Rocha y Lalo
  v_r1 := v_r0 - v_xr;
  v_l1 := v_l0 - v_xl;
  v_dif := (select sum(monto) from inversion_activo_movs where activo_id = v_fb) - c_fb_real;
  if v_dif <> 770257 then raise exception 'La diferencia del Fondo banco no es la revisada (%). No se cambio nada.', v_dif; end if;
  v_pr := round(v_dif * v_r1 / (v_r1 + v_l1));
  v_pl := v_dif - v_pr;
  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, comentario, creado_en)
  values (gen_random_uuid(), '2026-12-16', v_fb, 'RETIRO', -v_dif,
          'Diferencia al cuadrar con el banco · Rocha ' || _pesos(v_pr::bigint) || ', Lalo ' || _pesos(v_pl::bigint),
          v_ahora);

  -- ============ PASO B: reparto por inversion ============
  -- en pesos enteros; el peso de redondeo (si hay) queda en Lalo, para que
  -- los totales sumen exacto lo que valen las inversiones
  v_r2 := round(v_r1 - v_pr);
  v_b0 := round(v_b0);
  v_l2 := (select sum(monto) from inversion_activo_movs) - v_r2 - v_b0;
  if abs(v_l2 - (v_l1 - v_pl)) > 2 then
    raise exception 'Los totales no suman lo que valen las inversiones. No se cambio nada.';
  end if;

  v_rl    := v_r2 / (v_r2 + v_l2);                                  -- % de Rocha entre Rocha y Lalo
  v_b2_rl := 3964538 - c_bajo_b2 - c_ariel_ing;                      -- 2.000.000 del Fondo banco
  v_fb_rl := c_fb_real - (v_b0 - c_bajo_b2);                         -- Fondo banco sin Bajo Lalo
  v_rb2   := round(v_b2_rl * v_rl);  v_lb2 := v_b2_rl - v_rb2;
  v_rfb   := round(v_fb_rl * v_rl);  v_lfb := v_fb_rl - v_rfb;
  v_ar    := v_r2 - 30000000 - v_rb2 - v_rfb;                        -- parte de Ariel para Rocha
  if v_ar < 0 or v_ar > 15000000 or v_lfb < 0 or v_lb2 < 0 then
    raise exception 'El reparto no cabe en las inversiones (Ariel Rocha %). No se cambio nada.', v_ar;
  end if;

  -- un "reparto" por inversion: compra las cuotas de cada dueno a $1.000
  for fila in select * from (values
      (v_t1,    v_rocha, 15000000::numeric), (v_t1, v_lalo, 15000000::numeric),
      (v_t2,    v_rocha, 15000000::numeric), (v_t2, v_lalo, 15000000::numeric),
      (v_ariel, v_rocha, v_ar),              (v_ariel, v_lalo, 15000000 - v_ar),
      (v_b2,    v_rocha, v_rb2),             (v_b2, v_lalo, v_lb2 + c_ariel_ing), (v_b2, v_bajo, c_bajo_b2::numeric),
      (v_fb,    v_rocha, v_rfb),             (v_fb, v_lalo, v_lfb),               (v_fb, v_bajo, v_b0 - c_bajo_b2)
    ) x(activo, participante, monto)
  loop
    if fila.monto > 0 then
      insert into inversion_cuotas (operacion_id, fecha, participante_id, cuotas, valor_cuota, monto, activo_id)
      values (md5('reparto-' || fila.activo)::uuid, '2026-12-16', fila.participante, fila.monto / 1000, 1000, fila.monto::bigint, fila.activo);
    end if;
  end loop;
  for fila in select id from inversion_activos where id in (v_t1, v_t2, v_ariel, v_b2, v_fb) loop
    insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, comentario, creado_en)
    values (md5('reparto-' || fila.id)::uuid, '2026-12-16', fila.id, 'REPARTO', 0,
            'Reparto por dueno (cambio a duenos por inversion): ' ||
            (select string_agg(p.nombre || ' ' || _pesos(c.monto), ', ' order by p.id)
               from inversion_cuotas c join inversion_participantes p on p.id = c.participante_id
              where c.operacion_id = md5('reparto-' || fila.id)::uuid),
            v_ahora + interval '1 second');
  end loop;

  -- verificacion: cada inversion repartida completa y totales exactos
  for fila in select id, nombre from inversion_activos where id in (v_t1, v_t2, v_ariel, v_b2, v_fb) loop
    select coalesce(sum(monto), 0) into v_suma from inversion_cuotas where activo_id = fila.id;
    if v_suma <> (select sum(monto) from inversion_activo_movs where activo_id = fila.id) then
      raise exception 'El reparto de % no cuadra. No se cambio nada.', fila.nombre;
    end if;
  end loop;
  if (select sum(monto) from inversion_cuotas where activo_id is not null and participante_id = v_rocha) <> v_r2
     or (select sum(monto) from inversion_cuotas where activo_id is not null and participante_id = v_lalo) <> v_l2
     or (select sum(monto) from inversion_cuotas where activo_id is not null and participante_id = v_bajo) <> v_b0
     or abs(v_r2 - 47493117) > 2 or abs(v_l2 - 39121325) > 2 or v_b0 <> 3238030 then
    raise exception 'Los totales no quedaron como los acordados. No se cambio nada.';
  end if;

  -- Quecho ($0) se archiva; Bajo Lalo pasa a ser meta
  if v_quecho is not null then update inversion_activos set activo = false where id = v_quecho; end if;
  update inversion_participantes set tipo = 'META' where id = v_bajo;

  insert into configuracion (clave, valor) values ('inversion_por_activo_desde', v_ahora::text)
  on conflict (clave) do update set valor = excluded.valor;

  raise notice 'Listo. Rocha %, Lalo %, Bajo Lalo %. Ariel: Rocha %, Lalo %.',
    _pesos(v_r2::bigint), _pesos(v_l2::bigint), _pesos(v_b0::bigint), _pesos(v_ar::bigint), _pesos((15000000 - v_ar)::bigint);
end $$;


-- ============ 3. FUNCIONES POR INVERSION ============
-- Cada inversion tiene su propio valor cuota = lo que vale / sus cuotas.

create or replace function _valor_cuota_activo(p_activo int) returns numeric
language sql stable as $$
  select case when coalesce((select sum(cuotas) from inversion_cuotas where activo_id = p_activo), 0) > 0
              then coalesce((select sum(monto) from inversion_activo_movs where activo_id = p_activo), 0)
                   / (select sum(cuotas) from inversion_cuotas where activo_id = p_activo)
              else 1000 end
$$;

create or replace function _mover_cuotas_activo(p_op uuid, p_fecha date, p_activo int, p_participante int, p_monto bigint, p_valor numeric)
returns void language sql as $$
  insert into inversion_cuotas (operacion_id, fecha, participante_id, cuotas, valor_cuota, monto, activo_id)
  values (p_op, p_fecha, p_participante, p_monto / p_valor, p_valor, p_monto, p_activo)
$$;

-- operaciones anteriores al cambio no se pueden borrar (ya estan dentro del reparto)
create or replace function _validar_borrable(p_op uuid) returns void
language plpgsql as $$
declare v_desde timestamptz := (select valor::timestamptz from configuracion where clave = 'inversion_por_activo_desde');
begin
  if v_desde is not null and exists (select 1 from inversion_activo_movs where operacion_id = p_op and (creado_en < v_desde or tipo = 'REPARTO')) then
    raise exception 'Esta operacion es anterior al cambio a duenos por inversion: ya esta incluida en el reparto y no se puede borrar. Para corregir, registra un ajuste (retiro o actualizar valor).';
  end if;
end $$;

create or replace function _aporte_inversion(p_mov uuid, p_activo int, p_monto bigint, p_fecha date,
                                             p_comentario text, p_participante int)
returns void language plpgsql as $$
declare
  v_op     uuid := gen_random_uuid();
  v_valor  numeric := _valor_cuota_activo(p_activo);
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
    perform _mover_cuotas_activo(v_op, p_fecha, p_activo, p_participante, p_monto, v_valor);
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
      perform _mover_cuotas_activo(v_op, p_fecha, p_activo, r.participante_id, r.monto, v_valor);
    end loop;
  end if;
  update inversion_activo_movs set comentario = v_nota where operacion_id = v_op;
end $$;

drop function if exists retirar_inversion(int, bigint, date, text, int[], int, boolean);
create or replace function retirar_inversion(p_activo int, p_monto bigint, p_fecha date, p_comentario text,
                                             p_participantes int[], p_fondo_destino int default null,
                                             p_a_cuenta boolean default false)
returns void language plpgsql as $$
declare
  v_op      uuid := gen_random_uuid();
  v_valor   numeric := _valor_cuota_activo(p_activo);
  v_nombre  text := (select nombre from inversion_activos where id = p_activo);
  v_valor_activo bigint := (select coalesce(sum(monto), 0) from inversion_activo_movs where activo_id = p_activo);
  v_ids     int[];
  v_cuotas  numeric[];
  v_disp    numeric;
  v_detalle text;
  v_mov     uuid;
  r         record;
begin
  if p_monto <= 0 then raise exception 'El monto debe ser mayor a cero.'; end if;
  if p_a_cuenta and p_fondo_destino is not null then raise exception 'Elige un solo destino para el retiro.'; end if;
  if v_nombre is null then raise exception 'No encontre esa inversion.'; end if;
  if p_monto > v_valor_activo then raise exception '% tiene solo %.', v_nombre, _pesos(v_valor_activo); end if;

  -- solo duenos de ESTA inversion, segun lo que tiene cada uno en ella
  select array_agg(participante_id order by participante_id), array_agg(c order by participante_id)
    into v_ids, v_cuotas
    from (select participante_id, sum(cuotas) as c from inversion_cuotas
           where activo_id = p_activo and participante_id = any(p_participantes) group by 1 having sum(cuotas) > 0) x;
  if v_ids is null then raise exception 'Los elegidos no tienen plata en %.', v_nombre; end if;
  select sum(x) * v_valor into v_disp from unnest(v_cuotas) x;
  if p_monto > round(v_disp) then raise exception 'En % los elegidos tienen solo %.', v_nombre, _pesos(round(v_disp)::bigint); end if;

  select string_agg(p.nombre || ' ' || _pesos(r2.monto), ', ' order by p.id) into v_detalle
    from _repartir(p_monto, v_ids, v_cuotas) r2 join inversion_participantes p on p.id = r2.participante_id;

  if p_a_cuenta then
    if _id_categoria('TR-02') is null or _cuenta_corriente() is null then
      raise exception 'Falta la categoria "Retiro de inversion" o la cuenta corriente.';
    end if;
    insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen, creado_por)
    values (p_fecha, p_fecha, _id_categoria('TR-02'), p_monto, _cuenta_corriente(), 'PAGADO', 'TRANSFERENCIA',
            concat_ws(' · ', 'Desde ' || v_nombre, p_comentario), 'MANUAL', mi_persona_id())
    returning id into v_mov;
  end if;

  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, movimiento_id, comentario, creado_por)
  values (v_op, p_fecha, p_activo, 'RETIRO', -p_monto, v_mov, concat_ws(' · ', p_comentario, v_detalle), mi_persona_id());
  for r in select * from _repartir(p_monto, v_ids, v_cuotas) loop
    perform _mover_cuotas_activo(v_op, p_fecha, p_activo, r.participante_id, -r.monto, v_valor);
  end loop;

  if p_fondo_destino is not null then
    insert into fondos_movimientos (fecha, tipo, fondo_id, monto, movimiento_id, comentario, creado_por)
    values (p_fecha, 'APORTE', p_fondo_destino, p_monto, null,
            concat_ws(' · ', 'Desde la inversion (' || v_nombre || ')', p_comentario), mi_persona_id());
  end if;
end $$;

-- traspaso: la plata cambia de inversion y sus duenos la siguen (cada uno
-- segun lo que tenia en la de origen)
create or replace function traspasar_inversion(p_origen int, p_destino int, p_monto bigint, p_fecha date, p_comentario text)
returns void language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
  v_valor bigint;
  v_po numeric := _valor_cuota_activo(p_origen);
  v_pd numeric := _valor_cuota_activo(p_destino);
  v_ids int[];
  v_cuotas numeric[];
  r record;
begin
  if p_origen = p_destino then raise exception 'Elige dos inversiones distintas.'; end if;
  if p_monto <= 0 then raise exception 'El monto debe ser mayor a cero.'; end if;
  select coalesce(sum(monto), 0) into v_valor from inversion_activo_movs where activo_id = p_origen;
  if p_monto > v_valor then raise exception 'La inversion de origen tiene solo %.', _pesos(v_valor); end if;
  select array_agg(participante_id order by participante_id), array_agg(c order by participante_id)
    into v_ids, v_cuotas
    from (select participante_id, sum(cuotas) as c from inversion_cuotas
           where activo_id = p_origen group by 1 having sum(cuotas) > 0) x;
  if v_ids is null then raise exception 'La inversion de origen no tiene duenos.'; end if;

  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, comentario, creado_por) values
    (v_op, p_fecha, p_origen, 'TRASPASO', -p_monto, p_comentario, mi_persona_id()),
    (v_op, p_fecha, p_destino, 'TRASPASO', p_monto, p_comentario, mi_persona_id());
  for r in select * from _repartir(p_monto, v_ids, v_cuotas) loop
    perform _mover_cuotas_activo(v_op, p_fecha, p_origen, r.participante_id, -r.monto, v_po);
    perform _mover_cuotas_activo(v_op, p_fecha, p_destino, r.participante_id, r.monto, v_pd);
  end loop;
end $$;

create or replace function agregar_saldo_inversion(p_activo int, p_fecha date, p_comentario text, p_asignaciones jsonb)
returns void language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
  v_valor numeric := _valor_cuota_activo(p_activo);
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
    perform _mover_cuotas_activo(v_op, p_fecha, p_activo, r.pid, r.m, v_valor);
  end loop;
end $$;

-- recalcula las cuotas de cada inversion en el orden en que se ingresaron
create or replace function recalcular_cuotas() returns void
language plpgsql as $$
declare
  a record;
  op record;
  c record;
  v_total numeric;
  v_cuotas numeric;
  v_valor numeric;
begin
  for a in select id from inversion_activos loop
    v_total := 0; v_cuotas := 0;
    for op in select operacion_id, sum(monto) as monto, min(creado_en) as creado
                from inversion_activo_movs where activo_id = a.id
               group by operacion_id
               union
              select c2.operacion_id, 0, min(c2.creado_en)
                from inversion_cuotas c2
               where c2.activo_id = a.id
                 and not exists (select 1 from inversion_activo_movs m2 where m2.operacion_id = c2.operacion_id and m2.activo_id = a.id)
               group by c2.operacion_id
               order by 3, 1 loop
      v_valor := case when v_cuotas > 0 then v_total / v_cuotas else 1000 end;
      for c in select id, monto from inversion_cuotas where operacion_id = op.operacion_id and activo_id = a.id loop
        update inversion_cuotas set cuotas = c.monto / v_valor, valor_cuota = v_valor where id = c.id;
        v_cuotas := v_cuotas + c.monto / v_valor;
      end loop;
      v_total := v_total + op.monto;
    end loop;
  end loop;
end $$;

create or replace function eliminar_operacion_inversion(p_op uuid) returns void
language plpgsql as $$
declare v_movs uuid[];
begin
  perform _validar_borrable(p_op);
  select array_agg(movimiento_id) filter (where movimiento_id is not null) into v_movs
    from inversion_activo_movs where operacion_id = p_op;
  delete from inversion_cuotas where operacion_id = p_op;
  delete from inversion_activo_movs where operacion_id = p_op;
  if v_movs is not null then delete from movimientos where id = any(v_movs); end if;
  perform recalcular_cuotas();
end $$;

create or replace function eliminar_movimiento(p_id uuid) returns void
language plpgsql as $$
declare
  v_op uuid;
  v_ciclo int;
  v_habia_op boolean := false;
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
    perform _validar_borrable(v_op);
    delete from inversion_cuotas where operacion_id = v_op;
    delete from inversion_activo_movs where operacion_id = v_op;
    v_habia_op := true;
  end loop;
  delete from fondos_movimientos where movimiento_id = p_id;
  update inversion_movimientos set movimiento_id = null where movimiento_id = p_id;
  delete from movimientos where id = p_id;
  if v_habia_op then perform recalcular_cuotas(); end if;
end $$;

-- ============ 4. PERMISOS ============
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function ping() to anon;

select 'Fase 3 aplicada' as resultado;
