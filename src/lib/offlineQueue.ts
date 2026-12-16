import { supabase } from "@/lib/supabase/client";
import type { MovimientoInsert, RegistroMovimiento } from "@/types/database";

// Movimientos que no se pudieron enviar por falta de señal. Se guardan con su
// id, asi un reintento nunca los duplica (registrar_movimiento lo ignora si ya
// existe) y se envian con todo su efecto (aporte a inversion o fondo).
const KEY = "movimientos_pendientes_sync";

function leerCola(): RegistroMovimiento[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    // los encolados con la version anterior no traian id
    const cola = raw ? (JSON.parse(raw) as (MovimientoInsert & Partial<RegistroMovimiento>)[]) : [];
    return cola.map((m) => ({ ...m, id: m.id ?? crypto.randomUUID() }));
  } catch {
    return [];
  }
}

function guardarCola(cola: RegistroMovimiento[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(cola));
  } catch {
    // sin almacenamiento local no hay cola: se pierde solo lo que no tenia señal
  }
}

export function encolarMovimiento(mov: RegistroMovimiento) {
  const cola = leerCola();
  cola.push(mov);
  guardarCola(cola);
}

export function cantidadPendiente(): number {
  return leerCola().length;
}

export async function sincronizarPendientes(): Promise<{ enviados: number; quedan: number }> {
  const cola = leerCola();
  if (cola.length === 0) return { enviados: 0, quedan: 0 };

  const restantes: RegistroMovimiento[] = [];
  let enviados = 0;

  for (const mov of cola) {
    const { error } = await supabase.rpc("registrar_movimiento", { p: mov });
    if (error) {
      restantes.push(mov);
    } else {
      enviados++;
    }
  }

  guardarCola(restantes);
  return { enviados, quedan: restantes.length };
}
