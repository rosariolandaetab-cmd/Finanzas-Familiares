"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { formatoPesos, hoyISO } from "@/lib/formato";
import type { Cuenta, VMovimiento } from "@/types/database";

// Pagar el estado de cuenta de una tarjeta: se eligen las compras que entran en
// el pago (por defecto todas las pendientes) y cuanto se pago. Crea el "Pago
// tarjeta credito" desde la cuenta corriente (no es gasto: el gasto se conto al
// comprar) y marca las compras como pagadas con la fecha del pago.
export function PagarTarjeta({
  tarjeta,
  onCerrar,
  onPagado,
}: {
  tarjeta: Cuenta;
  onCerrar: () => void;
  onPagado: (mensaje: string) => void;
}) {
  const [compras, setCompras] = useState<VMovimiento[]>([]);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [montoTexto, setMontoTexto] = useState("");
  const [fecha, setFecha] = useState(hoyISO());
  const [ajuste, setAjuste] = useState(true);
  const [cargando, setCargando] = useState(true);
  const [pagando, setPagando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from("v_movimientos")
      .select("*")
      .eq("cuenta_id", tarjeta.id)
      .eq("estado", "PENDIENTE")
      .order("fecha_compra")
      .then(({ data }) => {
        const lista = data ?? [];
        setCompras(lista);
        setElegidas(new Set(lista.map((m) => m.id)));
        setMontoTexto(String(lista.reduce((a, m) => a + m.monto, 0)));
        setCargando(false);
      });
  }, [tarjeta.id]);

  const suma = useMemo(() => compras.filter((m) => elegidas.has(m.id)).reduce((a, m) => a + m.monto, 0), [compras, elegidas]);
  const monto = Number(montoTexto || "0");
  const diferencia = monto - suma;

  function alternar(id: string) {
    setElegidas((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function pagar() {
    setPagando(true);
    setError(null);
    const { data, error } = await supabase.rpc("pagar_tarjeta", {
      p_tarjeta: tarjeta.id,
      p_fecha: fecha,
      p_monto: monto,
      p_compras: Array.from(elegidas),
      p_ajuste: diferencia > 0 && ajuste,
    });
    setPagando(false);
    if (error || !data) {
      setError(error?.message ?? "No se pudo registrar el pago.");
      return;
    }
    onPagado(`Pago de ${formatoPesos(monto)} registrado: ${data.compras} compras pagadas ✓`);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" onClick={onCerrar}>
      <div
        className="max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-3xl bg-cream p-4 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <p className="text-base font-semibold text-ink">Pagar {tarjeta.nombre}</p>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="px-2 text-lg text-taupe">
            ✕
          </button>
        </div>

        {cargando ? (
          <p className="py-6 text-center text-sm text-taupe/70">Cargando...</p>
        ) : compras.length === 0 ? (
          <p className="py-6 text-center text-sm text-taupe/70">No hay compras pendientes en esta tarjeta.</p>
        ) : (
          <>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-taupe">
                <span>Compras que entran en este pago</span>
                <button
                  type="button"
                  onClick={() => setElegidas(elegidas.size === compras.length ? new Set() : new Set(compras.map((m) => m.id)))}
                  className="underline"
                >
                  {elegidas.size === compras.length ? "Ninguna" : "Todas"}
                </button>
              </div>
              <div className="max-h-56 space-y-1 overflow-y-auto">
                {compras.map((m) => {
                  const elegida = elegidas.has(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => alternar(m.id)}
                      className={`flex w-full items-center justify-between rounded-xl bg-white px-3 py-2 text-left text-xs ring-1 ${
                        elegida ? "ring-clay" : "opacity-50 ring-sand"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] ${
                            elegida ? "bg-clay text-white" : "bg-cream"
                          }`}
                        >
                          {elegida ? "✓" : ""}
                        </span>
                        <span className="text-ink">
                          {new Date(m.fecha_compra + "T00:00:00").toLocaleDateString("es-CL")} · {m.categoria}
                          {m.comentario ? ` · ${m.comentario}` : ""}
                        </span>
                      </span>
                      <span className="pl-2 font-medium text-ink">{formatoPesos(m.monto)}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-right text-xs text-taupe">
                {elegidas.size} compras · suman <span className="font-semibold text-ink">{formatoPesos(suma)}</span>
              </p>
            </div>

            <label className="block text-xs text-taupe">
              ¿Cuanto pagaste? (lo que dice el estado de cuenta)
              <input
                type="text"
                inputMode="numeric"
                value={montoTexto ? `$${Number(montoTexto).toLocaleString("es-CL")}` : ""}
                onChange={(e) => setMontoTexto(e.target.value.replace(/[^0-9]/g, ""))}
                className="mt-1 w-full rounded-xl border border-sand bg-white px-3 py-3 text-center text-xl font-semibold text-ink"
              />
            </label>
            <label className="block text-xs text-taupe">
              Fecha del pago
              <input
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="mt-1 w-full rounded-xl border border-sand bg-white px-3 py-2 text-sm text-ink"
              />
            </label>

            {diferencia > 0 && (
              <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                <input type="checkbox" checked={ajuste} onChange={(e) => setAjuste(e.target.checked)} className="mt-0.5" />
                <span>
                  Pagaste {formatoPesos(diferencia)} mas que las compras elegidas: hay compras sin registrar. Registrar la
                  diferencia como gasto &quot;Otro (sin identificar)&quot;.
                </span>
              </label>
            )}
            {diferencia < 0 && (
              <p className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
                Las compras elegidas suman {formatoPesos(-diferencia)} mas de lo que pagaste. Deja fuera las que no
                entran en este pago.
              </p>
            )}
            {error && <p className="text-xs text-red-600">{error}</p>}

            <button
              type="button"
              onClick={pagar}
              disabled={pagando || elegidas.size === 0 || monto <= 0 || diferencia < 0}
              className="w-full rounded-2xl bg-clay py-3 text-base font-semibold text-white disabled:opacity-40"
            >
              {pagando ? "Registrando..." : `Registrar pago de ${formatoPesos(monto)}`}
            </button>
            <p className="text-center text-[11px] text-taupe/70">
              Sale de la cuenta corriente como &quot;Pago tarjeta credito&quot;. No suma como gasto: las compras ya se
              contaron cuando se hicieron.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
