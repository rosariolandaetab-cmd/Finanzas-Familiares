"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { formatoPesos, hoyISO } from "@/lib/formato";
import {
  actualizarValorActivo,
  archivarActivo,
  crearActivo,
  agregarSaldoExistente,
  eliminarOperacion,
  obtenerPortafolio,
  registrarRetiroInversion,
  registrarTraspaso,
  TIPOS_ACTIVO,
  type Portafolio,
  type ResumenActivo,
  type ResumenParticipante,
} from "@/lib/inversion";
import { obtenerSaldosFondos } from "@/lib/fondos";
import { EvolucionParticipantesChart, type PuntoParticipantes } from "@/components/EvolucionParticipantesChart";
import type { MovActivoInversion, MovimientoInversion, TipoActivoInversion, TipoMovActivo } from "@/types/database";
import { useCambios } from "@/lib/useCambios";

type Accion = "VALOR" | "TRASPASO" | "RETIRO" | "NUEVO" | "SALDO" | null;

const COLORES_PARTICIPANTE: Record<string, string> = {
  Rocha: "#B5602F",
  Lalo: "#7C8A5E",
  "Bajo Lalo": "#8A7A63",
};

const ETIQUETA_TIPO_MOV: Record<TipoMovActivo, string> = {
  SALDO_INICIAL: "Saldo inicial",
  APORTE: "Aporte",
  RETIRO: "Retiro",
  TRASPASO: "Traspaso",
  VALOR: "Actualizacion de valor",
  REPARTO: "Reparto por dueno",
};

function porcentaje(valor: number | null) {
  if (valor === null) return "—";
  const pct = Math.round(valor * 1000) / 10;
  return `${pct > 0 ? "+" : ""}${pct.toLocaleString("es-CL")}%`;
}

function fechaCorta(fecha: string) {
  return new Date(fecha + "T00:00:00").toLocaleDateString("es-CL");
}

export function InversionTab() {
  const [portafolio, setPortafolio] = useState<Portafolio | null>(null);
  const [historialAnterior, setHistorialAnterior] = useState<MovimientoInversion[]>([]);
  const [nombresParticipantes, setNombresParticipantes] = useState<Map<number, string>>(new Map());
  const [comentariosMov, setComentariosMov] = useState<Map<string, string>>(new Map());
  const [cargando, setCargando] = useState(true);

  const [accion, setAccion] = useState<Accion>(null);
  const [activoId, setActivoId] = useState<number | null>(null);
  const [destinoId, setDestinoId] = useState<number | null>(null);
  const [retiranIds, setRetiranIds] = useState<number[]>([]);
  // monto que se le asigna a cada persona al cargar plata que ya estaba invertida
  const [asignaciones, setAsignaciones] = useState<Record<number, string>>({});
  const [fondos, setFondos] = useState<{ id: number; nombre: string }[]>([]);
  // a donde va un retiro: la cuenta corriente (traspaso), fuera (no llega a
  // ninguna cuenta registrada) o un fondo (su id)
  const [destinoRetiro, setDestinoRetiro] = useState<"CUENTA" | "FUERA" | number>("CUENTA");
  const [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(hoyISO());
  const [comentario, setComentario] = useState("");
  const [nombreNuevo, setNombreNuevo] = useState("");
  const [tipoNuevo, setTipoNuevo] = useState<TipoActivoInversion>("FONDO");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);

  const [operacionAbierta, setOperacionAbierta] = useState<string | null>(null);
  const [duenoAbierto, setDuenoAbierto] = useState<number | null>(null);
  const [verAnterior, setVerAnterior] = useState(false);

  const cargar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    const [p, { data: anterior }, { data: todos }, listaFondos] = await Promise.all([
      obtenerPortafolio(),
      supabase.from("inversion_movimientos").select("*").order("fecha", { ascending: false }).limit(300),
      supabase.from("inversion_participantes").select("*"),
      obtenerSaldosFondos(),
    ]);
    setFondos(listaFondos.map((f) => ({ id: f.id, nombre: f.nombre })));
    setPortafolio(p);
    setHistorialAnterior(anterior ?? []);
    setNombresParticipantes(new Map((todos ?? []).map((x) => [x.id, x.nombre])));
    // el comentario de un aporte hecho desde Registrar queda en el movimiento de la cuenta comun
    const idsMov = Array.from(new Set(p.movs.map((m) => m.movimiento_id).filter((id): id is string => !!id)));
    if (idsMov.length > 0) {
      const { data: movs } = await supabase.from("movimientos").select("id, comentario").in("id", idsMov);
      setComentariosMov(new Map((movs ?? []).filter((m) => m.comentario).map((m) => [m.id, m.comentario as string])));
    }
    setCargando(false);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // lo que cambia el otro telefono aparece solo
  useCambios(["inversion_activo_movs", "inversion_cuotas", "fondos_movimientos"], () => cargar(true));

  const activosVigentes = useMemo(() => (portafolio?.activos ?? []).filter((a) => a.activo), [portafolio]);
  const nombreActivo = useCallback(
    (id: number) => portafolio?.activos.find((a) => a.id === id)?.nombre ?? "?",
    [portafolio]
  );

  const operaciones = useMemo(() => {
    if (!portafolio) return [];
    const porOperacion = new Map<string, MovActivoInversion[]>();
    for (const m of portafolio.movs) {
      if (!porOperacion.has(m.operacion_id)) porOperacion.set(m.operacion_id, []);
      porOperacion.get(m.operacion_id)!.push(m);
    }
    const lista = Array.from(porOperacion.entries()).map(([id, filas]) => {
      const tipo = filas[0].tipo;
      const origen = filas.find((f) => f.monto < 0);
      const destino = filas.find((f) => f.monto > 0);
      const descripcion =
        tipo === "TRASPASO" && origen && destino
          ? `${nombreActivo(origen.activo_id)} → ${nombreActivo(destino.activo_id)}`
          : nombreActivo(filas[0].activo_id);
      const monto = tipo === "TRASPASO" ? Math.abs(filas[0].monto) : filas.reduce((s, f) => s + f.monto, 0);
      const notas = filas
        .flatMap((f) => [f.comentario, f.movimiento_id ? comentariosMov.get(f.movimiento_id) : undefined])
        .filter((c): c is string => !!c);
      const creadoEn = filas.reduce((max, f) => (f.creado_en > max ? f.creado_en : max), "");
      return {
        id,
        tipo,
        fecha: filas[0].fecha,
        descripcion,
        monto,
        comentarios: Array.from(new Set(notas)),
        cuotas: portafolio.cuotas.filter((c) => c.operacion_id === id),
        creadoEn,
      };
    });
    return lista.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadoEn.localeCompare(a.creadoEn));
  }, [portafolio, comentariosMov, nombreActivo]);

  // evolucion del valor de cada persona: sus cuotas x valor cuota de ese dia.
  // Antes del cambio a duenos por inversion, una sola bolsa comun; despues, el
  // valor cuota de cada inversion.
  const evolucion = useMemo(() => {
    if (!portafolio) return [];
    const fechas = Array.from(new Set([...portafolio.movs.map((m) => m.fecha), ...portafolio.cuotas.map((c) => c.fecha)])).sort();
    const valorActivo = new Map<number, number>();
    const cuotasActivo = new Map<number, number>();
    const cuotasComunes = new Map<number, number>();
    const cuotasPorActivo = new Map<string, number>(); // "participante-activo"
    const puntos: PuntoParticipantes[] = [];
    for (const f of fechas) {
      for (const m of portafolio.movs.filter((x) => x.fecha === f)) {
        valorActivo.set(m.activo_id, (valorActivo.get(m.activo_id) ?? 0) + m.monto);
      }
      for (const c of portafolio.cuotas.filter((x) => x.fecha === f)) {
        const n = Number(c.cuotas);
        if (c.activo_id === null) {
          cuotasComunes.set(c.participante_id, (cuotasComunes.get(c.participante_id) ?? 0) + n);
        } else {
          cuotasActivo.set(c.activo_id, (cuotasActivo.get(c.activo_id) ?? 0) + n);
          const clave = `${c.participante_id}-${c.activo_id}`;
          cuotasPorActivo.set(clave, (cuotasPorActivo.get(clave) ?? 0) + n);
        }
      }
      const total = Array.from(valorActivo.values()).reduce((s, n) => s + n, 0);
      const despuesDelCambio = portafolio.desde !== null && f >= portafolio.desde;
      const totalComunes = Array.from(cuotasComunes.values()).reduce((s, n) => s + n, 0);
      const punto: PuntoParticipantes = {
        etiqueta: new Date(f + "T00:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" }),
      };
      for (const p of portafolio.participantes) {
        let valor = 0;
        if (despuesDelCambio) {
          for (const [activo, n] of cuotasActivo) {
            const propias = cuotasPorActivo.get(`${p.id}-${activo}`) ?? 0;
            if (propias !== 0 && n > 0) valor += (propias * (valorActivo.get(activo) ?? 0)) / n;
          }
        } else if (totalComunes > 0) {
          valor = ((cuotasComunes.get(p.id) ?? 0) * total) / totalComunes;
        }
        punto[p.nombre] = Math.round(valor);
      }
      puntos.push(punto);
    }
    return puntos;
  }, [portafolio]);

  function avisar(texto: string, ms = 2500) {
    setMensaje(texto);
    setTimeout(() => setMensaje(null), ms);
  }

  function abrir(a: Accion, activo?: ResumenActivo) {
    setAccion(a);
    setActivoId(activo?.id ?? (activosVigentes.length === 1 ? activosVigentes[0].id : null));
    setDestinoId(null);
    setDestinoRetiro("CUENTA");
    setAsignaciones({});
    // por defecto retiran Rocha y Lalo (Bajo Lalo solo si se elige)
    setRetiranIds(
      (portafolio?.participantes ?? []).filter((p) => p.nombre === "Rocha" || p.nombre === "Lalo").map((p) => p.id)
    );
    setMonto(a === "VALOR" && activo ? String(activo.valor) : "");
    setFecha(hoyISO());
    setComentario("");
    setNombreNuevo("");
    setTipoNuevo("FONDO");
  }

  async function confirmar() {
    const montoNumero = Number(monto || "0");
    const nota = comentario.trim() || null;
    setGuardando(true);
    let error: string | null = null;
    let exito = "";

    if (accion === "NUEVO") {
      ({ error } = await crearActivo(nombreNuevo.trim(), tipoNuevo, nota));
      exito = "Inversion creada ✓";
    } else if (accion === "VALOR" && activoId) {
      const r = await actualizarValorActivo({ activoId, valorNuevo: montoNumero, fecha, comentario: nota });
      error = r.error;
      exito = `${r.diferencia >= 0 ? "Ganancia" : "Perdida"} de ${formatoPesos(Math.abs(r.diferencia))} registrada ✓`;
    } else if (accion === "TRASPASO" && activoId && destinoId) {
      ({ error } = await registrarTraspaso({ origenId: activoId, destinoId, monto: montoNumero, fecha, comentario: nota }));
      exito = "Traspaso registrado ✓";
    } else if (accion === "SALDO" && activoId) {
      ({ error } = await agregarSaldoExistente({
        activoId,
        fecha,
        comentario: nota,
        asignaciones: Object.entries(asignaciones).map(([id, m]) => ({ participanteId: Number(id), monto: Number(m || "0") })),
      }));
      exito = "Saldo agregado ✓";
    } else if (accion === "RETIRO" && activoId) {
      ({ error } = await registrarRetiroInversion({
        activoId,
        monto: montoNumero,
        fecha,
        comentario: nota,
        participantesIds: retiranIds,
        fondoDestinoId: typeof destinoRetiro === "number" ? destinoRetiro : null,
        aCuenta: destinoRetiro === "CUENTA",
      }));
      const fondo = fondos.find((f) => f.id === destinoRetiro);
      exito = fondo
        ? `Retiro pasado a ${fondo.nombre} ✓`
        : destinoRetiro === "CUENTA"
        ? "Retiro a la cuenta corriente registrado ✓"
        : "Retiro registrado ✓";
    }

    setGuardando(false);
    if (error) {
      avisar(error, 3500);
      return;
    }
    avisar(exito);
    setAccion(null);
    cargar();
  }

  async function eliminarActivo(a: ResumenActivo) {
    if (!confirm(`¿Eliminar "${a.nombre}"? Su historial se conserva.`)) return;
    const { error } = await archivarActivo(a);
    if (error) {
      avisar(error, 3500);
      return;
    }
    cargar();
  }

  async function eliminar(operacionId: string) {
    if (!confirm("¿Eliminar esta operacion? Si fue un aporte desde Registrar, tambien se borra ese movimiento de la cuenta.")) return;
    await eliminarOperacion(operacionId);
    avisar("Operacion eliminada ✓");
    cargar();
  }

  if (cargando || !portafolio) {
    return <div className="flex min-h-[40dvh] items-center justify-center text-taupe/70">Cargando...</div>;
  }

  const personas = portafolio.participantes.filter((p) => p.tipo !== "META");
  const metas = portafolio.participantes.filter((p) => p.tipo === "META" && Math.abs(p.valor) >= 1);
  const nombreParticipante = (id: number) => portafolio.participantes.find((p) => p.id === id)?.nombre ?? "?";

  const puedeConfirmar =
    !guardando &&
    (accion === "NUEVO"
      ? !!nombreNuevo.trim()
      : accion === "SALDO"
      ? !!activoId && Object.values(asignaciones).some((m) => Number(m || "0") > 0)
      : !!activoId &&
        monto !== "" &&
        (accion === "VALOR" || Number(monto) > 0) &&
        (accion !== "TRASPASO" || !!destinoId) &&
        (accion !== "RETIRO" || retiranIds.length > 0));

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-ink p-4 text-white">
        <p className="text-xs uppercase tracking-wide text-taupe/50">Total invertido</p>
        <p className="mt-1 text-2xl font-semibold">{formatoPesos(portafolio.total)}</p>
        <p className="mt-1 text-xs text-white/70">
          Ganancia acumulada {formatoPesos(portafolio.gananciaTotal)} ·{" "}
          {porcentaje(portafolio.total - portafolio.gananciaTotal > 0 ? portafolio.gananciaTotal / (portafolio.total - portafolio.gananciaTotal) : null)}
        </p>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-medium text-taupe">¿De quien es?</h2>
        <div className="space-y-2">
          {personas.map((p) => (
            <TarjetaDueno
              key={p.id}
              dueno={p}
              abierta={duenoAbierto === p.id}
              onTocar={() => setDuenoAbierto(duenoAbierto === p.id ? null : p.id)}
              nombreActivo={nombreActivo}
            />
          ))}
        </div>
        {metas.length > 0 && (
          <>
            <h3 className="mb-2 mt-4 text-xs font-medium uppercase tracking-wide text-taupe/70">Metas</h3>
            <div className="space-y-2">
              {metas.map((p) => (
                <TarjetaDueno
                  key={p.id}
                  dueno={p}
                  abierta={duenoAbierto === p.id}
                  onTocar={() => setDuenoAbierto(duenoAbierto === p.id ? null : p.id)}
                  nombreActivo={nombreActivo}
                  esMeta
                />
              ))}
            </div>
          </>
        )}
        <p className="mt-2 text-[11px] text-taupe/70">
          {portafolio.porActivo
            ? "Cada inversion tiene sus duenos: lo que gana una inversion es de sus duenos, segun lo que tiene cada uno en ella. Toca a cada uno para ver donde esta su plata."
            : "Todo es una bolsa comun: a cada uno le toca segun lo que tiene del total."}
        </p>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-medium text-taupe">¿Donde esta?</h2>
        <div className="space-y-2">
          {activosVigentes.length === 0 && (
            <p className="text-sm text-taupe/70">
              Todavia no hay inversiones. Si no has corrido 08_portafolio_inversion.sql en Supabase, correlo primero.
            </p>
          )}
          {activosVigentes.map((a) => (
            <div key={a.id} className="rounded-2xl bg-white p-3 ring-1 ring-sand">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-ink">{a.nombre}</p>
                  <p className="text-[11px] text-taupe/70">
                    {TIPOS_ACTIVO.find((t) => t.valor === a.tipo)?.etiqueta ?? a.tipo} ·{" "}
                    {portafolio.total > 0 ? Math.round((a.valor / portafolio.total) * 100) : 0}% del total
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-base font-semibold text-ink">{formatoPesos(a.valor)}</p>
                  <p className={`text-[11px] ${a.ganancia < 0 ? "text-red-600" : "text-emerald-700"}`}>
                    {porcentaje(a.retorno)} ({formatoPesos(a.ganancia)})
                  </p>
                </div>
              </div>
              {a.duenos.length > 0 && (
                <p className="mt-1 text-[11px] text-taupe">
                  {a.duenos
                    .map((d) => `${nombreParticipante(d.participanteId)} ${Math.round(d.porcentaje * 100)}%`)
                    .join(" · ")}
                </p>
              )}
              <div className="mt-2 flex items-center justify-between text-xs">
                <button type="button" onClick={() => eliminarActivo(a)} className="text-red-600">
                  Eliminar
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => abrir("SALDO", a)}
                    className="rounded-full bg-cream px-2.5 py-1 font-medium text-ink"
                  >
                    + Saldo existente
                  </button>
                  <button
                    type="button"
                    onClick={() => abrir("VALOR", a)}
                    className="rounded-full bg-cream px-2.5 py-1 font-medium text-ink"
                  >
                    Actualizar valor
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => abrir("TRASPASO")}
          className="min-h-11 rounded-2xl bg-white py-3 text-sm font-semibold text-ink ring-1 ring-sand"
        >
          Traspasar
        </button>
        <button
          type="button"
          onClick={() => abrir("RETIRO")}
          className="min-h-11 rounded-2xl bg-orange-600 py-3 text-sm font-semibold text-white"
        >
          Retirar
        </button>
        <button
          type="button"
          onClick={() => abrir("NUEVO")}
          className="min-h-11 rounded-2xl bg-clay py-3 text-sm font-semibold text-white"
        >
          + Nueva
        </button>
      </div>
      <p className="-mt-4 text-xs text-taupe/70">
        Para poner plata, ve a Registrar → Transferencia → Aporte a inversion y elige donde va.
      </p>

      {accion && (
        <div className="space-y-2 rounded-2xl bg-white p-3 ring-2 ring-clay">
          <p className="text-sm font-medium text-ink">
            {accion === "NUEVO"
              ? "Nueva inversion"
              : accion === "VALOR"
              ? "¿Cuanto vale hoy?"
              : accion === "TRASPASO"
              ? "Mover plata entre inversiones"
              : accion === "SALDO"
              ? "Agregar plata que ya estaba invertida"
              : "Retirar de la inversion"}
          </p>

          {accion === "NUEVO" ? (
            <>
              <input
                type="text"
                autoFocus
                placeholder="Nombre (ej: Terreno Pucon, Prestamo a Juan)"
                value={nombreNuevo}
                onChange={(e) => setNombreNuevo(e.target.value)}
                className="w-full rounded-xl border border-sand px-3 py-2 text-sm"
              />
              <div className="flex flex-wrap gap-2">
                {TIPOS_ACTIVO.map((t) => (
                  <button
                    key={t.valor}
                    type="button"
                    onClick={() => setTipoNuevo(t.valor)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                      tipoNuevo === t.valor ? "bg-clay text-white" : "bg-cream text-ink/70"
                    }`}
                  >
                    {t.etiqueta}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-taupe/70">
                Parte en $0. Si es plata que ya tienes invertida en otro lado, despues usa "+ Saldo existente" en esa
                inversion para cargarla y asignarla a quien corresponde.
              </p>
            </>
          ) : (
            <>
              <div>
                {accion === "TRASPASO" && <p className="mb-1 text-xs text-taupe">Desde</p>}
                <div className="flex flex-wrap gap-2">
                  {activosVigentes.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setActivoId(a.id);
                        if (accion === "VALOR") setMonto(String(a.valor));
                      }}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                        activoId === a.id ? "bg-clay text-white" : "bg-cream text-ink/70"
                      }`}
                    >
                      {a.nombre}
                    </button>
                  ))}
                </div>
              </div>
              {accion === "TRASPASO" && (
                <div>
                  <p className="mb-1 text-xs text-taupe">Hacia</p>
                  <div className="flex flex-wrap gap-2">
                    {activosVigentes
                      .filter((a) => a.id !== activoId)
                      .map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setDestinoId(a.id)}
                          className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                            destinoId === a.id ? "bg-clay text-white" : "bg-cream text-ink/70"
                          }`}
                        >
                          {a.nombre}
                        </button>
                      ))}
                  </div>
                </div>
              )}
              {accion === "VALOR" && activoId && (
                <p className="text-[11px] text-taupe/70">
                  Hoy registrado: {formatoPesos(activosVigentes.find((a) => a.id === activoId)?.valor ?? 0)}. Escribe el
                  valor que dice la cartola o tasacion; la diferencia queda como ganancia o perdida.
                </p>
              )}
              {accion === "RETIRO" && (
                <div>
                  <p className="mb-1 text-xs text-taupe">¿De quien sale?</p>
                  <div className="flex flex-wrap gap-2">
                    {portafolio.participantes
                      .filter(
                        (p) =>
                          !portafolio.porActivo ||
                          !activoId ||
                          activosVigentes.find((a) => a.id === activoId)?.duenos.some((d) => d.participanteId === p.id)
                      )
                      .map((p) => {
                      const elegido = retiranIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            setRetiranIds((prev) => (elegido ? prev.filter((id) => id !== p.id) : [...prev, p.id]))
                          }
                          className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                            elegido ? "bg-clay text-white" : "bg-cream text-ink/70"
                          }`}
                        >
                          {p.nombre}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1 text-[11px] text-taupe/70">Si son varios, se reparte segun lo que tiene cada uno.</p>
                  <p className="mb-1 mt-3 text-xs text-taupe">¿A donde va?</p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { valor: "CUENTA" as const, nombre: "A la cuenta corriente" },
                      ...fondos.map((f) => ({ valor: f.id, nombre: `Fondo ${f.nombre}` })),
                      { valor: "FUERA" as const, nombre: "A otro lado" },
                    ].map((d) => (
                      <button
                        key={String(d.valor)}
                        type="button"
                        onClick={() => setDestinoRetiro(d.valor)}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                          destinoRetiro === d.valor ? "bg-clay text-white" : "bg-cream text-ink/70"
                        }`}
                      >
                        {d.nombre}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-taupe/70">
                    {destinoRetiro === "CUENTA"
                      ? "Sube el saldo de la cuenta corriente. Es un traspaso: no cuenta como ingreso del mes."
                      : destinoRetiro === "FUERA"
                      ? "Sale de la inversion pero no llega a ninguna cuenta de la app (por ejemplo, se pago algo directo)."
                      : "Queda como aporte a ese fondo, sin pasar por la cuenta corriente."}{" "}
                    Para moverla a otra inversion usa Traspasar.
                  </p>
                </div>
              )}
              {accion === "SALDO" && (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-taupe/70">
                    No sale de la caja. Escribe cuanto le corresponde a cada uno (puede ser todo para una sola persona).
                  </p>
                  {portafolio.participantes.map((p) => (
                    <label key={p.id} className="flex items-center justify-between gap-2 text-sm text-ink">
                      <span>{p.nombre}</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="$0"
                        value={asignaciones[p.id] ? `$${Number(asignaciones[p.id]).toLocaleString("es-CL")}` : ""}
                        onChange={(e) => setAsignaciones((prev) => ({ ...prev, [p.id]: e.target.value.replace(/[^0-9]/g, "") }))}
                        className="w-40 rounded-xl border border-sand px-3 py-2 text-right text-sm"
                      />
                    </label>
                  ))}
                  <p className="text-right text-xs font-medium text-ink">
                    Total {formatoPesos(Object.values(asignaciones).reduce((a, m) => a + Number(m || "0"), 0))}
                  </p>
                </div>
              )}
              {accion !== "SALDO" && (
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="$0"
                  value={monto}
                  onChange={(e) => setMonto(e.target.value.replace(/[^0-9]/g, ""))}
                  className="w-full rounded-xl border border-sand px-3 py-3 text-center text-2xl font-semibold"
                />
              )}
              <input
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="w-full rounded-xl border border-sand px-3 py-2 text-sm"
              />
            </>
          )}
          <input
            type="text"
            placeholder="Comentario (opcional)"
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            className="w-full rounded-xl border border-sand px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={confirmar}
              disabled={!puedeConfirmar}
              className="flex-1 rounded-xl bg-clay py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {guardando ? "Guardando..." : "Confirmar"}
            </button>
            <button type="button" onClick={() => setAccion(null)} className="rounded-xl bg-cream px-3 py-2 text-sm">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {evolucion.length > 1 && (
        <div>
          <h2 className="mb-2 text-sm font-medium text-taupe">Evolucion por persona</h2>
          <div className="rounded-2xl bg-white p-2 ring-1 ring-sand">
            <EvolucionParticipantesChart
              datos={evolucion}
              series={portafolio.participantes.map((p) => ({ nombre: p.nombre, color: COLORES_PARTICIPANTE[p.nombre] ?? "#8A7A63" }))}
            />
          </div>
        </div>
      )}

      <div>
        <h2 className="mb-2 text-sm font-medium text-taupe">Historial</h2>
        <div className="space-y-1">
          {operaciones.slice(0, 50).map((op) => {
            const abierta = operacionAbierta === op.id;
            return (
              <div key={op.id} className="rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-sand">
                <button type="button" onClick={() => setOperacionAbierta(abierta ? null : op.id)} className="w-full text-left">
                  <div className="flex items-center justify-between">
                    <div className="min-w-0">
                      <span className="font-medium text-ink">{ETIQUETA_TIPO_MOV[op.tipo]}</span>
                      <span className="ml-2 text-xs text-taupe/70">{op.descripcion}</span>
                      <p className={`text-xs text-taupe/70 ${abierta ? "" : "truncate"}`}>
                        {fechaCorta(op.fecha)}
                        {op.comentarios.length > 0 ? ` · ${op.comentarios.join(" · ")}` : ""}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 pl-2 ${
                        op.tipo === "TRASPASO" ? "text-taupe" : op.monto < 0 ? "text-orange-600" : "text-emerald-600"
                      }`}
                    >
                      {formatoPesos(op.monto)}
                    </span>
                  </div>
                </button>
                {abierta && (
                  <div className="mt-2 space-y-1 border-t border-sand/60 pt-2 text-xs text-taupe">
                    {op.cuotas.length === 0 ? (
                      <p>No cambia lo de cada uno: {op.tipo === "VALOR" ? "sube o baja el valor de la cuota" : "solo cambia donde esta la plata"}.</p>
                    ) : (
                      op.cuotas.map((c) => (
                        <div key={c.id} className="flex items-center justify-between">
                          <span>
                            {portafolio.participantes.find((p) => p.id === c.participante_id)?.nombre ?? "?"} ·{" "}
                            {Math.abs(Number(c.cuotas)).toLocaleString("es-CL", { maximumFractionDigits: 1 })} cuotas a{" "}
                            {formatoPesos(Number(c.valor_cuota))}
                          </span>
                          <span>{formatoPesos(c.monto)}</span>
                        </div>
                      ))
                    )}
                    <button type="button" onClick={() => eliminar(op.id)} className="pt-1 text-red-600 underline">
                      Eliminar esta operacion
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {historialAnterior.length > 0 && (
        <div>
          <button type="button" onClick={() => setVerAnterior((v) => !v)} className="text-xs text-taupe/70 underline">
            {verAnterior ? "Ocultar" : "Ver"} historial anterior al portafolio ({historialAnterior.length})
          </button>
          {verAnterior && (
            <div className="mt-2 space-y-1">
              {historialAnterior.map((h) => (
                <div key={h.id} className="flex items-center justify-between rounded-xl bg-white/60 px-3 py-2 text-xs ring-1 ring-sand">
                  <span className="text-taupe">
                    {fechaCorta(h.fecha)} · {nombresParticipantes.get(h.participante_id) ?? "?"} · {h.tipo.toLowerCase()}
                    {h.comentario ? ` · ${h.comentario}` : ""}
                  </span>
                  <span className="text-ink">{formatoPesos(h.monto)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {mensaje && (
        <p className="fixed inset-x-0 bottom-24 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm text-white shadow-lg">
          {mensaje}
        </p>
      )}
    </div>
  );
}

// Un dueno (persona o meta) en "¿De quien es?": al tocarlo muestra en que
// inversiones esta su plata y que parte de cada una le corresponde.
function TarjetaDueno({
  dueno,
  abierta,
  onTocar,
  nombreActivo,
  esMeta,
}: {
  dueno: ResumenParticipante;
  abierta: boolean;
  onTocar: () => void;
  nombreActivo: (id: number) => string;
  esMeta?: boolean;
}) {
  const ganancia = dueno.valor - dueno.aportado;
  return (
    <button type="button" onClick={onTocar} className="w-full rounded-2xl bg-white p-3 text-left ring-1 ring-sand">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-taupe">
            {dueno.nombre}
            {esMeta ? " · meta" : ""} · {Math.round(dueno.porcentaje * 100)}% del total
          </p>
          <p className="mt-0.5 text-lg font-semibold text-ink">{formatoPesos(dueno.valor)}</p>
        </div>
        <div className="text-right text-[11px] text-taupe/70">
          {!esMeta && (
            <>
              <p>Puso {formatoPesos(dueno.aportado)}</p>
              <p className={ganancia < 0 ? "text-red-600" : "text-emerald-700"}>
                {ganancia < 0 ? "Perdio" : "Gano"} {formatoPesos(Math.abs(ganancia))}
              </p>
            </>
          )}
          {dueno.partes.length > 0 && <p className="mt-0.5">{abierta ? "ocultar ▾" : "donde esta ▸"}</p>}
        </div>
      </div>
      {abierta && dueno.partes.length > 0 && (
        <div className="mt-2 space-y-1 border-t border-sand/60 pt-2 text-xs">
          {dueno.partes.map((parte) => (
            <div key={parte.activoId} className="flex items-center justify-between">
              <span className="text-taupe">
                {nombreActivo(parte.activoId)}
                <span className="text-taupe/60"> · {Math.round(parte.porcentaje * 1000) / 10}% de esa inversion</span>
              </span>
              <span className="font-medium text-ink">{formatoPesos(parte.valor)}</span>
            </div>
          ))}
        </div>
      )}
    </button>
  );
}
