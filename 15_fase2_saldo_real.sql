-- ============================================================
-- Finanzas Familiares - 15: Fase 2 "saldo real"
-- Ejecutar una vez en Supabase > SQL Editor > New query (requiere el 14).
-- Si Supabase advierte "destructive operations", elegir "Run without RLS":
-- este script no borra datos (solo reemplaza una funcion por su version nueva).
--
-- Reemplaza el "saldo que pasa al mes siguiente" (un calculo que partia de un
-- mes elegido a mano y usaba la fecha de compra) por el SALDO REAL de la cuenta
-- corriente, que se cuadra con lo que dice el banco:
--
--   saldo = lo que habia en el banco el dia que se cuadro
--         + todo lo que entro o salio de la cuenta despues (por fecha de caja)
--
-- Que mueve el saldo de la cuenta corriente (solo lo pagado desde ella):
--   ingresos +, gastos -, pago de tarjeta -, aporte a inversion -, aporte a un
--   fondo - (la plata de los fondos esta en la cuenta de inversion),
--   retiro de inversion o de fondo hacia la cuenta +, garantia +, ajuste +/-.
-- Las compras con tarjeta no lo mueven: sale el dia que se paga la tarjeta.
-- ============================================================


-- ---------- 1. SALDO CONOCIDO DE CADA CUENTA ----------
alter table cuentas add column if not exists saldo_inicial bigint not null default 0;
alter table cuentas add column if not exists saldo_fecha date;   -- dia en que el banco decia saldo_inicial (al cierre)


-- ---------- 2. CUANTO MUEVE CADA MOVIMIENTO EN SU CUENTA ----------
-- monto_caja: + entra a la cuenta, - sale. Solo movimientos ya pagados.
create or replace view v_caja_movimientos as
select m.id,
       m.cuenta_id,
       m.fecha_caja,
       to_char(m.fecha_caja, 'YYYY-MM') as periodo_caja,
       c.codigo,
       c.nombre as categoria,
       c.grupo,
       c.tipo as tipo_flujo,
       m.comentario,
       m.monto * case
         when c.tipo = 'INGRESO' then 1
         when c.tipo = 'GASTO' then -1
         when c.grupo = 'Fondos' then -1                       -- aporte a un fondo
         when c.codigo in ('TR-01', 'TR-03') then -1           -- aporte a inversion, pago de tarjeta
         when c.codigo in ('TR-02', 'TR-04', 'TR-05', 'TR-06') then 1  -- retiros, ajuste (con signo), garantia
         else 0 end as monto_caja
from movimientos m
join categorias c on c.id = m.categoria_id
where m.estado = 'PAGADO' and m.fecha_caja is not null;

alter view v_caja_movimientos set (security_invoker = true);


-- ---------- 3. SALDO ACTUAL DE CADA CUENTA ----------
create or replace view v_saldo_cuentas as
select cu.id,
       cu.nombre,
       cu.tipo,
       cu.saldo_inicial,
       cu.saldo_fecha,
       case when cu.saldo_fecha is null then null
            else cu.saldo_inicial + coalesce((
              select sum(x.monto_caja) from v_caja_movimientos x
               where x.cuenta_id = cu.id and x.fecha_caja > cu.saldo_fecha), 0)
       end as saldo_actual
from cuentas cu
where cu.activa and cu.tipo in ('CORRIENTE', 'EFECTIVO');

alter view v_saldo_cuentas set (security_invoker = true);


-- ---------- 4. CUADRAR CON EL BANCO ----------
-- p_tipo:
--   'INICIAL' -> la primera vez: la app parte con lo que dice el banco hoy
--   'GASTO'   -> la diferencia (el banco tiene MENOS) fue un gasto sin anotar:
--                se registra como "Otro (sin identificar)"
--   'AJUSTE'  -> la diferencia se registra como "Ajuste / cuadratura"
--                (transferencia: no cuenta como gasto ni ingreso)
-- Devuelve la diferencia (banco - app) antes de cuadrar.
create or replace function cuadrar_cuenta(p_cuenta int, p_saldo_real bigint, p_fecha date, p_tipo text)
returns bigint language plpgsql as $$
declare
  v_actual bigint;
  v_fecha  date;
  v_dif    bigint;
begin
  select saldo_actual, saldo_fecha into v_actual, v_fecha from v_saldo_cuentas where id = p_cuenta;
  if not found then raise exception 'No encontre esa cuenta.'; end if;

  if p_tipo = 'INICIAL' or v_fecha is null then
    update cuentas set saldo_inicial = p_saldo_real, saldo_fecha = p_fecha where id = p_cuenta;
    return 0;
  end if;

  v_dif := p_saldo_real - v_actual;
  if v_dif = 0 then return 0; end if;

  if p_tipo = 'GASTO' then
    if v_dif > 0 then raise exception 'El banco tiene mas de lo que dice la app: no puede ser un gasto sin anotar.'; end if;
    insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen, creado_por)
    values (p_fecha, p_fecha, _id_categoria('VA-99'), -v_dif, p_cuenta, 'PAGADO', 'RECURRENTE',
            'Gastos sin anotar (cuadratura con el banco)', 'CUADRATURA', mi_persona_id());
  else
    insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen, creado_por)
    values (p_fecha, p_fecha, _id_categoria('TR-04'), v_dif, p_cuenta, 'PAGADO', 'TRANSFERENCIA',
            'Cuadratura con el banco', 'CUADRATURA', mi_persona_id());
  end if;
  return v_dif;
end $$;


-- ---------- 5. RETIRO DE INVERSION HACIA LA CUENTA CORRIENTE ----------
-- Nuevo destino: "a la cuenta corriente" crea un "Retiro de inversion"
-- (traspaso: sube el saldo del banco, no es ingreso). Se reemplaza la funcion
-- (cambian sus parametros).
drop function if exists retirar_inversion(int, bigint, date, text, int[], int);

create or replace function retirar_inversion(p_activo int, p_monto bigint, p_fecha date, p_comentario text,
                                             p_participantes int[], p_fondo_destino int default null,
                                             p_a_cuenta boolean default false)
returns void language plpgsql as $$
declare
  v_op      uuid := gen_random_uuid();
  v_valor   numeric := _valor_cuota();
  v_activo  record;
  v_ids     int[];
  v_cuotas  numeric[];
  v_disp    numeric;
  v_detalle text;
  v_mov     uuid;
  r         record;
begin
  if p_monto <= 0 then raise exception 'El monto debe ser mayor a cero.'; end if;
  if p_a_cuenta and p_fondo_destino is not null then raise exception 'Elige un solo destino para el retiro.'; end if;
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

  if p_a_cuenta then
    if _id_categoria('TR-02') is null or _cuenta_corriente() is null then
      raise exception 'Falta la categoria "Retiro de inversion" o la cuenta corriente.';
    end if;
    insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen, creado_por)
    values (p_fecha, p_fecha, _id_categoria('TR-02'), p_monto, _cuenta_corriente(), 'PAGADO', 'TRANSFERENCIA',
            concat_ws(' · ', 'Desde ' || v_activo.nombre, p_comentario), 'MANUAL', mi_persona_id())
    returning id into v_mov;
  end if;

  insert into inversion_activo_movs (operacion_id, fecha, activo_id, tipo, monto, movimiento_id, comentario, creado_por)
  values (v_op, p_fecha, p_activo, 'RETIRO', -p_monto, v_mov, concat_ws(' · ', p_comentario, v_detalle), mi_persona_id());
  for r in select * from _repartir(p_monto, v_ids, v_cuotas) loop
    perform _mover_cuotas(v_op, p_fecha, r.participante_id, -r.monto, v_valor);
  end loop;

  if p_fondo_destino is not null then
    insert into fondos_movimientos (fecha, tipo, fondo_id, monto, movimiento_id, comentario, creado_por)
    values (p_fecha, 'APORTE', p_fondo_destino, p_monto, null,
            concat_ws(' · ', 'Desde la inversion (' || v_activo.nombre || ')', p_comentario), mi_persona_id());
  end if;
end $$;


-- ---------- 6. PERMISOS (igual que en el 14) ----------
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function ping() to anon;
grant select on v_caja_movimientos, v_saldo_cuentas to authenticated;
revoke all on v_caja_movimientos, v_saldo_cuentas from anon;

select 'Fase 2 aplicada' as resultado;
