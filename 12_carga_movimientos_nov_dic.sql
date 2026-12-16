-- ============================================================
-- Finanzas Familiares - 12: carga de movimientos pendientes (Excel nov-dic 2026)
-- Ejecutar una vez en Supabase > SQL Editor > New query
--
-- 146 movimientos de la cuenta familiar, todos con debito (cuenta corriente,
-- pagados). Cada uno lleva como comentario el texto del Excel y
-- origen = 'EXCEL_DIC_2026' (para encontrarlos o borrarlos juntos).
--
-- * Crea la categoria de gasto "Casa y arreglos" (repisas, alfombras, tapper,
--   arreglo del scooter), como extraordinarios.
-- * Viaje al sur: los gastos quedan en su categoria, como extraordinarios, y
--   por cada mes pasan por el fondo Vacaciones: un aporte al fondo por el
--   total del viaje ese mes y un retiro del fondo por lo mismo, el dia del
--   primer gasto del viaje.
--
-- No duplica: si ya existe un movimiento con la misma fecha, categoria y monto,
-- se salta. Se puede correr dos veces sin problema.
-- ============================================================

drop table if exists carga_excel;
create temp table carga_excel (fecha date, codigo text, monto bigint, recurrencia text, comentario text, viaje boolean);

insert into carga_excel (fecha, codigo, monto, recurrencia, comentario, viaje) values
  ('2026-11-10', 'VA-06', 7460, 'RECURRENTE', 'Café', false),
  ('2026-11-12', 'VA-05', 164061, 'EXTRAORDINARIO', 'E-dreams', true),
  ('2026-11-12', 'VA-99', 11241, 'RECURRENTE', 'Otro', false),
  ('2026-11-12', 'VA-09', 2500, 'RECURRENTE', 'Kine', false),
  ('2026-11-12', 'VA-09', 8544, 'RECURRENTE', 'Kine', false),
  ('2026-11-13', 'VA-06', 35620, 'RECURRENTE', 'Barra Chalaca - Restaurant', false),
  ('2026-11-13', 'VA-99', 38120, 'RECURRENTE', 'Pantalon Lalo', false),
  ('2026-11-13', 'VA-02', 18370, 'RECURRENTE', 'Bencina', false),
  ('2026-11-13', 'VA-07', 7990, 'RECURRENTE', 'Rappi', false),
  ('2026-11-13', 'VA-09', 1845, 'RECURRENTE', 'Kine', false),
  ('2026-11-14', 'VA-01', 5080, 'RECURRENTE', 'oxxo', false),
  ('2026-11-14', 'VA-01', 3900, 'RECURRENTE', 'oxxo', false),
  ('2026-11-14', 'VA-01', 28140, 'RECURRENTE', 'Super', false),
  ('2026-11-15', 'VA-01', 3900, 'RECURRENTE', 'oxxo', false),
  ('2026-11-16', 'VA-01', 87922, 'RECURRENTE', 'Super', false),
  ('2026-11-16', 'VA-09', 56000, 'RECURRENTE', 'Dentista Rocha', false),
  ('2026-11-16', 'VA-09', 4309, 'RECURRENTE', 'Kine', false),
  ('2026-11-17', 'VA-05', 1360, 'RECURRENTE', 'Estacionamiento MUT', false),
  ('2026-11-17', 'VA-05', 1600, 'RECURRENTE', 'Estacionamiento MUT', false),
  ('2026-11-18', 'VA-06', 6600, 'RECURRENTE', 'café', false),
  ('2026-11-19', 'FI-09', 9990, 'RECURRENTE', 'Netflix', false),
  ('2026-11-19', 'VA-99', 2300, 'RECURRENTE', 'Otro', false),
  ('2026-11-19', 'VA-05', 500, 'RECURRENTE', 'Estacionamiento', false),
  ('2026-11-19', 'VA-07', 24900, 'RECURRENTE', 'Street wrap - Pedidos', false),
  ('2026-11-20', 'VA-09', 145745, 'RECURRENTE', 'Salud APV Rox', false),
  ('2026-11-20', 'VA-07', 29260, 'RECURRENTE', 'Sushi - Pedidos', false),
  ('2026-11-20', 'VA-01', 2990, 'RECURRENTE', 'Kiosko (supermercado)', false),
  ('2026-11-20', 'VA-01', 8080, 'RECURRENTE', 'Kiosko (supermercado)', false),
  ('2026-11-21', 'VA-01', 2490, 'RECURRENTE', 'Kiosko (supermercado)', false),
  ('2026-11-22', 'VA-06', 45220, 'RECURRENTE', 'Restaurant Patty', false),
  ('2026-11-22', 'VA-99', 8980, 'RECURRENTE', 'Otro', false),
  ('2026-11-23', 'VA-13', 59960, 'EXTRAORDINARIO', 'Repisas - Arreglos', false),
  ('2026-11-23', 'VA-05', 1300, 'RECURRENTE', 'Estacionamiento UC Cristus', false),
  ('2026-11-23', 'VA-09', 8309, 'RECURRENTE', 'dermatologo rocha - Salud', false),
  ('2026-11-23', 'VA-09', 2440, 'RECURRENTE', 'dermatologo rocha - Salud', false),
  ('2026-11-24', 'VA-06', 8000, 'RECURRENTE', 'Almuerzo restaurant', false),
  ('2026-11-24', 'VA-06', 3090, 'RECURRENTE', 'Café', false),
  ('2026-11-25', 'VA-02', 89786, 'RECURRENTE', 'Bencina', false),
  ('2026-11-26', 'VA-07', 12060, 'RECURRENTE', 'Street wrap - Pedidos', false),
  ('2026-11-27', 'VA-10', 193351, 'RECURRENTE', 'Comida Mila', false),
  ('2026-11-27', 'VA-99', 9210, 'RECURRENTE', 'Otro', false),
  ('2026-11-27', 'VA-11', 5280, 'RECURRENTE', 'Chocolates', false),
  ('2026-11-27', 'FI-09', 7190, 'RECURRENTE', 'Max', false),
  ('2026-11-29', 'VA-11', 34500, 'RECURRENTE', 'Regalo navidad Pola yq uecho', false),
  ('2026-11-29', 'VA-08', 38255, 'RECURRENTE', 'Asado pato - oscio', false),
  ('2026-11-30', 'VA-11', 23648, 'RECURRENTE', 'Regalo Jose Baci', false),
  ('2026-11-30', 'VA-06', 10390, 'RECURRENTE', 'Mcdonalds', false),
  ('2026-12-02', 'VA-11', 20720, 'RECURRENTE', 'Regalos Sur', false),
  ('2026-12-02', 'VA-05', 107960, 'EXTRAORDINARIO', 'Transporte sur - Vacaciones', true),
  ('2026-12-03', 'FI-09', 20836, 'RECURRENTE', 'Suscripción Claude', false),
  ('2026-12-04', 'FI-01', 1180674, 'RECURRENTE', 'Arriendo', false),
  ('2026-12-04', 'AP-01', 400000, 'RECURRENTE', 'Mesada Rox', false),
  ('2026-12-03', 'VA-05', 1800, 'EXTRAORDINARIO', 'estacionamiento valdivia', true),
  ('2026-12-03', 'VA-01', 58130, 'EXTRAORDINARIO', 'super valdivia', true),
  ('2026-12-03', 'VA-06', 11000, 'EXTRAORDINARIO', 'Helado Valdivia', true),
  ('2026-12-04', 'VA-08', 48730, 'EXTRAORDINARIO', 'Tropera Frutillar - Bar', true),
  ('2026-12-05', 'VA-02', 11690, 'RECURRENTE', 'Efectivo Bomba de bencina', false),
  ('2026-12-05', 'VA-06', 16390, 'RECURRENTE', 'Pizza Restaurant', false),
  ('2026-12-05', 'VA-06', 18240, 'RECURRENTE', 'Acai', false),
  ('2026-12-05', 'VA-08', 7790, 'RECURRENTE', 'Cervezas', false),
  ('2026-12-06', 'VA-08', 34649, 'EXTRAORDINARIO', 'Bar Puelche', true),
  ('2026-12-06', 'VA-11', 3690, 'RECURRENTE', 'Chocolates', false),
  ('2026-12-06', 'VA-05', 25295, 'EXTRAORDINARIO', 'Arriendo auto', true),
  ('2026-12-02', 'VA-09', 25500, 'RECURRENTE', 'Consulta psiquiatrica rox - salud', false),
  ('2026-12-02', 'VA-05', 12200, 'RECURRENTE', 'didi UC Christus', false),
  ('2026-11-02', 'FI-09', 20836, 'RECURRENTE', 'Suscripción Claude', false),
  ('2026-11-02', 'VA-11', 16786, 'RECURRENTE', 'Mochila amalia - Regalo', false),
  ('2026-12-08', 'FI-08', 36659, 'RECURRENTE', 'Seguro Auto', false),
  ('2026-12-07', 'VA-06', 4290, 'RECURRENTE', 'café', false),
  ('2026-12-01', 'VA-13', 196792, 'EXTRAORDINARIO', 'Alfombras - Arreglos', false),
  ('2026-11-24', 'FI-02', 248639, 'RECURRENTE', 'Gastos comunes', false),
  ('2026-11-20', 'FI-07', 90000, 'RECURRENTE', 'Berni - Limpieza', false),
  ('2026-12-01', 'FI-07', 30000, 'RECURRENTE', 'Berni - Limpieza', false),
  ('2026-11-18', 'VA-08', 25929, 'RECURRENTE', 'Asado JLL', false),
  ('2026-11-18', 'VA-08', 10000, 'RECURRENTE', 'webeo casa Lucho', false),
  ('2026-11-18', 'VA-10', 1220, 'RECURRENTE', 'cosas mila', false),
  ('2026-11-18', 'VA-10', 35000, 'RECURRENTE', 'Baño Mila', false),
  ('2026-11-18', 'VA-09', 3309, 'RECURRENTE', 'Kine', false),
  ('2026-11-18', 'VA-01', 60808, 'RECURRENTE', 'Super (carne)', false),
  ('2026-11-17', 'VA-07', 14880, 'RECURRENTE', 'Street wrap - Pedidos', false),
  ('2026-11-17', 'VA-07', 20670, 'RECURRENTE', 'Sushi pedidos', false),
  ('2026-11-14', 'VA-08', 10990, 'EXTRAORDINARIO', 'Alcohol y hielo rapel - vacaciones', true),
  ('2026-11-13', 'VA-02', 85196, 'RECURRENTE', 'Bencina', false),
  ('2026-11-28', 'VA-09', 6490, 'RECURRENTE', 'Farmacia', false),
  ('2026-11-28', 'VA-02', 4000, 'RECURRENTE', 'Bencina', false),
  ('2026-11-28', 'VA-07', 10207, 'RECURRENTE', 'Uber eats', false),
  ('2026-11-28', 'VA-06', 8500, 'RECURRENTE', 'café', false),
  ('2026-11-28', 'VA-07', 23235, 'RECURRENTE', 'Uber eats', false),
  ('2026-11-28', 'VA-06', 48000, 'RECURRENTE', 'Capo Grossi', false),
  ('2026-11-20', 'VA-10', 51526, 'RECURRENTE', 'Cosas Mila', false),
  ('2026-12-01', 'VA-01', 7040, 'RECURRENTE', 'kiosko (super)', false),
  ('2026-12-01', 'VA-09', 2850, 'RECURRENTE', 'kine', false),
  ('2026-12-01', 'VA-13', 35000, 'EXTRAORDINARIO', 'Scooter', false),
  ('2026-12-01', 'VA-10', 101960, 'RECURRENTE', 'vet mila', false),
  ('2026-12-01', 'DE-03', 150000, 'RECURRENTE', 'Matrak (deuda)', false),
  ('2026-12-01', 'VA-06', 7000, 'EXTRAORDINARIO', 'Café Valdivia', true),
  ('2026-12-09', 'VA-03', 52203, 'RECURRENTE', 'Tag', false),
  ('2026-12-09', 'FI-06', 16180, 'RECURRENTE', 'Cel rocha', false),
  ('2026-12-09', 'FI-04', 21953, 'RECURRENTE', 'gas', false),
  ('2026-12-09', 'FI-03', 118910, 'RECURRENTE', 'Enel', false),
  ('2026-12-09', 'FI-05', 22990, 'RECURRENTE', 'Movistar interner', false),
  ('2026-12-09', 'DE-01', 673369, 'RECURRENTE', 'Depto Metlife 1', false),
  ('2026-12-09', 'DE-01', 677498, 'RECURRENTE', 'Depto Metlife 2', false),
  ('2026-12-09', 'DE-01', 645377, 'RECURRENTE', 'Dpto bci', false),
  ('2026-12-09', 'DE-02', 202280, 'RECURRENTE', 'CAE', false),
  ('2026-12-07', 'VA-07', 9130, 'RECURRENTE', 'subway - pedidos', false),
  ('2026-12-07', 'VA-05', 2780, 'RECURRENTE', 'aeropuerto - otro', false),
  ('2026-12-07', 'VA-01', 5316, 'RECURRENTE', 'Jumbo - super', false),
  ('2026-12-07', 'AP-02', 400000, 'RECURRENTE', 'Mesada Lalo', false),
  ('2026-12-01', 'VA-06', 30840, 'RECURRENTE', 'Rishtedar', false),
  ('2026-11-28', 'VA-05', 4500, 'RECURRENTE', 'didi UC Christus', false),
  ('2026-11-28', 'VA-05', 7700, 'RECURRENTE', 'Didi lalo', false),
  ('2026-12-09', 'VA-05', 2600, 'RECURRENTE', 'estacionamiento', false),
  ('2026-12-10', 'VA-06', 2800, 'RECURRENTE', 'comida mexicana', false),
  ('2026-12-10', 'VA-01', 145896, 'RECURRENTE', 'supermercado', false),
  ('2026-12-11', 'VA-09', 51600, 'RECURRENTE', 'Remedios rox', false),
  ('2026-12-11', 'VA-02', 5000, 'RECURRENTE', 'Bencina', false),
  ('2026-12-14', 'VA-13', 17180, 'EXTRAORDINARIO', 'Tapper mercado libre(arreglos)', false),
  ('2026-12-10', 'VA-05', 7000, 'RECURRENTE', 'didi', false),
  ('2026-12-10', 'VA-05', 4700, 'RECURRENTE', 'didi', false),
  ('2026-12-15', 'VA-09', 24400, 'RECURRENTE', 'Otros operación rox', false),
  ('2026-12-10', 'VA-09', 1250, 'RECURRENTE', 'Farmacia', false),
  ('2026-12-09', 'FI-09', 5490, 'RECURRENTE', 'Crunchy roll (suscripción)', false),
  ('2026-12-10', 'VA-05', 1400, 'RECURRENTE', 'estacionamiento', false),
  ('2026-12-12', 'VA-06', 32300, 'RECURRENTE', 'Sushi amalia', false),
  ('2026-12-13', 'VA-07', 23190, 'RECURRENTE', 'Aleman experto (pedidos)', false),
  ('2026-12-14', 'VA-10', 13980, 'RECURRENTE', 'cosas Mila', false),
  ('2026-12-13', 'FI-09', 7990, 'RECURRENTE', 'Rappi pro (suscripción)', false),
  ('2026-12-13', 'VA-06', 2390, 'RECURRENTE', 'Desayuno Amalia', false),
  ('2026-12-13', 'VA-01', 5790, 'RECURRENTE', 'supermercado', false),
  ('2026-12-13', 'VA-07', 2500, 'RECURRENTE', 'rappi', false),
  ('2026-12-13', 'VA-06', 3020, 'RECURRENTE', 'Desayuno Amalia', false),
  ('2026-12-13', 'VA-06', 2900, 'RECURRENTE', 'café', false),
  ('2026-12-15', 'FI-07', 60000, 'RECURRENTE', 'Berni Limpieza', false),
  ('2026-12-10', 'VA-09', 3690, 'RECURRENTE', 'Farmacia', false),
  ('2026-12-11', 'VA-06', 13500, 'RECURRENTE', 'café', false),
  ('2026-12-13', 'VA-06', 10926, 'RECURRENTE', 'almuerzo', false),
  ('2026-12-15', 'VA-11', 20000, 'RECURRENTE', 'Regalo Domingo', false),
  ('2026-12-15', 'VA-11', 20000, 'RECURRENTE', 'Regalo Sole', false),
  ('2026-12-15', 'VA-11', 20000, 'RECURRENTE', 'Regalo anto', false),
  ('2026-12-15', 'FI-02', 241634, 'RECURRENTE', 'Gastos comunes', false),
  ('2026-12-01', 'IN-02', 8443108, 'RECURRENTE', 'Sueldo Lalo', false),
  ('2026-12-01', 'IN-01', 3674899, 'RECURRENTE', 'Sueldo Rocha', false),
  ('2026-12-05', 'IN-03', 436527, 'RECURRENTE', 'Dpto 1', false),
  ('2026-12-05', 'IN-03', 436527, 'RECURRENTE', 'Dpto 2', false),
  ('2026-11-20', 'IN-05', 35000, 'RECURRENTE', 'Arriendo estacionamiento', false);

do $$
declare
  v_cuenta       int;
  v_faltan       text;
  v_insertados   int;
  v_total        int;
  v_fondo        int;
  v_cat_aporte   int;
  v_cat_retiro   int;
  v_mes          record;
  v_mov          uuid;
begin
  select id into v_cuenta from cuentas where tipo = 'CORRIENTE' and activa order by id limit 1;
  if v_cuenta is null then raise exception 'No encontre la cuenta corriente.'; end if;

  -- fondo de vacaciones: el que exista con ese nombre; si no hay, se crea
  select f.id, f.categoria_id into v_fondo, v_cat_aporte
    from fondos f where f.activo and f.nombre ilike '%vacacion%' order by f.id limit 1;
  if v_fondo is null then
    insert into fondos (nombre, activo, saldo_inicial) values ('Vacaciones', true, 0) returning id into v_fondo;
    raise notice 'No habia un fondo de vacaciones activo: se creo "Vacaciones".';
  end if;

  -- su categoria de Transferencia (la que se usa para aportar desde Registrar)
  if v_cat_aporte is null then
    select c.id into v_cat_aporte from categorias c
     where c.grupo = 'Fondos' and c.nombre = (select nombre from fondos where id = v_fondo)
     order by c.id limit 1;
    if v_cat_aporte is null then
      insert into categorias (codigo, tipo, grupo, nombre, orden, activa, presupuestable)
      select 'FO-' || lpad((coalesce(max(substring(codigo from 4)::int), 0) + 1)::text, 2, '0'),
             'TRANSFERENCIA', 'Fondos', (select nombre from fondos where id = v_fondo),
             coalesce(max(orden), 0) + 1, true, false
        from categorias where codigo like 'FO-%'
      returning id into v_cat_aporte;
    end if;
    update categorias set activa = true, tipo = 'TRANSFERENCIA' where id = v_cat_aporte;
    update fondos set categoria_id = v_cat_aporte where id = v_fondo;
    raise notice 'Se conecto el fondo de vacaciones con su categoria.';
  end if;

  -- categoria "Retiro de fondo"
  select id into v_cat_retiro from categorias where codigo = 'TR-06';
  if v_cat_retiro is null then
    insert into categorias (codigo, tipo, grupo, nombre, orden, activa, presupuestable)
    values ('TR-06', 'TRANSFERENCIA', 'Transferencia', 'Retiro de fondo', 43, true, false)
    returning id into v_cat_retiro;
  end if;

  -- categoria nueva de gasto
  if not exists (select 1 from categorias where codigo = 'VA-13') then
    insert into categorias (codigo, tipo, grupo, nombre, orden, activa, presupuestable)
    values ('VA-13', 'GASTO', 'Variables', 'Casa y arreglos', 44, true, true);
  end if;

  select string_agg(distinct x.codigo, ', ') into v_faltan
    from carga_excel x left join categorias c on c.codigo = x.codigo where c.id is null;
  if v_faltan is not null then raise exception 'Faltan categorias: %', v_faltan; end if;

  select count(*) into v_total from carga_excel;

  insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen)
  select x.fecha, x.fecha, c.id, x.monto, v_cuenta, 'PAGADO',
         (case when c.tipo = 'TRANSFERENCIA' then 'TRANSFERENCIA' else x.recurrencia end)::recurrencia,
         x.comentario, 'EXCEL_DIC_2026'
  from carga_excel x
  join categorias c on c.codigo = x.codigo
  where not exists (
    select 1 from movimientos m
    where m.fecha_compra = x.fecha and m.categoria_id = c.id and m.monto = x.monto
  );
  get diagnostics v_insertados = row_count;

  raise notice 'Registrados % de % movimientos (% ya existian y se saltaron).', v_insertados, v_total, v_total - v_insertados;

  -- viaje al sur: aporte y retiro del fondo Vacaciones por mes
  for v_mes in
    select min(fecha) as fecha, sum(monto) as total from carga_excel where viaje
    group by date_trunc('month', fecha) order by 1
  loop
    if exists (select 1 from movimientos where origen = 'EXCEL_DIC_2026'
               and categoria_id = v_cat_aporte and fecha_compra = v_mes.fecha) then
      continue;  -- ya se hizo en una corrida anterior
    end if;

    insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen)
    values (v_mes.fecha, v_mes.fecha, v_cat_aporte, v_mes.total, v_cuenta, 'PAGADO', 'TRANSFERENCIA', 'Viaje al sur', 'EXCEL_DIC_2026')
    returning id into v_mov;
    insert into fondos_movimientos (fecha, tipo, fondo_id, monto, movimiento_id, comentario)
    values (v_mes.fecha, 'APORTE', v_fondo, v_mes.total, v_mov, 'Viaje al sur');

    insert into movimientos (fecha_compra, fecha_caja, categoria_id, monto, cuenta_id, estado, recurrencia, comentario, origen)
    values (v_mes.fecha, v_mes.fecha, v_cat_retiro, v_mes.total, v_cuenta, 'PAGADO', 'TRANSFERENCIA', 'Viaje al sur', 'EXCEL_DIC_2026')
    returning id into v_mov;
    insert into fondos_movimientos (fecha, tipo, fondo_id, monto, movimiento_id, comentario)
    values (v_mes.fecha, 'RETIRO', v_fondo, v_mes.total, v_mov, 'Viaje al sur');

    raise notice 'Viaje al sur %: aporte y retiro de % en el fondo Vacaciones.', to_char(v_mes.fecha, 'YYYY-MM'), v_mes.total;
  end loop;
end $$;

-- resumen de lo cargado, por mes y tipo
select to_char(m.fecha_compra, 'YYYY-MM') as mes, c.tipo, count(*) as cantidad, sum(m.monto) as total
from movimientos m join categorias c on c.id = m.categoria_id
where m.origen = 'EXCEL_DIC_2026'
group by 1, 2 order by 1, 2;
