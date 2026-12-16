-- ============================================================
-- Finanzas Familiares - 12: carga de movimientos pendientes (Excel nov-dic 2026)
-- Ejecutar una vez en Supabase > SQL Editor > New query
--
-- 146 movimientos de la cuenta familiar, todos con debito (cuenta corriente,
-- pagados). Los gastos del viaje al sur y los arreglos de la casa quedan como
-- EXTRAORDINARIO. Cada uno lleva como comentario el texto del Excel y
-- origen = 'EXCEL_DIC_2026' (para encontrarlos o borrarlos juntos).
--
-- No duplica: si ya existe un movimiento con la misma fecha, categoria y monto,
-- se salta. Se puede correr dos veces sin problema.
-- ============================================================

create temp table carga_excel (fecha date, codigo text, monto bigint, recurrencia text, comentario text);

insert into carga_excel (fecha, codigo, monto, recurrencia, comentario) values
  ('2026-11-10', 'VA-06', 7460, 'RECURRENTE', 'Café'),
  ('2026-11-12', 'VA-05', 164061, 'EXTRAORDINARIO', 'E-dreams'),
  ('2026-11-12', 'VA-99', 11241, 'RECURRENTE', 'Otro'),
  ('2026-11-12', 'VA-09', 2500, 'RECURRENTE', 'Kine'),
  ('2026-11-12', 'VA-09', 8544, 'RECURRENTE', 'Kine'),
  ('2026-11-13', 'VA-06', 35620, 'RECURRENTE', 'Barra Chalaca - Restaurant'),
  ('2026-11-13', 'VA-99', 38120, 'RECURRENTE', 'Pantalon Lalo'),
  ('2026-11-13', 'VA-02', 18370, 'RECURRENTE', 'Bencina'),
  ('2026-11-13', 'VA-07', 7990, 'RECURRENTE', 'Rappi'),
  ('2026-11-13', 'VA-09', 1845, 'RECURRENTE', 'Kine'),
  ('2026-11-14', 'VA-01', 5080, 'RECURRENTE', 'oxxo'),
  ('2026-11-14', 'VA-01', 3900, 'RECURRENTE', 'oxxo'),
  ('2026-11-14', 'VA-01', 28140, 'RECURRENTE', 'Super'),
  ('2026-11-15', 'VA-01', 3900, 'RECURRENTE', 'oxxo'),
  ('2026-11-16', 'VA-01', 87922, 'RECURRENTE', 'Super'),
  ('2026-11-16', 'VA-09', 56000, 'RECURRENTE', 'Dentista Rocha'),
  ('2026-11-16', 'VA-09', 4309, 'RECURRENTE', 'Kine'),
  ('2026-11-17', 'VA-05', 1360, 'RECURRENTE', 'Estacionamiento MUT'),
  ('2026-11-17', 'VA-05', 1600, 'RECURRENTE', 'Estacionamiento MUT'),
  ('2026-11-18', 'VA-06', 6600, 'RECURRENTE', 'café'),
  ('2026-11-19', 'FI-09', 9990, 'RECURRENTE', 'Netflix'),
  ('2026-11-19', 'VA-99', 2300, 'RECURRENTE', 'Otro'),
  ('2026-11-19', 'VA-05', 500, 'RECURRENTE', 'Estacionamiento'),
  ('2026-11-19', 'VA-07', 24900, 'RECURRENTE', 'Street wrap - Pedidos'),
  ('2026-11-20', 'VA-09', 145745, 'RECURRENTE', 'Salud APV Rox'),
  ('2026-11-20', 'VA-07', 29260, 'RECURRENTE', 'Sushi - Pedidos'),
  ('2026-11-20', 'VA-01', 2990, 'RECURRENTE', 'Kiosko (supermercado)'),
  ('2026-11-20', 'VA-01', 8080, 'RECURRENTE', 'Kiosko (supermercado)'),
  ('2026-11-21', 'VA-01', 2490, 'RECURRENTE', 'Kiosko (supermercado)'),
  ('2026-11-22', 'VA-06', 45220, 'RECURRENTE', 'Restaurant Patty'),
  ('2026-11-22', 'VA-99', 8980, 'RECURRENTE', 'Otro'),
  ('2026-11-23', 'VA-99', 59960, 'EXTRAORDINARIO', 'Repisas - Arreglos'),
  ('2026-11-23', 'VA-05', 1300, 'RECURRENTE', 'Estacionamiento UC Cristus'),
  ('2026-11-23', 'VA-09', 8309, 'RECURRENTE', 'dermatologo rocha - Salud'),
  ('2026-11-23', 'VA-09', 2440, 'RECURRENTE', 'dermatologo rocha - Salud'),
  ('2026-11-24', 'VA-06', 8000, 'RECURRENTE', 'Almuerzo restaurant'),
  ('2026-11-24', 'VA-06', 3090, 'RECURRENTE', 'Café'),
  ('2026-11-25', 'VA-02', 89786, 'RECURRENTE', 'Bencina'),
  ('2026-11-26', 'VA-07', 12060, 'RECURRENTE', 'Street wrap - Pedidos'),
  ('2026-11-27', 'VA-10', 193351, 'RECURRENTE', 'Comida Mila'),
  ('2026-11-27', 'VA-99', 9210, 'RECURRENTE', 'Otro'),
  ('2026-11-27', 'VA-11', 5280, 'RECURRENTE', 'Chocolates'),
  ('2026-11-27', 'VA-99', 7190, 'RECURRENTE', 'Max'),
  ('2026-11-29', 'VA-11', 34500, 'RECURRENTE', 'Regalo navidad Pola yq uecho'),
  ('2026-11-29', 'VA-08', 38255, 'RECURRENTE', 'Asado pato - oscio'),
  ('2026-11-30', 'VA-11', 23648, 'RECURRENTE', 'Regalo Jose Baci'),
  ('2026-11-30', 'VA-06', 10390, 'RECURRENTE', 'Mcdonalds'),
  ('2026-12-02', 'VA-11', 20720, 'RECURRENTE', 'Regalos Sur'),
  ('2026-12-02', 'VA-05', 107960, 'EXTRAORDINARIO', 'Transporte sur - Vacaciones'),
  ('2026-12-03', 'FI-09', 20836, 'RECURRENTE', 'Suscripción Claude'),
  ('2026-12-04', 'FI-01', 1180674, 'RECURRENTE', 'Arriendo'),
  ('2026-12-04', 'AP-01', 400000, 'RECURRENTE', 'Mesada Rox'),
  ('2026-12-03', 'VA-05', 1800, 'EXTRAORDINARIO', 'estacionamiento valdivia'),
  ('2026-12-03', 'VA-01', 58130, 'EXTRAORDINARIO', 'super valdivia'),
  ('2026-12-03', 'VA-06', 11000, 'EXTRAORDINARIO', 'Helado Valdivia'),
  ('2026-12-04', 'VA-08', 48730, 'EXTRAORDINARIO', 'Tropera Frutillar - Bar'),
  ('2026-12-05', 'VA-02', 11690, 'RECURRENTE', 'Efectivo Bomba de bencina'),
  ('2026-12-05', 'VA-06', 16390, 'RECURRENTE', 'Pizza Restaurant'),
  ('2026-12-05', 'VA-06', 18240, 'RECURRENTE', 'Acai'),
  ('2026-12-05', 'VA-08', 7790, 'RECURRENTE', 'Cervezas'),
  ('2026-12-06', 'VA-08', 34649, 'EXTRAORDINARIO', 'Bar Puelche'),
  ('2026-12-06', 'VA-11', 3690, 'RECURRENTE', 'Chocolates'),
  ('2026-12-06', 'VA-05', 25295, 'EXTRAORDINARIO', 'Arriendo auto'),
  ('2026-12-02', 'VA-09', 25500, 'RECURRENTE', 'Consulta psiquiatrica rox - salud'),
  ('2026-12-02', 'VA-05', 12200, 'RECURRENTE', 'didi UC Christus'),
  ('2026-11-02', 'FI-09', 20836, 'RECURRENTE', 'Suscripción Claude'),
  ('2026-11-02', 'VA-11', 16786, 'RECURRENTE', 'Mochila amalia - Regalo'),
  ('2026-12-08', 'FI-08', 36659, 'RECURRENTE', 'Seguro Auto'),
  ('2026-12-07', 'VA-06', 4290, 'RECURRENTE', 'café'),
  ('2026-12-01', 'VA-99', 196792, 'EXTRAORDINARIO', 'Alfombras - Arreglos'),
  ('2026-11-24', 'FI-02', 248639, 'RECURRENTE', 'Gastos comunes'),
  ('2026-11-20', 'FI-07', 90000, 'RECURRENTE', 'Berni - Limpieza'),
  ('2026-12-01', 'FI-07', 30000, 'RECURRENTE', 'Berni - Limpieza'),
  ('2026-11-18', 'VA-08', 25929, 'RECURRENTE', 'Asado JLL'),
  ('2026-11-18', 'VA-08', 10000, 'RECURRENTE', 'webeo casa Lucho'),
  ('2026-11-18', 'VA-10', 1220, 'RECURRENTE', 'cosas mila'),
  ('2026-11-18', 'VA-10', 35000, 'RECURRENTE', 'Baño Mila'),
  ('2026-11-18', 'VA-09', 3309, 'RECURRENTE', 'Kine'),
  ('2026-11-18', 'VA-01', 60808, 'RECURRENTE', 'Super (carne)'),
  ('2026-11-17', 'VA-07', 14880, 'RECURRENTE', 'Street wrap - Pedidos'),
  ('2026-11-17', 'VA-07', 20670, 'RECURRENTE', 'Sushi pedidos'),
  ('2026-11-14', 'VA-08', 10990, 'EXTRAORDINARIO', 'Alcohol y hielo rapel - vacaciones'),
  ('2026-11-13', 'VA-02', 85196, 'RECURRENTE', 'Bencina'),
  ('2026-11-28', 'VA-09', 6490, 'RECURRENTE', 'Farmacia'),
  ('2026-11-28', 'VA-02', 4000, 'RECURRENTE', 'Bencina'),
  ('2026-11-28', 'VA-07', 10207, 'RECURRENTE', 'Uber eats'),
  ('2026-11-28', 'VA-06', 8500, 'RECURRENTE', 'café'),
  ('2026-11-28', 'VA-07', 23235, 'RECURRENTE', 'Uber eats'),
  ('2026-11-28', 'VA-06', 48000, 'RECURRENTE', 'Capo Grossi'),
  ('2026-11-20', 'VA-10', 51526, 'RECURRENTE', 'Cosas Mila'),
  ('2026-12-01', 'VA-01', 7040, 'RECURRENTE', 'kiosko (super)'),
  ('2026-12-01', 'VA-09', 2850, 'RECURRENTE', 'kine'),
  ('2026-12-01', 'VA-05', 35000, 'RECURRENTE', 'Scooter'),
  ('2026-12-01', 'VA-10', 101960, 'RECURRENTE', 'vet mila'),
  ('2026-12-01', 'DE-03', 150000, 'RECURRENTE', 'Matrak (deuda)'),
  ('2026-12-01', 'VA-06', 7000, 'EXTRAORDINARIO', 'Café Valdivia'),
  ('2026-12-09', 'VA-03', 52203, 'RECURRENTE', 'Tag'),
  ('2026-12-09', 'FI-06', 16180, 'RECURRENTE', 'Cel rocha'),
  ('2026-12-09', 'FI-04', 21953, 'RECURRENTE', 'gas'),
  ('2026-12-09', 'FI-03', 118910, 'RECURRENTE', 'Enel'),
  ('2026-12-09', 'FI-05', 22990, 'RECURRENTE', 'Movistar interner'),
  ('2026-12-09', 'DE-01', 673369, 'RECURRENTE', 'Depto Metlife 1'),
  ('2026-12-09', 'DE-01', 677498, 'RECURRENTE', 'Depto Metlife 2'),
  ('2026-12-09', 'DE-01', 645377, 'RECURRENTE', 'Dpto bci'),
  ('2026-12-09', 'DE-02', 202280, 'RECURRENTE', 'CAE'),
  ('2026-12-07', 'VA-07', 9130, 'RECURRENTE', 'subway - pedidos'),
  ('2026-12-07', 'VA-05', 2780, 'RECURRENTE', 'aeropuerto - otro'),
  ('2026-12-07', 'VA-01', 5316, 'RECURRENTE', 'Jumbo - super'),
  ('2026-12-07', 'AP-02', 400000, 'RECURRENTE', 'Mesada Lalo'),
  ('2026-12-01', 'VA-06', 30840, 'RECURRENTE', 'Rishtedar'),
  ('2026-11-28', 'VA-05', 4500, 'RECURRENTE', 'didi UC Christus'),
  ('2026-11-28', 'VA-05', 7700, 'RECURRENTE', 'Didi lalo'),
  ('2026-12-09', 'VA-05', 2600, 'RECURRENTE', 'estacionamiento'),
  ('2026-12-10', 'VA-06', 2800, 'RECURRENTE', 'comida mexicana'),
  ('2026-12-10', 'VA-01', 145896, 'RECURRENTE', 'supermercado'),
  ('2026-12-11', 'VA-09', 51600, 'RECURRENTE', 'Remedios rox'),
  ('2026-12-11', 'VA-02', 5000, 'RECURRENTE', 'Bencina'),
  ('2026-12-14', 'VA-99', 17180, 'EXTRAORDINARIO', 'Tapper mercado libre(arreglos)'),
  ('2026-12-10', 'VA-05', 7000, 'RECURRENTE', 'didi'),
  ('2026-12-10', 'VA-05', 4700, 'RECURRENTE', 'didi'),
  ('2026-12-15', 'VA-09', 24400, 'RECURRENTE', 'Otros operación rox'),
  ('2026-12-10', 'VA-09', 1250, 'RECURRENTE', 'Farmacia'),
  ('2026-12-09', 'FI-09', 5490, 'RECURRENTE', 'Crunchy roll (suscripción)'),
  ('2026-12-10', 'VA-05', 1400, 'RECURRENTE', 'estacionamiento'),
  ('2026-12-12', 'VA-06', 32300, 'RECURRENTE', 'Sushi amalia'),
  ('2026-12-13', 'VA-07', 23190, 'RECURRENTE', 'Aleman experto (pedidos)'),
  ('2026-12-14', 'VA-10', 13980, 'RECURRENTE', 'cosas Mila'),
  ('2026-12-13', 'FI-09', 7990, 'RECURRENTE', 'Rappi pro (suscripción)'),
  ('2026-12-13', 'VA-06', 2390, 'RECURRENTE', 'Desayuno Amalia'),
  ('2026-12-13', 'VA-01', 5790, 'RECURRENTE', 'supermercado'),
  ('2026-12-13', 'VA-07', 2500, 'RECURRENTE', 'rappi'),
  ('2026-12-13', 'VA-06', 3020, 'RECURRENTE', 'Desayuno Amalia'),
  ('2026-12-13', 'VA-06', 2900, 'RECURRENTE', 'café'),
  ('2026-12-15', 'FI-07', 60000, 'RECURRENTE', 'Berni Limpieza'),
  ('2026-12-10', 'VA-09', 3690, 'RECURRENTE', 'Farmacia'),
  ('2026-12-11', 'VA-06', 13500, 'RECURRENTE', 'café'),
  ('2026-12-13', 'VA-06', 10926, 'RECURRENTE', 'almuerzo'),
  ('2026-12-15', 'VA-11', 20000, 'RECURRENTE', 'Regalo Domingo'),
  ('2026-12-15', 'VA-11', 20000, 'RECURRENTE', 'Regalo Sole'),
  ('2026-12-15', 'VA-11', 20000, 'RECURRENTE', 'Regalo anto'),
  ('2026-12-15', 'FI-02', 241634, 'RECURRENTE', 'Gastos comunes'),
  ('2026-12-01', 'IN-02', 8443108, 'RECURRENTE', 'Sueldo Lalo'),
  ('2026-12-01', 'IN-01', 3674899, 'RECURRENTE', 'Sueldo Rocha'),
  ('2026-12-05', 'IN-03', 436527, 'RECURRENTE', 'Dpto 1'),
  ('2026-12-05', 'IN-03', 436527, 'RECURRENTE', 'Dpto 2'),
  ('2026-11-20', 'IN-05', 35000, 'RECURRENTE', 'Arriendo estacionamiento');

do $$
declare
  v_cuenta     int;
  v_faltan     text;
  v_insertados int;
  v_total      int;
begin
  select id into v_cuenta from cuentas where tipo = 'CORRIENTE' and activa order by id limit 1;
  if v_cuenta is null then raise exception 'No encontre la cuenta corriente.'; end if;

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
end $$;

-- resumen de lo cargado, por mes y tipo
select to_char(m.fecha_compra, 'YYYY-MM') as mes, c.tipo, count(*) as cantidad, sum(m.monto) as total
from movimientos m join categorias c on c.id = m.categoria_id
where m.origen = 'EXCEL_DIC_2026'
group by 1, 2 order by 1, 2;
