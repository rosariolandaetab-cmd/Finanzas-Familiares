-- ============================================================
-- Finanzas Familiares - 13: seguridad + arreglo de presupuesto
-- Supabase > SQL Editor > New query. Se corre en DOS pasos.
--
-- Que arregla:
-- 1. Antes, cualquier persona que entrara con su correo podia ver y
--    modificar todo, y las vistas de resumen (v_movimientos, etc.) se podian
--    leer incluso SIN iniciar sesion. Ahora solo pueden leer y escribir las
--    personas de la tabla "personas" que tengan su usuario asociado
--    (Rocha y Lalo), y nadie sin sesion.
-- 2. La opcion de presupuesto "= gasto real" quedaba con tope $0 (el script
--    06 la borro sin querer al rehacer la vista). Se vuelve a agregar.
-- 3. Crea ping(), una consulta minima que la app llama una vez al dia para
--    que Supabase no pause el proyecto por inactividad.
-- ============================================================


-- ---------- PASO 1: REVISAR QUIEN TIENE ACCESO (no cambia nada) ----------
-- Lista todos los usuarios que han entrado alguna vez y a que persona
-- estan asociados.
--   * Rocha y Lalo deben aparecer con su persona. Si alguno sale con persona
--     vacia, asocialo con la linea de abajo (cambiando el correo) ANTES del
--     paso 2, o el paso 2 se detiene para no dejarlo fuera.
--   * Si aparece un correo que no reconoces, es alguien que entro a la app:
--     despues del paso 2 ya no puede ver nada. Puedes borrarlo en
--     Authentication > Users.

select u.email, u.created_at::date as creado, u.last_sign_in_at::date as ultima_entrada, p.nombre as persona
from auth.users u
left join personas p on p.auth_uid = u.id
order by u.created_at;

-- Para asociar un correo a una persona (solo si hace falta):
-- update personas set auth_uid = (select id from auth.users where email = 'CORREO@AQUI.com') where nombre = 'Lalo';


-- ---------- PASO 2: APLICAR (copiar desde aqui hasta el final) ----------

-- verdadero solo para quien tiene una persona activa asociada
create or replace function es_familia() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from personas where auth_uid = auth.uid() and activa)
$$;

do $$
declare
  v_sin_usuario text;
  t             text;
  p             record;
begin
  -- no dejar a nadie de la familia fuera
  select string_agg(nombre, ', ') into v_sin_usuario from personas where activa and auth_uid is null;
  if v_sin_usuario is not null then
    raise exception 'Estas personas no tienen su correo asociado: %. Asocialas (ver paso 1) y vuelve a correr el paso 2.', v_sin_usuario;
  end if;

  -- cada tabla con permisos "familia_*" pasa de "cualquier usuario" a "solo la familia"
  for t in select distinct tablename from pg_policies where schemaname = 'public' and policyname like 'familia_%'
  loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t and policyname like 'familia_%'
    loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('create policy "familia_lee_%1$s" on public.%1$I for select to authenticated using (es_familia())', t);
    execute format('create policy "familia_escribe_%1$s" on public.%1$I for all to authenticated using (es_familia()) with check (es_familia())', t);
  end loop;
end $$;

-- presupuesto: vuelve la opcion "= gasto real" (misma vista que el 06 + el caso REAL)
create or replace view v_presupuesto_mes as
select p.periodo,
       c.nombre as categoria,
       p.tipo,
       p.valor,
       case when p.tipo = 'FIJO' then p.valor
            when p.tipo = 'REAL' then coalesce(g.gastado, 0)
            else round(p.valor * coalesce(r.ingreso_recurrente, 0) / 1000) * 1000 end as tope,
       coalesce(g.gastado, 0) as gastado,
       c.grupo as grupo
from presupuestos p
join categorias c on c.id = p.categoria_id
left join v_resumen_mensual r on r.periodo = p.periodo
left join (
  select categoria_id, periodo_devengado, sum(monto) as gastado
  from v_movimientos where tipo_flujo = 'GASTO' group by 1, 2
) g on g.categoria_id = p.categoria_id and g.periodo_devengado = p.periodo;

-- las vistas respetan la seguridad de quien consulta (antes la saltaban)
do $$
declare v text;
begin
  for v in select viewname from pg_views where schemaname = 'public'
  loop
    execute format('alter view public.%I set (security_invoker = true)', v);
  end loop;
end $$;

-- sin sesion no se lee ni escribe nada
revoke select, insert, update, delete on all tables in schema public from anon;

-- despertador: consulta minima, la unica cosa permitida sin sesion
create or replace function ping() returns int
language sql security definer set search_path = public as $$
  select count(*)::int from categorias
$$;
revoke all on function ping() from public;
grant execute on function ping() to anon, authenticated;

-- revision final: cada tabla con sus permisos
select tablename, string_agg(policyname || ' (' || cmd || ')', ', ' order by policyname) as permisos
from pg_policies where schemaname = 'public'
group by tablename order by tablename;
