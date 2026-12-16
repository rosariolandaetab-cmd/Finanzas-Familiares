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
// De quien es: todo el portafolio es una bolsa comun repartida en cuotas.
// Valor cuota = valor total del portafolio / cuotas totales. Al aportar se
// compran cuotas al valor del dia, al retirar se venden. Las ganancias
// (actualizar valor) no cambian las cuotas, solo suben su valor, asi que el
// reparto entre Rocha y Lalo siempre cuadra solo.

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

export type ResumenActivo = ActivoInversion & {
  valor: number;
  capital: number; // lo puesto neto (aportes + traspasos - retiros)
  ganancia: number; // suma de actualizaciones de valor
  retorno: number | null; // ganancia / capital
};

export type ResumenParticipante = ParticipanteInversion & {
  cuotas: number;
  valor: number;
  porcentaje: number;
  aportado: number; // aportes - retiros en pesos
};

export type Portafolio = {
  activos: ResumenActivo[]; // incluye archivados (para el historial)
  movs: MovActivoInversion[];
  cuotas: CuotaInversion[];
  participantes: ResumenParticipante[];
  total: number;
  gananciaTotal: number;
  valorCuota: number;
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
  const resumenActivos: ResumenActivo[] = (activos ?? []).map((a) => {
    const propios = listaMovs.filter((m) => m.activo_id === a.id);
    const valor = propios.reduce((s, m) => s + m.monto, 0);
    const ganancia = propios.filter((m) => m.tipo === "VALOR").reduce((s, m) => s + m.monto, 0);
    const capital = valor - ganancia;
    return { ...a, valor, capital, ganancia, retorno: capital > 0 ? ganancia / capital : null };
  });

  const total = resumenActivos.reduce((s, a) => s + a.valor, 0);
  const listaCuotas = cuotas ?? [];
  const cuotasTotales = listaCuotas.reduce((s, c) => s + Number(c.cuotas), 0);
  const valorCuota = calcularValorCuota(total, cuotasTotales);

  const resumenParticipantes: ResumenParticipante[] = (participantes ?? []).map((p) => {
    const propias = listaCuotas.filter((c) => c.participante_id === p.id);
    const nCuotas = propias.reduce((s, c) => s + Number(c.cuotas), 0);
    return {
      ...p,
      cuotas: nCuotas,
      valor: Math.round(nCuotas * valorCuota),
      porcentaje: cuotasTotales > 0 ? nCuotas / cuotasTotales : 0,
      aportado: propias.reduce((s, c) => s + c.monto, 0),
    };
  });

  return {
    activos: resumenActivos,
    movs: listaMovs,
    cuotas: listaCuotas,
    participantes: resumenParticipantes,
    total,
    gananciaTotal: resumenActivos.reduce((s, a) => s + a.ganancia, 0),
    valorCuota,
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
