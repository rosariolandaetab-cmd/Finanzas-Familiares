# Finanzas Familiares

App para registrar los movimientos de la cuenta familiar. Ver `00_ESPECIFICACION_APP.md` para el
detalle completo.

## Puesta en marcha

1. **Corre `02_actualizacion_inversion.sql` una vez en Supabase (SQL Editor)** si todavia no lo
   corriste: agrupa categorias de gasto, desactiva algunas, agrega la seccion Inversion y marca
   que categorias se pueden presupuestar. No borra ni modifica movimientos existentes.
2. **Corre `07_fondos_dinamicos_y_arrastre.sql` una vez en Supabase** (requiere el 06): permite
   crear y eliminar fondos desde la app, y guarda desde que mes el saldo de cada mes pasa al
   siguiente (por defecto septiembre 2026 partiendo en $0; se ajusta en la pestana Mes).
3. **Corre `08_portafolio_inversion.sql`** (requiere el 07): convierte la inversion en un portafolio
   de activos con cuotas para Rocha y Lalo, y pasa "Bajo Lalo" a Fondos.
4. **Corre `09_cuentas_personales.sql`** (Rocha tiene que haber entrado a la app antes): crea las
   cuentas personales de Rocha, visibles solo para ella.
5. **Corre `10_correccion_terreno_y_bajo_lalo.sql`**: pasa el retiro de 30M al terreno de Puerto
   Varas y devuelve "Bajo Lalo" a la inversion.
6. **Corre `13_seguridad_y_presupuesto.sql`** (paso 1 revisar, paso 2 aplicar): solo Rocha y Lalo
   acceden a los datos, y vuelve la opcion de presupuesto "= gasto real".
7. **Corre `14_fase1_operaciones_completas.sql`**: las operaciones de varios pasos se guardan completas
   o nada (funciones de la base de datos), pagar tarjeta, registro de cambios y sincronizacion entre
   telefonos.
8. **Corre `15_fase2_saldo_real.sql`**: saldo real de la cuenta corriente, cuadrado con el banco
   (reemplaza el "saldo que pasa al mes siguiente"), y retiros de inversion hacia la cuenta corriente.
9. **Corre `16_fase3_duenos_por_inversion.sql`** (una vez): corrige los movimientos de inversion del
   09-11 y la diferencia del Fondo banco, y pasa de bolsa comun a duenos por inversion conservando
   los totales de cada uno. Bajo Lalo pasa a ser una meta.
10. Copia `.env.example` a `.env.local` y completa las credenciales de tu proyecto Supabase
   (`NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`). No subas `.env.local` al repositorio.
11. Instala dependencias: `npm install`
12. Levanta el servidor de desarrollo: `npm run dev`
13. Abre `http://localhost:3000`

La base de datos (esquema, categorias y movimientos) ya existe en Supabase — este proyecto solo la
lee y escribe. Los cambios de estructura (como `02_actualizacion_inversion.sql`) se entregan como
script para correr manualmente, nunca se ejecutan automaticamente desde la app.

## Estado actual

Las 6 pantallas principales estan implementadas: Registrar, Mes, Presupuesto, Historial, Analisis
e Inversion, con navegacion inferior entre ellas.

**Inversion** (desde el script 16) tiene duenos por inversion: cada activo tiene sus cuotas y sus
ganancias son solo de sus duenos; "¿De quien es?" muestra donde esta la plata de cada uno. Antes era
un portafolio de activos (fondo del banco, terreno, prestamo, deposito...), todo como
una bolsa comun de Rocha y Lalo llevada con cuotas (como un fondo mutuo):
- Aportes (Registrar → Transferencia → Aporte a inversion → elegir activo): compran cuotas segun
  los sueldos del mes.
- Actualizar valor: registra lo que dice la cartola o tasacion; la diferencia es ganancia o
  perdida y sube o baja el valor de la cuota.
- Traspasos entre activos: no cambian el total ni las cuotas.
- Retiros: la plata sale del portafolio (se venden cuotas de quienes retiran) pero NO entra a la
  caja del mes. Si se usa en la caja, se anota aparte como ingreso en Registrar.
- "Bajo Lalo" es un bolsillo dentro del portafolio: tiene sus cuotas y gana igual que el resto.

**Fondos** (Vacaciones, Casa, Bajo Lalo...) se crean y eliminan desde la app.

**Cuentas personales** (menu → seccion con el nombre de la persona): Registrar, Mes e Historial
simples, visibles solo para su dueña. La asignacion personal registrada en la cuenta familiar
aparece sola como ingreso.

Automatizaciones (gastos fijos recurrentes, alertas de presupuesto, recordatorio de tarjeta,
importar cartola, lectura de correos del banco) y el cierre de ciclos de tarjeta quedan para
entregas futuras.
