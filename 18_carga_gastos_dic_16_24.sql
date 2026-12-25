-- ============================================================
-- Finanzas Familiares - 18: carga de gastos del 16 al 24 de diciembre 2026
-- Ejecutar una vez en Supabase > SQL Editor > New query
--
-- 26 gastos de la cuenta familiar, todos con debito (cuenta corriente,
-- pagados). Comentario = el texto de la lista; origen = 'LISTA_DIC_2026_B'
-- (para encontrarlos o borrarlos juntos).
--
-- * Crea la categoria de gasto "Prestamos a terceros" para el prestamo a
--   Patty: se descuenta del mes como gasto (extraordinario), pero queda
--   separado de los gastos normales. Si Patty lo devuelve, se anota como
--   ingreso en "Otros ingresos".
-- * Aguinaldo Berni va a Limpieza (como sus pagos de siempre); el regalo de
--   navidad de Berni va a Regalos.
--
-- No duplica: si ya existe un movimiento con la misma fecha, categoria y
-- monto, se salta. Se puede correr dos veces sin problema.
-- Al final muestra lo cargado y marca "OJO" si ya habia otro movimiento del
-- mismo monto en fechas cercanas (puede que ya estuviera anotado a mano).
-- ============================================================

drop table if exists carga_lista;
create temp table carga_lista (fecha date, codigo text, monto bigint, recurrencia text, comentario text);
insert into carga_lista values
  ('2026-12-21', 'VA-14', 2500000, 'EXTRAORDINARIO', 'Prestamo Patty'),
  ('2026-12-24', 'VA-11',    8999, 'RECURRENTE', 'Regalo conserje'),
  ('2026-12-23', 'VA-09',   45000, 'RECURRENTE', 'Dentista Lalo'),
  ('2026-12-23', 'VA-11',   50600, 'RECURRENTE', 'Regalo vinilos'),
  ('2026-12-21', 'VA-11',   61960, 'RECURRENTE', 'Regalo navidad juegos'),
  ('2026-12-22', 'VA-01',    9020, 'RECURRENTE', 'Super'),
  ('2026-12-24', 'VA-11',   20000, 'RECURRENTE', 'Regalo navidad Fede'),
  ('2026-12-20', 'VA-13',    8670, 'RECURRENTE', 'Panos cocina'),
  ('2026-12-20', 'VA-06',   27130, 'RECURRENTE', 'Restaurant Vapiano'),
  ('2026-12-23', 'VA-99',    8000, 'RECURRENTE', 'Comercial luck'),
  ('2026-12-23', 'VA-07',   27800, 'RECURRENTE', 'Sushi'),
  ('2026-12-23', 'VA-09',   45000, 'RECURRENTE', 'Dentista Rox'),
  ('2026-12-23', 'VA-01',   12890, 'RECURRENTE', 'Super'),
  ('2026-12-23', 'VA-01',   28210, 'RECURRENTE', 'Super'),
  ('2026-12-24', 'VA-11',   24660, 'RECURRENTE', 'Regalo Anto'),
  ('2026-12-24', 'VA-06',    7600, 'RECURRENTE', 'Cafe'),
  ('2026-12-16', 'VA-02',   86665, 'RECURRENTE', 'Bencina'),
  ('2026-12-16', 'VA-08',   13950, 'RECURRENTE', 'Aperitivo Rocha'),
  ('2026-12-16', 'VA-11',   14990, 'RECURRENTE', 'Regalo navidad Berni'),
  ('2026-12-16', 'VA-11',   32400, 'RECURRENTE', 'Regalo Patty'),
  ('2026-12-18', 'VA-08',   78452, 'RECURRENTE', 'Bar Oculto'),
  ('2026-12-18', 'VA-06',   12080, 'RECURRENTE', 'El Algarrobal'),
  ('2026-12-18', 'VA-99',    6670, 'RECURRENTE', 'Otro'),
  ('2026-12-18', 'VA-06',   20350, 'RECURRENTE', 'Desayuno'),
  ('2026-12-19', 'FI-09',    9990, 'RECURRENTE', 'Netflix'),
  ('2026-12-24', 'FI-07',   50000, 'RECURRENTE', 'Aguinaldo Berni');

do $$
declare
  v_cuenta     int;
  v_faltan     text;
  v_total      int;
  v_insertados int;
begin
  select id into v_cuenta from cuentas where tipo = 'CORRIENTE' and activa order by id limit 1;
  if v_cuenta is null then raise exception 'No encontre la cuenta corriente.'; end if;

  -- categoria nueva: prestamos a terceros
  if not exists (select 1 from categorias where codigo = 'VA-14') then
    insert into categorias (codigo, tipo, grupo, nombre, orden, activa, presupuestable)
    values ('VA-14', 'GASTO', 'Variables', 'Prestamos a terceros', 45, true, false);
  end if;

  select string_agg(distinct x.codigo, ', ') into v_faltan
    from carga_lista x left join categorias c on c.codigo = x.codigo where c.id is null;
  if v_faltan is not null then raise exception 'Faltan categorias: %', v_faltan; end if;

  select count(*) into v_total from carga_lista;

  insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen)
  select x.fecha, x.fecha, c.id, x.monto, v_cuenta, 'PAGADO', x.recurrencia::recurrencia, x.comentario, 'LISTA_DIC_2026_B'
  from carga_lista x
  join categorias c on c.codigo = x.codigo
  where not exists (
    select 1 from movimientos m
    where m.fecha_compra = x.fecha and m.categoria_id = c.id and m.monto = x.monto
  );
  get diagnostics v_insertados = row_count;

  raise notice 'Registrados % de % gastos (% ya existian y se saltaron).', v_insertados, v_total, v_total - v_insertados;
end $$;

-- lo cargado; OJO = ya habia otro movimiento del mismo monto en +-3 dias
select m.fecha_compra as fecha, c.nombre as categoria, m.comentario, m.monto,
       case when exists (
         select 1 from movimientos o
         where o.id <> m.id and o.monto = m.monto
           and o.origen <> 'LISTA_DIC_2026_B'
           and abs(o.fecha_compra - m.fecha_compra) <= 3
       ) then 'OJO: posible duplicado' else '' end as revisar
from movimientos m join categorias c on c.id = m.categoria_id
where m.origen = 'LISTA_DIC_2026_B'
order by m.fecha_compra, m.comentario;
