import { supabase } from "@/lib/supabase/client";
import { sumarMesesAPeriodo } from "@/lib/formato";
import type { VFondoSaldo } from "@/types/database";

export async function obtenerSaldosFondos(): Promise<VFondoSaldo[]> {
  const { data } = await supabase.from("v_fondos_saldos").select("*").order("id");
  return data ?? [];
}

// Retiro de un fondo hacia la caja: crea el "Retiro de fondo" en la cuenta
// corriente y el retiro en el fondo, en un solo paso.
export async function registrarRetiroFondo({
  fondoId,
  monto,
  fecha,
  comentario,
}: {
  fondoId: number;
  monto: number;
  fecha: string;
  comentario: string | null;
}): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc("retirar_fondo", {
    p_fondo: fondoId,
    p_monto: monto,
    p_fecha: fecha,
    p_comentario: comentario,
  });
  return { error: error ? error.message : null };
}

export async function actualizarSaldoInicialFondo(fondoId: number, saldoInicial: number) {
  await supabase.from("fondos").update({ saldo_inicial: saldoInicial }).eq("id", fondoId);
}

// Crea el fondo y su categoria de Transferencia (grupo "Fondos"), para que
// aparezca en Registrar como destino de aportes.
export async function crearFondo(nombre: string): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc("crear_fondo", { p_nombre: nombre });
  return { error: error ? error.message : null };
}

// No se borra: se desactiva el fondo y su categoria, asi el historial queda
// intacto. Solo se permite con saldo en cero.
export async function eliminarFondo(fondo: VFondoSaldo): Promise<{ error: string | null }> {
  if (fondo.saldo_actual !== 0) {
    return { error: "Este fondo todavia tiene saldo. Retiralo o ajusta el saldo antes de eliminarlo." };
  }
  const { data } = await supabase.from("fondos").select("categoria_id").eq("id", fondo.id).maybeSingle();
  await supabase.from("fondos").update({ activo: false }).eq("id", fondo.id);
  if (data?.categoria_id) {
    await supabase.from("categorias").update({ activa: false }).eq("id", data.categoria_id);
  }
  return { error: null };
}

// solo los aportes que salieron de la caja (los que vienen de la inversion
// no son ahorro nuevo del mes)
export async function aportesFondosPeriodo(periodo: string): Promise<number> {
  const { data } = await supabase
    .from("fondos_movimientos")
    .select("monto")
    .eq("tipo", "APORTE")
    .not("movimiento_id", "is", null)
    .gte("fecha", `${periodo}-01`)
    .lt("fecha", `${sumarMesesAPeriodo(periodo, 1)}-01`);
  return (data ?? []).reduce((a, m) => a + m.monto, 0);
}
