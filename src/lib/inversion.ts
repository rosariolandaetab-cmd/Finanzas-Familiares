import { supabase } from "@/lib/supabase/client";
import { sumarMesesAPeriodo } from "@/lib/formato";
import type {
  ActivoInversion,
  CuotaInversion,
  MovActivoInversion,
  ParticipanteInversion,
  TipoActivoInversion,
} from "@/types/database";

// Portafolio de inversion (ver 08_portafolio_inversion.sql).
//
// Donde esta la plata: cada activo (fondo, terreno, prestamo...) tiene
// movimientos cuyo monto cambia su valor. Valor del activo = suma de montos.
//
// De quien es: cada inversion tiene sus propios duenos, con cuotas de esa
// inversion (16_fase3_duenos_por_inversion.sql). Valor cuota de una inversion =
// lo que vale / sus cuotas. Al aportar se compran cuotas, al retirar se venden;
// las ganancias suben el valor de la cuota, asi que se reparten solas entre
// los duenos de ESA inversion. Antes de ese cambio todo era una bolsa comun
// (cuotas sin activo_id): si todavia no se corre el script, se usa ese modelo.

const VALOR_CUOTA_INICIAL = 1000;

export const TIPOS_ACTIVO: { valor: TipoActivoInversion; etiqueta: string }[] = [
  { valor: "FONDO", etiqueta: "Fondo / fondo mutuo" },
  { valor: "DEPOSITO", etiqueta: "Deposito a plazo" },
  { valor: "ACCIONES", etiqueta: "Acciones / ETF" },
  { valor: "TERRENO", etiqueta: "Terreno" },
  { valor: "PROPIEDAD", etiqueta: "Propiedad" },
  { valor: "PRESTAMO", etiqueta: "Prestamo a terceros" },
  { valor: "OTRO", etiqueta: "Otro" },
];

export type DuenoActivo = { participanteId: number; valor: number; porcentaje: number };

export type ResumenActivo = ActivoInversion & {
  valor: number;
  capital: number; // lo puesto neto (aportes + traspasos - retiros)
  ganancia: number; // suma de actualizaciones de valor
  retorno: number | null; // ganancia / capital
  duenos: DuenoActivo[]; // de quien es esta inversion (vacio en el modelo de bolsa comun)
};

export type ParteParticipante = { activoId: number; valor: number; porcentaje: number };

export type ResumenParticipante = ParticipanteInversion & {
  valor: number;
  porcentaje: number; // del total del portafolio
  aportado: number; // aportes - retiros en pesos
  partes: ParteParticipante[]; // donde esta su plata (vacio en el modelo de bolsa comun)
};

export type Portafolio = {
  activos: ResumenActivo[]; // incluye archivados (para el historial)
  movs: MovActivoInversion[];
  cuotas: CuotaInversion[];
  participantes: ResumenParticipante[];
  total: number;
  gananciaTotal: number;
  porActivo: boolean; // true desde el cambio a duenos por inversion
  desde: string | null; // fecha del cambio a duenos por inversion
};

function calcularValorCuota(total: number, cuotasTotales: number) {
  return cuotasTotales > 0 ? total / cuotasTotales : VALOR_CUOTA_INICIAL;
}

export async function obtenerPortafolio(): Promise<Portafolio> {
  const [{ data: activos }, { data: movs }, { data: cuotas }, { data: participantes }] = await Promise.all([
    supabase.from("inversion_activos").select("*").order("id"),
    supabase.from("inversion_activo_movs").select("*").order("fecha", { ascending: false }).order("creado_en", { ascending: false }),
    supabase.from("inversion_cuotas").select("*"),
    supabase.from("inversion_participantes").select("*").eq("activo", true).order("id"),
  ]);

  const listaMovs = movs ?? [];
  const listaCuotas = cuotas ?? [];
  const porActivo = listaCuotas.some((c) => c.activo_id !== null);
  const opsReparto = new Set(listaMovs.filter((m) => m.tipo === "REPARTO").map((m) => m.operacion_id));
  const desde = listaMovs.filter((m) => m.tipo === "REPARTO").map((m) => m.fecha).sort()[0] ?? null;

  // valor y valor cuota de cada inversion
  const valorDe = new Map<number, number>();
  for (const m of listaMovs) valorDe.set(m.activo_id, (valorDe.get(m.activo_id) ?? 0) + m.monto);
  const cuotasDe = new Map<number, number>();
  for (const c of listaCuotas) if (c.activo_id !== null) cuotasDe.set(c.activo_id, (cuotasDe.get(c.activo_id) ?? 0) + Number(c.cuotas));
  const precioDe = (activoId: number) => calcularValorCuota(valorDe.get(activoId) ?? 0, cuotasDe.get(activoId) ?? 0);

  const resumenActivos: ResumenActivo[] = (activos ?? []).map((a) => {
    const propios = listaMovs.filter((m) => m.activo_id === a.id);
    const valor = propios.reduce((s, m) => s + m.monto, 0);
    const ganancia = propios.filter((m) => m.tipo === "VALOR").reduce((s, m) => s + m.monto, 0);
    const capital = valor - ganancia;
    const porDueno = new Map<number, number>();
    for (const c of listaCuotas) {
      if (c.activo_id === a.id) porDueno.set(c.participante_id, (porDueno.get(c.participante_id) ?? 0) + Number(c.cuotas));
    }
    const duenos = Array.from(porDueno.entries())
      .map(([participanteId, n]) => ({ participanteId, valor: Math.round(n * precioDe(a.id)), porcentaje: valor > 0 ? (n * precioDe(a.id)) / valor : 0 }))
      .filter((d) => Math.abs(d.valor) >= 1)
      .sort((x, y) => y.valor - x.valor);
    return { ...a, valor, capital, ganancia, retorno: capital > 0 ? ganancia / capital : null, duenos };
  });

  const total = resumenActivos.reduce((s, a) => s + a.valor, 0);
  // modelo anterior: una sola bolsa comun
  const cuotasComunes = listaCuotas.filter((c) => c.activo_id === null).reduce((s, c) => s + Number(c.cuotas), 0);
  const precioComun = calcularValorCuota(total, cuotasComunes);

  const resumenParticipantes: ResumenParticipante[] = (participantes ?? []).map((p) => {
    const propias = listaCuotas.filter((c) => c.participante_id === p.id);
    const partes: ParteParticipante[] = porActivo
      ? resumenActivos
          .map((a) => {
            const d = a.duenos.find((x) => x.participanteId === p.id);
            return d ? { activoId: a.id, valor: d.valor, porcentaje: d.porcentaje } : null;
          })
          .filter((x): x is ParteParticipante => x !== null)
          .sort((x, y) => y.valor - x.valor)
      : [];
    const valor = porActivo
      ? partes.reduce((s, x) => s + x.valor, 0)
      : Math.round(propias.reduce((s, c) => s + Number(c.cuotas), 0) * precioComun);
    return {
      ...p,
      valor,
      porcentaje: total > 0 ? valor / total : 0,
      // el reparto al cambiar de modelo no es plata nueva: no cuenta como aportado
      aportado: propias.filter((c) => !opsReparto.has(c.operacion_id)).reduce((s, c) => s + c.monto, 0),
      partes,
    };
  });

  return {
    activos: resumenActivos,
    movs: listaMovs,
    cuotas: listaCuotas,
    participantes: resumenParticipantes,
    total,
    gananciaTotal: resumenActivos.reduce((s, a) => s + a.ganancia, 0),
    porActivo,
    desde,
  };
}

// Las operaciones que escriben se hacen con funciones de la base de datos
// (14_fase1_operaciones_completas.sql): cada una se guarda completa o nada.
// Los aportes desde Registrar los hace registrar_movimiento.

function mensaje(error: { message: string } | null): string | null {
  return error ? error.message : null;
}

// Retiro: la plata sale del portafolio (se venden cuotas de quienes retiran,
// segun lo que tiene cada uno) y va a la cuenta corriente (traspaso: sube el
// saldo del banco, no es ingreso), a un fondo, o queda fuera. Para mover plata
// a otra inversion se usa Traspasar.
export async function registrarRetiroInversion({
  activoId,
  monto,
  fecha,
  comentario,
  participantesIds,
  fondoDestinoId,
  aCuenta,
}: {
  activoId: number;
  monto: number;
  fecha: string;
  comentario: string | null;
  participantesIds: number[];
  fondoDestinoId: number | null;
  aCuenta: boolean;
}): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc("retirar_inversion", {
    p_activo: activoId,
    p_monto: monto,
    p_fecha: fecha,
    p_comentario: comentario,
    p_participantes: participantesIds,
    p_fondo_destino: fondoDestinoId,
    p_a_cuenta: aCuenta,
  });
  return { error: mensaje(error) };
}

// Mover plata de una inversion a otra. No cambia el total ni las cuotas.
export async function registrarTraspaso({
  origenId,
  destinoId,
  monto,
  fecha,
  comentario,
}: {
  origenId: number;
  destinoId: number;
  monto: number;
  fecha: string;
  comentario: string | null;
}): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc("traspasar_inversion", {
    p_origen: origenId,
    p_destino: destinoId,
    p_monto: monto,
    p_fecha: fecha,
    p_comentario: comentario,
  });
  return { error: mensaje(error) };
}

// Registra cuanto vale hoy una inversion; la diferencia es la ganancia (o perdida).
export async function actualizarValorActivo({
  activoId,
  valorNuevo,
  fecha,
  comentario,
}: {
  activoId: number;
  valorNuevo: number;
  fecha: string;
  comentario: string | null;
}): Promise<{ error: string | null; diferencia: number }> {
  const { data, error } = await supabase.rpc("actualizar_valor_inversion", {
    p_activo: activoId,
    p_valor_nuevo: valorNuevo,
    p_fecha: fecha,
    p_comentario: comentario,
  });
  return { error: mensaje(error), diferencia: data ?? 0 };
}

export async function crearActivo(nombre: string, tipo: TipoActivoInversion, comentario: string | null) {
  const { error } = await supabase.from("inversion_activos").insert({ nombre, tipo, comentario, activo: true });
  return { error: error ? "No se pudo crear el activo." : null };
}

export async function archivarActivo(activo: ResumenActivo): Promise<{ error: string | null }> {
  if (activo.valor !== 0) {
    return { error: "Este activo todavia tiene valor. Retira o traspasa la plata antes de eliminarlo." };
  }
  await supabase.from("inversion_activos").update({ activo: false }).eq("id", activo.id);
  return { error: null };
}

// Plata que ya estaba invertida en otro lado (no sale de la caja); cada uno
// compra cuotas por el monto que se le asigna.
export async function agregarSaldoExistente({
  activoId,
  fecha,
  comentario,
  asignaciones,
}: {
  activoId: number;
  fecha: string;
  comentario: string | null;
  asignaciones: { participanteId: number; monto: number }[];
}): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc("agregar_saldo_inversion", {
    p_activo: activoId,
    p_fecha: fecha,
    p_comentario: comentario,
    p_asignaciones: asignaciones
      .filter((a) => a.monto > 0)
      .map((a) => ({ participante_id: a.participanteId, monto: a.monto })),
  });
  return { error: mensaje(error) };
}

// Borra una operacion (y, si fue un aporte desde Registrar, su movimiento en la
// caja) y recalcula las cuotas de las operaciones siguientes.
export async function eliminarOperacion(operacionId: string): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc("eliminar_operacion_inversion", { p_op: operacionId });
  return { error: mensaje(error) };
}

export async function aportesInversionPeriodo(periodo: string): Promise<number> {
  const { data } = await supabase
    .from("inversion_activo_movs")
    .select("monto")
    .eq("tipo", "APORTE")
    .gte("fecha", `${periodo}-01`)
    .lt("fecha", `${sumarMesesAPeriodo(periodo, 1)}-01`);
  return (data ?? []).reduce((a, m) => a + m.monto, 0);
}
