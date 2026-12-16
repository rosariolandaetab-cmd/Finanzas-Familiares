"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { etiquetaPeriodo, formatoPesos, hoyISO } from "@/lib/formato";
import { obtenerSaldosFondos } from "@/lib/fondos";
import { obtenerPortafolio } from "@/lib/inversion";
import { useCambios } from "@/lib/useCambios";
import type { VCajaMovimiento, VSaldoCuenta } from "@/types/database";

// Cuanta plata hay de verdad: el saldo de la cuenta corriente (cuadrado con el
// banco, ver 15_fase2_saldo_real.sql) menos lo que se debe de tarjeta, y lo que
// entro y salio de la cuenta en el mes.
export function PlataHoy({ periodo, deudaTarjeta }: { periodo: string; deudaTarjeta: number }) {
  const [cuenta, setCuenta] = useState<VSaldoCuenta | null>(null);
  const [cajaMes, setCajaMes] = useState<VCajaMovimiento[]>([]);
  const [totalFondos, setTotalFondos] = useState(0);
  const [totalInversion, setTotalInversion] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [sinScript, setSinScript] = useState(false);
  const [cuadrando, setCuadrando] = useState(false);

  const cargar = useCallback(async () => {
    const { data: saldos, error } = await supabase.from("v_saldo_cuentas").select("*").eq("tipo", "CORRIENTE");
    if (error) {
      setSinScript(true);
      setCargando(false);
      return;
    }
    const corriente = (saldos ?? [])[0] ?? null;
    const [{ data: caja }, fondos, portafolio] = await Promise.all([
      corriente
        ? supabase.from("v_caja_movimientos").select("*").eq("cuenta_id", corriente.id).eq("periodo_caja", periodo)
        : Promise.resolve({ data: [] as VCajaMovimiento[] }),
      obtenerSaldosFondos(),
      obtenerPortafolio(),
    ]);
    setCuenta(corriente);
    setCajaMes(caja ?? []);
    setTotalFondos(fondos.reduce((a, f) => a + Math.max(0, f.saldo_actual), 0));
    setTotalInversion(portafolio.total);
    setCargando(false);
  }, [periodo]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useCambios(["movimientos", "fondos_movimientos", "inversion_activo_movs"], cargar);

  if (cargando) return null;

  if (sinScript) {
    return (
      <p className="rounded-2xl bg-amber-50 p-3 text-xs text-amber-800">
        Para ver el saldo real de la cuenta, corre el script 15_fase2_saldo_real.sql en Supabase.
      </p>
    );
  }

  if (!cuenta) return null;

  // sumas del mes por tipo, segun lo que entro o salio de la cuenta corriente
  const suma = (filtro: (m: VCajaMovimiento) => boolean) => cajaMes.filter(filtro).reduce((a, m) => a + m.monto_caja, 0);
  const esAhorro = (m: VCajaMovimiento) => m.grupo === "Fondos" || ["TR-01", "TR-02", "TR-06"].includes(m.codigo);
  const ingresos = suma((m) => m.tipo_flujo === "INGRESO");
  const gastos = -suma((m) => m.tipo_flujo === "GASTO");
  const pagoTarjeta = -suma((m) => m.codigo === "TR-03");
  const ahorroNeto = -suma(esAhorro); // + = se guardo, - = se saco de inversiones/fondos
  const otros = suma((m) => m.tipo_flujo === "TRANSFERENCIA" && m.codigo !== "TR-03" && !esAhorro(m));
  const neto = cajaMes.reduce((a, m) => a + m.monto_caja, 0);

  return (
    <div className="space-y-3">
      {cuenta.saldo_actual === null ? (
        <div className="space-y-2 rounded-2xl bg-white p-4 ring-2 ring-clay">
          <p className="text-sm font-semibold text-ink">¿Cuanta plata tienes hoy en la cuenta corriente?</p>
          <p className="text-xs text-taupe">
            Escribe el saldo que muestra tu banco hoy. Desde ahi la app lleva el saldo real con todo lo que anotes, y
            puedes cuadrarlo con el banco cuando quieras.
          </p>
          <button
            type="button"
            onClick={() => setCuadrando(true)}
            className="w-full rounded-xl bg-clay py-2.5 text-sm font-semibold text-white"
          >
            Ingresar saldo del banco
          </button>
        </div>
      ) : (
        <div className="rounded-2xl bg-white p-4 ring-1 ring-sand">
          <p className="text-xs uppercase tracking-wide text-taupe/70">Tu plata hoy</p>
          <div className="mt-2 space-y-1.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-taupe">Cuenta corriente</span>
              <span className={`font-semibold ${cuenta.saldo_actual < 0 ? "text-red-600" : "text-ink"}`}>
                {formatoPesos(cuenta.saldo_actual)}
              </span>
            </div>
            {deudaTarjeta > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-taupe">Deuda de tarjeta</span>
                <span className="text-ink">−{formatoPesos(deudaTarjeta)}</span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-sand/60 pt-1.5">
              <span className="font-medium text-ink">Disponible real</span>
              <span
                className={`text-lg font-semibold ${
                  cuenta.saldo_actual - deudaTarjeta < 0 ? "text-red-600" : "text-emerald-700"
                }`}
              >
                {formatoPesos(cuenta.saldo_actual - deudaTarjeta)}
              </span>
            </div>
            <Link href="/inversion" className="flex items-center justify-between text-xs text-taupe/80">
              <span>Ademas: fondos {formatoPesos(totalFondos)} · inversiones {formatoPesos(totalInversion)}</span>
              <span>›</span>
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setCuadrando(true)}
            className="mt-3 w-full rounded-xl bg-cream py-2 text-xs font-medium text-ink"
          >
            Cuadrar con el banco · ultima vez {new Date(cuenta.saldo_fecha + "T00:00:00").toLocaleDateString("es-CL")}
          </button>
        </div>
      )}

      {cuenta.saldo_actual !== null && cajaMes.length > 0 && (
        <div className="rounded-2xl bg-white p-4 text-sm ring-1 ring-sand">
          <p className="text-xs uppercase tracking-wide text-taupe/70">La cuenta en {etiquetaPeriodo(periodo)}</p>
          <div className="mt-2 space-y-1">
            <FilaCaja etiqueta="Ingresos" monto={ingresos} />
            <FilaCaja etiqueta="Gastos pagados desde la cuenta" monto={-gastos} />
            <FilaCaja etiqueta="Pago de tarjeta" monto={-pagoTarjeta} />
            <FilaCaja
              etiqueta={ahorroNeto >= 0 ? "Guardado en fondos e inversiones" : "Traido de fondos e inversiones"}
              monto={-ahorroNeto}
            />
            <FilaCaja etiqueta="Otros traspasos y ajustes" monto={otros} />
            <div className="flex items-center justify-between border-t border-sand/60 pt-1">
              <span className="font-medium text-ink">La cuenta {neto >= 0 ? "subio" : "bajo"}</span>
              <span className={`font-semibold ${neto < 0 ? "text-orange-600" : "text-emerald-700"}`}>
                {formatoPesos(neto)}
              </span>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-taupe/70">
            Por fecha en que la plata entro o salio del banco (las compras con tarjeta cuentan cuando se paga la tarjeta).
          </p>
        </div>
      )}

      {cuadrando && (
        <CuadrarBanco
          cuenta={cuenta}
          onCerrar={() => setCuadrando(false)}
          onListo={() => {
            setCuadrando(false);
            cargar();
          }}
        />
      )}
    </div>
  );
}

function FilaCaja({ etiqueta, monto }: { etiqueta: string; monto: number }) {
  if (monto === 0) return null;
  return (
    <div className="flex items-center justify-between">
      <span className="text-taupe">{etiqueta}</span>
      <span className={monto < 0 ? "text-orange-600" : "text-emerald-700"}>
        {monto > 0 ? "+" : ""}
        {formatoPesos(monto)}
      </span>
    </div>
  );
}

function CuadrarBanco({
  cuenta,
  onCerrar,
  onListo,
}: {
  cuenta: VSaldoCuenta;
  onCerrar: () => void;
  onListo: () => void;
}) {
  const primeraVez = cuenta.saldo_actual === null;
  const [texto, setTexto] = useState("");
  const [negativo, setNegativo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<string | null>(null);

  const saldoBanco = (negativo ? -1 : 1) * Number(texto || "0");
  const diferencia = primeraVez || texto === "" ? 0 : saldoBanco - (cuenta.saldo_actual ?? 0);

  async function cuadrar(tipo: "INICIAL" | "GASTO" | "AJUSTE") {
    setGuardando(true);
    setError(null);
    const { error } = await supabase.rpc("cuadrar_cuenta", {
      p_cuenta: cuenta.id,
      p_saldo_real: saldoBanco,
      p_fecha: hoyISO(),
      p_tipo: tipo,
    });
    setGuardando(false);
    if (error) {
      setError(error.message);
      return;
    }
    setResultado(
      tipo === "INICIAL"
        ? "Listo: la app parte desde este saldo ✓"
        : tipo === "GASTO"
        ? `Registrado un gasto sin anotar de ${formatoPesos(-diferencia)} ✓`
        : `Registrado un ajuste de ${formatoPesos(diferencia)} ✓`
    );
    setTimeout(onListo, 1500);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" onClick={onCerrar}>
      <div className="w-full max-w-md space-y-3 rounded-t-3xl bg-cream p-4 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <p className="text-base font-semibold text-ink">{primeraVez ? "Saldo del banco" : "Cuadrar con el banco"}</p>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="px-2 text-lg text-taupe">
            ✕
          </button>
        </div>

        {resultado ? (
          <p className="py-6 text-center text-sm font-medium text-emerald-700">{resultado}</p>
        ) : (
          <>
            <label className="block text-xs text-taupe">
              ¿Cuanto dice tu banco HOY en la cuenta corriente?
              <div className="mt-1 flex gap-2">
                <button
                  type="button"
                  onClick={() => setNegativo((v) => !v)}
                  className={`rounded-xl px-3 text-lg font-semibold ${negativo ? "bg-red-100 text-red-700" : "bg-white text-taupe"}`}
                  aria-label="Cambiar signo"
                >
                  {negativo ? "−" : "+"}
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  autoFocus
                  placeholder="$0"
                  value={texto ? `$${Number(texto).toLocaleString("es-CL")}` : ""}
                  onChange={(e) => setTexto(e.target.value.replace(/[^0-9]/g, ""))}
                  className="w-full rounded-xl border border-sand bg-white px-3 py-3 text-center text-xl font-semibold text-ink"
                />
              </div>
            </label>

            {primeraVez ? (
              <button
                type="button"
                onClick={() => cuadrar("INICIAL")}
                disabled={guardando || texto === ""}
                className="w-full rounded-2xl bg-clay py-3 font-semibold text-white disabled:opacity-40"
              >
                Partir con este saldo
              </button>
            ) : (
              texto !== "" && (
                <div className="space-y-2">
                  <div className="rounded-xl bg-white p-3 text-sm">
                    <div className="flex justify-between">
                      <span className="text-taupe">Segun la app</span>
                      <span>{formatoPesos(cuenta.saldo_actual ?? 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-taupe">Segun el banco</span>
                      <span>{formatoPesos(saldoBanco)}</span>
                    </div>
                    <div className="mt-1 flex justify-between border-t border-sand/60 pt-1 font-semibold">
                      <span>Diferencia</span>
                      <span className={diferencia === 0 ? "text-emerald-700" : "text-orange-600"}>{formatoPesos(diferencia)}</span>
                    </div>
                  </div>

                  {diferencia === 0 ? (
                    <p className="text-center text-sm font-medium text-emerald-700">Todo cuadra ✓</p>
                  ) : (
                    <>
                      <p className="text-xs text-taupe">
                        {diferencia < 0
                          ? "El banco tiene menos: probablemente hay gastos sin anotar. Si te acuerdas, anotalos en Registrar y vuelve a cuadrar; si no, registra la diferencia:"
                          : "El banco tiene mas: probablemente falta anotar un ingreso. Si sabes cual, anotalo en Registrar y vuelve a cuadrar; si no, registra la diferencia como ajuste:"}
                      </p>
                      {diferencia < 0 && (
                        <button
                          type="button"
                          onClick={() => cuadrar("GASTO")}
                          disabled={guardando}
                          className="w-full rounded-2xl bg-clay py-2.5 text-sm font-semibold text-white disabled:opacity-40"
                        >
                          Fue un gasto que no anote ({formatoPesos(-diferencia)})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => cuadrar("AJUSTE")}
                        disabled={guardando}
                        className="w-full rounded-2xl bg-white py-2.5 text-sm font-semibold text-ink ring-1 ring-sand disabled:opacity-40"
                      >
                        Registrar como ajuste (no es gasto ni ingreso)
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm("¿Partir de cero con este saldo? No registra la diferencia como movimiento.")) cuadrar("INICIAL");
                    }}
                    disabled={guardando}
                    className="w-full text-center text-[11px] text-taupe/70 underline"
                  >
                    Partir de cero con este saldo
                  </button>
                </div>
              )
            )}
            {error && <p className="text-xs text-red-600">{error}</p>}
          </>
        )}
      </div>
    </div>
  );
}
