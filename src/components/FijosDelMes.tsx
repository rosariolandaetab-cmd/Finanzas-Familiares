"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { etiquetaPeriodo, formatoPesos, hoyISO, periodoActual, sumarMesesAPeriodo } from "@/lib/formato";
import { useCambios } from "@/lib/useCambios";
import type { Cuenta, VMovimiento } from "@/types/database";

// Gastos fijos y deudas que se pagaron el mes pasado y todavia no se anotan
// este mes (arriendo, gastos comunes, cuotas, CAE...). Se confirman con un
// toque, con el monto del mes anterior (editable). "No este mes" los oculta
// solo en este telefono y solo por este mes.

type Pendiente = {
  clave: string;
  anterior: VMovimiento;
};

const CLAVE_OCULTOS = "fijos_ocultos";

function leerOcultos(periodo: string): Set<string> {
  try {
    const datos = JSON.parse(window.localStorage.getItem(CLAVE_OCULTOS) ?? "{}") as Record<string, string[]>;
    return new Set(datos[periodo] ?? []);
  } catch {
    return new Set();
  }
}

function guardarOculto(periodo: string, clave: string) {
  try {
    const datos = JSON.parse(window.localStorage.getItem(CLAVE_OCULTOS) ?? "{}") as Record<string, string[]>;
    // solo se guarda el mes actual: lo de meses pasados ya no sirve
    window.localStorage.setItem(CLAVE_OCULTOS, JSON.stringify({ [periodo]: [...(datos[periodo] ?? []), clave] }));
  } catch {
    // sin almacenamiento local: simplemente no se recuerda
  }
}

const normalizar = (s: string | null) => (s ?? "").trim().toLowerCase();

// fecha sugerida: el mismo dia del mes que el pago anterior, sin pasarse de hoy
function fechaSugerida(fechaAnterior: string): string {
  const hoy = hoyISO();
  const dia = Number(fechaAnterior.slice(8, 10));
  const [anio, mes] = periodoActual().split("-").map(Number);
  const ultimoDia = new Date(anio, mes, 0).getDate();
  const candidata = `${periodoActual()}-${String(Math.min(dia, ultimoDia)).padStart(2, "0")}`;
  return candidata < hoy ? candidata : hoy;
}

export function FijosDelMes({ cuentas, onRegistrado }: { cuentas: Cuenta[]; onRegistrado: (texto: string) => void }) {
  const periodo = periodoActual();
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const [abierto, setAbierto] = useState(false);
  const [montos, setMontos] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const anterior = sumarMesesAPeriodo(periodo, -1);
    const { data } = await supabase
      .from("v_movimientos")
      .select("*")
      .in("periodo_devengado", [anterior, periodo])
      .eq("tipo_flujo", "GASTO")
      .eq("recurrencia", "RECURRENTE")
      .order("fecha_compra");
    const fijos = (data ?? []).filter((m) => m.grupo.startsWith("Fijos") || m.grupo === "Deudas");
    const delMesPasado = fijos.filter((m) => m.periodo_devengado === anterior);
    const yaEsteMes = fijos.filter((m) => m.periodo_devengado === periodo);

    // cada pago del mes pasado se "tacha" con uno de este mes de la misma
    // categoria (primero el de igual comentario, si no cualquiera)
    const restantes = [...yaEsteMes];
    const faltan: Pendiente[] = [];
    for (const m of delMesPasado) {
      let i = restantes.findIndex((x) => x.categoria_id === m.categoria_id && normalizar(x.comentario) === normalizar(m.comentario));
      if (i < 0) i = restantes.findIndex((x) => x.categoria_id === m.categoria_id);
      if (i >= 0) restantes.splice(i, 1);
      else faltan.push({ clave: `${m.categoria_id}|${normalizar(m.comentario)}|${m.id}`, anterior: m });
    }
    const ocultos = leerOcultos(periodo);
    setPendientes(faltan.filter((p) => !ocultos.has(p.clave)));
  }, [periodo]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useCambios(["movimientos"], cargar);

  if (pendientes.length === 0) return null;

  async function registrar(p: Pendiente) {
    const monto = Number(montos[p.clave] ?? p.anterior.monto);
    if (monto <= 0) return;
    setGuardando(p.clave);
    const cuenta = cuentas.find((c) => c.id === p.anterior.cuenta_id) ?? cuentas.find((c) => c.tipo === "CORRIENTE");
    const conTarjeta = cuenta?.tipo === "TARJETA_CREDITO";
    const fecha = fechaSugerida(p.anterior.fecha_compra);
    const { error } = await supabase.rpc("registrar_movimiento", {
      p: {
        id: crypto.randomUUID(),
        fecha_compra: fecha,
        fecha_caja: conTarjeta ? null : fecha,
        categoria_id: p.anterior.categoria_id,
        monto,
        cuenta_id: cuenta?.id ?? p.anterior.cuenta_id,
        estado: conTarjeta ? "PENDIENTE" : "PAGADO",
        comentario: p.anterior.comentario,
        origen: "FIJO_DEL_MES",
        creado_por: null,
      },
    });
    setGuardando(null);
    if (error) {
      onRegistrado(`No se pudo guardar: ${error.message}`);
      return;
    }
    onRegistrado(`${p.anterior.categoria} ${formatoPesos(monto)} registrado ✓`);
    setPendientes((prev) => prev.filter((x) => x.clave !== p.clave));
  }

  function noEsteMes(p: Pendiente) {
    guardarOculto(periodo, p.clave);
    setPendientes((prev) => prev.filter((x) => x.clave !== p.clave));
  }

  const total = pendientes.reduce((a, p) => a + p.anterior.monto, 0);

  return (
    <div className="rounded-2xl bg-white ring-1 ring-sand">
      <button type="button" onClick={() => setAbierto((v) => !v)} className="flex w-full items-center justify-between p-3 text-left">
        <span>
          <span className="block text-sm font-medium text-ink">
            Faltan {pendientes.length} gasto{pendientes.length === 1 ? "" : "s"} fijo{pendientes.length === 1 ? "" : "s"} de{" "}
            {etiquetaPeriodo(periodo).split(" ")[0].toLowerCase()}
          </span>
          <span className="text-xs text-taupe">Como el mes pasado: {formatoPesos(total)}</span>
        </span>
        <span className="text-xs text-clay">{abierto ? "ocultar ▾" : "ver ▸"}</span>
      </button>
      {abierto && (
        <div className="space-y-2 border-t border-sand/60 p-3">
          {pendientes.map((p) => (
            <div key={p.clave} className="rounded-xl bg-cream p-2.5">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-ink">
                  {p.anterior.categoria}
                  {p.anterior.comentario ? <span className="font-normal text-taupe"> · {p.anterior.comentario}</span> : null}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={`$${Number(montos[p.clave] ?? p.anterior.monto).toLocaleString("es-CL")}`}
                  onChange={(e) => setMontos((prev) => ({ ...prev, [p.clave]: e.target.value.replace(/[^0-9]/g, "") }))}
                  className="w-32 rounded-lg border border-sand bg-white px-2 py-1.5 text-sm"
                  aria-label={`Monto de ${p.anterior.categoria}`}
                />
                <button
                  type="button"
                  onClick={() => registrar(p)}
                  disabled={guardando === p.clave}
                  className="flex-1 rounded-lg bg-clay py-1.5 text-sm font-medium text-white disabled:opacity-50"
                >
                  {guardando === p.clave ? "..." : "Registrar"}
                </button>
                <button type="button" onClick={() => noEsteMes(p)} className="px-1 text-xs text-taupe underline">
                  No este mes
                </button>
              </div>
            </div>
          ))}
          <p className="text-[11px] text-taupe/70">
            Son los gastos fijos y deudas que pagaste el mes pasado y todavia no anotas este mes. El monto es el del mes
            pasado: corrigelo si cambio.
          </p>
        </div>
      )}
    </div>
  );
}
