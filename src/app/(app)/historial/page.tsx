"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { formatoPesos, periodoActual } from "@/lib/formato";
import { SelectorPeriodo } from "@/components/SelectorPeriodo";
import { PagarTarjeta } from "@/components/PagarTarjeta";
import { useCambios } from "@/lib/useCambios";
import { cargarCatalogoPersonal, etiquetaCuentaPersonal, moverMovimientoAPersonal } from "@/lib/personal";
import type { CategoriaPersonal, CuentaPersonal } from "@/types/database";
import type { Auditoria, Categoria, Cuenta, EstadoMov, Persona, TipoFlujo, VMovimiento } from "@/types/database";

const TIPOS: { valor: TipoFlujo; etiqueta: string }[] = [
  { valor: "GASTO", etiqueta: "Gasto" },
  { valor: "INGRESO", etiqueta: "Ingreso" },
  { valor: "TRANSFERENCIA", etiqueta: "Transferencia" },
];

function etiquetaCuenta(c: Cuenta) {
  if (c.tipo === "TARJETA_CREDITO") return `${c.banco ?? c.nombre} •${c.ultimos4 ?? ""}`;
  return c.nombre;
}

export default function HistorialPage() {
  // useSearchParams necesita un Suspense alrededor para poder compilar la pagina
  return (
    <Suspense fallback={<p className="py-8 text-center text-taupe/70">Cargando...</p>}>
      <Historial />
    </Suspense>
  );
}

function Historial() {
  // se puede abrir ya filtrado, por ejemplo desde la deuda de tarjeta en Mes:
  // /historial?estado=PENDIENTE&cuenta=2 (pendientes se ven de todos los meses)
  const params = useSearchParams();
  const estadoInicial = params.get("estado") === "PENDIENTE" || params.get("estado") === "PAGADO" ? (params.get("estado") as EstadoMov) : "";
  const cuentaInicial = params.get("cuenta") ? Number(params.get("cuenta")) : "";

  const [todosLosMeses, setTodosLosMeses] = useState(estadoInicial === "PENDIENTE");
  const [periodo, setPeriodo] = useState(periodoActual());
  const [tipoFlujo, setTipoFlujo] = useState<TipoFlujo | "">("");
  const [categoriaId, setCategoriaId] = useState<number | "">("");
  const [personaId, setPersonaId] = useState<number | "">("");
  const [estado, setEstado] = useState<EstadoMov | "">(estadoInicial);
  const [cuentaFiltro, setCuentaFiltro] = useState<number | "">(cuentaInicial);

  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  // vacio para quien no tiene cuentas personales (la seguridad de Supabase no le devuelve nada)
  const [catalogoPersonal, setCatalogoPersonal] = useState<{ cuentas: CuentaPersonal[]; categorias: CategoriaPersonal[] }>({
    cuentas: [],
    categorias: [],
  });
  const [movimientos, setMovimientos] = useState<VMovimiento[]>([]);
  const [cargando, setCargando] = useState(true);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [pagando, setPagando] = useState<Cuenta | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);

  useEffect(() => {
    // sin filtrar por activa: en el historial hay movimientos viejos con
    // categorias que ya no se pueden elegir en Registrar, pero deben poder
    // seguir viendose y editandose aqui.
    supabase
      .from("categorias")
      .select("*")
      .order("orden")
      .then(({ data }) => setCategorias(data ?? []));
    supabase
      .from("personas")
      .select("*")
      .eq("activa", true)
      .then(({ data }) => setPersonas(data ?? []));
    supabase
      .from("cuentas")
      .select("*")
      .eq("activa", true)
      .then(({ data }) => setCuentas(data ?? []));
    cargarCatalogoPersonal().then(setCatalogoPersonal);
  }, []);

  const cargarMovimientos = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    let query = supabase.from("v_movimientos").select("*").order("fecha_compra", { ascending: false });
    if (!todosLosMeses) query = query.eq("periodo_devengado", periodo);
    if (tipoFlujo !== "") query = query.eq("tipo_flujo", tipoFlujo);
    if (categoriaId !== "") query = query.eq("categoria_id", categoriaId);
    if (personaId !== "") query = query.eq("persona_id", personaId);
    if (estado !== "") query = query.eq("estado", estado);
    if (cuentaFiltro !== "") query = query.eq("cuenta_id", cuentaFiltro);
    const { data } = await query.limit(200);
    setMovimientos(data ?? []);
    setCargando(false);
  }, [todosLosMeses, periodo, tipoFlujo, categoriaId, personaId, estado, cuentaFiltro]);

  const hayFiltros = tipoFlujo !== "" || categoriaId !== "" || personaId !== "" || estado !== "" || cuentaFiltro !== "";
  const totalFiltrado = movimientos.reduce((a, m) => a + m.monto, 0);

  useEffect(() => {
    cargarMovimientos();
  }, [cargarMovimientos]);

  // lo que anota el otro telefono aparece solo
  useCambios(["movimientos"], () => cargarMovimientos(true));

  function avisar(texto: string, ms = 2500) {
    setMensaje(texto);
    setTimeout(() => setMensaje(null), ms);
  }

  // borra el movimiento junto con lo que cuelga de el (aporte a un fondo o a
  // la inversion); si es un pago de tarjeta, las compras vuelven a pendientes
  async function borrar(m: VMovimiento) {
    const esPagoTarjeta = categorias.find((c) => c.id === m.categoria_id)?.codigo === "TR-03";
    const pregunta = esPagoTarjeta
      ? "¿Deshacer este pago de tarjeta? Las compras que pagaba vuelven a quedar pendientes."
      : "¿Borrar este movimiento? No se puede deshacer.";
    if (!confirm(pregunta)) return;
    const { error } = await supabase.rpc("eliminar_movimiento", { p_id: m.id });
    if (error) {
      avisar(`No se pudo borrar: ${error.message}`, 4000);
      return;
    }
    setEditandoId(null);
    cargarMovimientos();
  }

  const tarjetas = cuentas.filter((c) => c.tipo === "TARJETA_CREDITO");

  return (
    <div className="mx-auto max-w-md space-y-4 p-4">
      <div className="flex items-center justify-between">
        {todosLosMeses ? (
          <span className="text-sm font-medium text-taupe">Todos los meses</span>
        ) : (
          <SelectorPeriodo periodo={periodo} onChange={setPeriodo} />
        )}
        <div className="flex items-center gap-3">
          {tarjetas.map((t) => (
            <button key={t.id} type="button" onClick={() => setPagando(t)} className="text-xs text-clay underline">
              {tarjetas.length > 1 ? `Pagar ${etiquetaCuenta(t)}` : "Pagar tarjeta"}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setTodosLosMeses((v) => !v)}
            className="text-xs text-clay underline"
          >
            {todosLosMeses ? "Filtrar por mes" : "Ver todos"}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setTipoFlujo("");
            setCategoriaId("");
          }}
          className={`rounded-full px-3 py-1 text-xs font-medium ${
            tipoFlujo === "" ? "bg-clay text-white" : "bg-white text-ink/70 ring-1 ring-inset ring-sand"
          }`}
        >
          Todos
        </button>
        {TIPOS.map((t) => (
          <button
            key={t.valor}
            type="button"
            onClick={() => {
              setTipoFlujo(t.valor);
              setCategoriaId("");
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              tipoFlujo === t.valor ? "bg-clay text-white" : "bg-white text-ink/70 ring-1 ring-inset ring-sand"
            }`}
          >
            {t.etiqueta}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <select
          value={categoriaId}
          onChange={(e) => setCategoriaId(e.target.value ? Number(e.target.value) : "")}
          className="rounded-xl border border-sand px-2 py-2 text-sm"
        >
          <option value="">Todas las categorias</option>
          {categorias
            .filter((c) => (tipoFlujo === "" ? true : c.tipo === tipoFlujo))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
        </select>
        <select
          value={personaId}
          onChange={(e) => setPersonaId(e.target.value ? Number(e.target.value) : "")}
          className="rounded-xl border border-sand px-2 py-2 text-sm"
        >
          <option value="">Toda persona</option>
          {personas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </select>
        <select
          value={estado}
          onChange={(e) => setEstado(e.target.value as EstadoMov | "")}
          className="rounded-xl border border-sand px-2 py-2 text-sm"
        >
          <option value="">Todo estado</option>
          <option value="PAGADO">Pagado</option>
          <option value="PENDIENTE">Pendiente</option>
        </select>
        <select
          value={cuentaFiltro}
          onChange={(e) => setCuentaFiltro(e.target.value ? Number(e.target.value) : "")}
          className="rounded-xl border border-sand px-2 py-2 text-sm"
        >
          <option value="">Todo medio de pago</option>
          {cuentas.map((c) => (
            <option key={c.id} value={c.id}>
              {etiquetaCuenta(c)}
            </option>
          ))}
        </select>
      </div>

      {hayFiltros && !cargando && movimientos.length > 0 && (
        <div className="flex items-center justify-between rounded-2xl bg-ink px-4 py-2 text-sm text-white">
          <span>
            {movimientos.length} movimiento{movimientos.length === 1 ? "" : "s"}
          </span>
          <span className="font-semibold">{formatoPesos(totalFiltrado)}</span>
        </div>
      )}

      {cargando ? (
        <p className="py-8 text-center text-taupe/70">Cargando...</p>
      ) : movimientos.length === 0 ? (
        <p className="py-8 text-center text-taupe/70">No hay movimientos con estos filtros.</p>
      ) : (
        <div className="space-y-2 pb-16">
          {movimientos.map((m) => {
            if (editandoId === m.id) {
              return (
                <FilaEdicion
                  key={m.id}
                  movimiento={m}
                  categorias={categorias}
                  cuentas={cuentas}
                  personas={personas}
                  catalogoPersonal={catalogoPersonal}
                  onCancelar={() => setEditandoId(null)}
                  onGuardado={() => {
                    setEditandoId(null);
                    cargarMovimientos();
                  }}
                  onBorrar={() => borrar(m)}
                />
              );
            }
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setEditandoId(m.id)}
                className="w-full rounded-2xl bg-white p-3 text-left ring-1 ring-sand"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div>
                      <p className="text-sm font-medium text-ink">{m.categoria}</p>
                      <p className="text-xs text-taupe/70">
                        {new Date(m.fecha_compra + "T00:00:00").toLocaleDateString("es-CL")}
                        {m.comentario ? ` · ${m.comentario}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-sm font-semibold ${
                        m.tipo_flujo === "INGRESO"
                          ? "text-clay"
                          : m.tipo_flujo === "TRANSFERENCIA"
                          ? "text-taupe"
                          : "text-orange-600"
                      }`}
                    >
                      {formatoPesos(m.monto)}
                    </p>
                    {m.estado === "PENDIENTE" && (
                      <span className="text-[10px] font-medium uppercase text-amber-600">Pendiente</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {pagando && (
        <PagarTarjeta
          tarjeta={pagando}
          onCerrar={() => setPagando(null)}
          onPagado={(texto) => {
            setPagando(null);
            avisar(texto, 3000);
            cargarMovimientos();
          }}
        />
      )}

      {mensaje && (
        <p className="fixed inset-x-0 bottom-20 z-40 mx-auto w-fit max-w-[90%] rounded-full bg-ink px-4 py-2 text-center text-sm text-white shadow-lg">
          {mensaje}
        </p>
      )}
    </div>
  );
}

function FilaEdicion({
  movimiento,
  categorias,
  cuentas,
  personas,
  catalogoPersonal,
  onCancelar,
  onGuardado,
  onBorrar,
}: {
  movimiento: VMovimiento;
  categorias: Categoria[];
  cuentas: Cuenta[];
  personas: Persona[];
  catalogoPersonal: { cuentas: CuentaPersonal[]; categorias: CategoriaPersonal[] };
  onCancelar: () => void;
  onGuardado: () => void;
  onBorrar: () => void;
}) {
  const [monto, setMonto] = useState(String(movimiento.monto));
  const [categoriaId, setCategoriaId] = useState(movimiento.categoria_id);
  const [cuentaId, setCuentaId] = useState(movimiento.cuenta_id);
  const [estado, setEstado] = useState<EstadoMov>(movimiento.estado);
  const [fecha, setFecha] = useState(movimiento.fecha_compra);
  const [comentario, setComentario] = useState(movimiento.comentario ?? "");
  const [guardando, setGuardando] = useState(false);
  const [moviendo, setMoviendo] = useState(false);

  const categoriaActual = categorias.find((c) => c.id === movimiento.categoria_id);
  // solo gastos e ingresos comunes (no asignaciones, fondos ni transferencias) se pueden pasar a cuentas personales
  const sePuedeMover =
    catalogoPersonal.cuentas.length > 0 &&
    (movimiento.tipo_flujo === "GASTO" || movimiento.tipo_flujo === "INGRESO") &&
    movimiento.grupo !== "Asignacion personal" &&
    movimiento.grupo !== "Fondos";
  const codigo = categoriaActual?.codigo ?? "";

  // quien lo anoto y quien lo cambio por ultima vez
  const [historia, setHistoria] = useState<Auditoria[]>([]);
  useEffect(() => {
    supabase
      .from("auditoria")
      .select("*")
      .eq("tabla", "movimientos")
      .eq("registro_id", movimiento.id)
      .order("fecha")
      .then(({ data }) => setHistoria(data ?? []));
  }, [movimiento.id]);
  const nombrePersona = (id: number | null | undefined) => personas.find((p) => p.id === id)?.nombre;
  const creador = nombrePersona(movimiento.creado_por) ?? nombrePersona(historia.find((h) => h.accion === "CREAR")?.persona_id);
  const ultimaEdicion = [...historia].reverse().find((h) => h.accion === "EDITAR");
  const textoHistoria = [
    `Anotado${creador ? ` por ${creador}` : ""} el ${new Date(movimiento.creado_en).toLocaleDateString("es-CL")}`,
    ultimaEdicion &&
      `ultimo cambio${nombrePersona(ultimaEdicion.persona_id) ? ` por ${nombrePersona(ultimaEdicion.persona_id)}` : ""} el ${new Date(
        ultimaEdicion.fecha
      ).toLocaleDateString("es-CL")}`,
  ]
    .filter(Boolean)
    .join(" · ");

  // movimientos con algo colgando (inversion, fondo, pago de tarjeta): no se
  // editan aqui para que no se descuadren; se pueden borrar completos
  const explicacionBloqueo = ["TR-01", "TR-02", "IN-04"].includes(codigo)
    ? "Tiene el reparto por persona en la pestana Inversion: editalo o borralo desde ahi. Si lo borras aqui, tambien se borra de la inversion."
    : movimiento.grupo === "Fondos" || codigo === "TR-06"
    ? "Esta ligado a un fondo. Para cambiarlo, borralo (tambien se borra del fondo) y registralo de nuevo."
    : codigo === "TR-03"
    ? "Es un pago de tarjeta. Si lo borras, se deshace el pago: las compras que pagaba vuelven a quedar pendientes."
    : null;

  if (explicacionBloqueo) {
    return (
      <div className="space-y-2 rounded-2xl bg-white p-3 ring-2 ring-clay">
        <p className="text-sm font-medium text-ink">
          {movimiento.categoria} · {formatoPesos(movimiento.monto)}
        </p>
        <p className="text-sm text-ink/70">{explicacionBloqueo}</p>
        <p className="text-[11px] text-taupe/70">{textoHistoria}</p>
        <div className="flex gap-2">
          <button type="button" onClick={onCancelar} className="flex-1 rounded-xl bg-cream px-3 py-2 text-sm">
            Cerrar
          </button>
          <button type="button" onClick={onBorrar} className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">
            {codigo === "TR-03" ? "Deshacer pago" : "Borrar"}
          </button>
        </div>
      </div>
    );
  }

  if (moviendo) {
    return (
      <MoverAPersonal
        movimiento={movimiento}
        catalogo={catalogoPersonal}
        onCancelar={() => setMoviendo(false)}
        onMovido={onGuardado}
      />
    );
  }

  async function guardar() {
    setGuardando(true);
    await supabase
      .from("movimientos")
      .update({
        fecha_compra: fecha,
        // si ya estaba pagado se respeta su fecha de pago (en credito es la del pago, no la de compra)
        fecha_caja: estado === "PAGADO" ? movimiento.fecha_caja ?? fecha : null,
        categoria_id: categoriaId,
        monto: Number(monto || "0"),
        cuenta_id: cuentaId,
        estado,
        comentario: comentario.trim() || null,
        actualizado_en: new Date().toISOString(),
      })
      .eq("id", movimiento.id);
    setGuardando(false);
    onGuardado();
  }

  return (
    <div className="space-y-2 rounded-2xl bg-white p-3 ring-2 ring-clay">
      <input
        type="text"
        inputMode="numeric"
        value={monto}
        onChange={(e) => setMonto(e.target.value.replace(/[^0-9-]/g, ""))}
        className="w-full rounded-xl border border-sand px-2 py-2 text-sm"
      />
      <select
        value={categoriaId}
        onChange={(e) => setCategoriaId(Number(e.target.value))}
        className="w-full rounded-xl border border-sand px-2 py-2 text-sm"
      >
        {categorias.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
          </option>
        ))}
      </select>
      <select
        value={cuentaId}
        onChange={(e) => setCuentaId(Number(e.target.value))}
        className="w-full rounded-xl border border-sand px-2 py-2 text-sm"
      >
        {cuentas.map((c) => (
          <option key={c.id} value={c.id}>
            {etiquetaCuenta(c)}
          </option>
        ))}
      </select>
      <div className="flex gap-2">
        <input
          type="date"
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          className="flex-1 rounded-xl border border-sand px-2 py-2 text-sm"
        />
        <select
          value={estado}
          onChange={(e) => setEstado(e.target.value as EstadoMov)}
          className="rounded-xl border border-sand px-2 py-2 text-sm"
        >
          <option value="PAGADO">Pagado</option>
          <option value="PENDIENTE">Pendiente</option>
        </select>
      </div>
      <input
        type="text"
        placeholder="Comentario"
        value={comentario}
        onChange={(e) => setComentario(e.target.value)}
        className="w-full rounded-xl border border-sand px-2 py-2 text-sm"
      />
      <p className="text-[11px] text-taupe/70">{textoHistoria}</p>
      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="flex-1 rounded-xl bg-clay py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          Guardar
        </button>
        <button type="button" onClick={onCancelar} className="rounded-xl bg-cream px-3 py-2 text-sm">
          Cancelar
        </button>
        <button type="button" onClick={onBorrar} className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">
          Borrar
        </button>
      </div>
      {sePuedeMover && (
        <button type="button" onClick={() => setMoviendo(true)} className="w-full pt-1 text-center text-xs text-clay underline">
          Esto era mio, no de la familia: mover a mis cuentas
        </button>
      )}
    </div>
  );
}

function MoverAPersonal({
  movimiento,
  catalogo,
  onCancelar,
  onMovido,
}: {
  movimiento: VMovimiento;
  catalogo: { cuentas: CuentaPersonal[]; categorias: CategoriaPersonal[] };
  onCancelar: () => void;
  onMovido: () => void;
}) {
  const esGasto = movimiento.tipo_flujo === "GASTO";
  const categorias = catalogo.categorias.filter((c) => c.activa && c.tipo === (esGasto ? "GASTO" : "INGRESO"));
  const [categoriaId, setCategoriaId] = useState<number | null>(null);
  const [cuentaId, setCuentaId] = useState<number | null>(null);
  const [moviendo, setMoviendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function mover() {
    if (!categoriaId || (esGasto && !cuentaId)) return;
    setMoviendo(true);
    // solo lo pagado con tarjeta de credito puede quedar pendiente
    const conCredito = catalogo.cuentas.find((c) => c.id === cuentaId)?.tipo === "CREDITO";
    const r = await moverMovimientoAPersonal({
      movimientoId: movimiento.id,
      estado: esGasto && conCredito ? movimiento.estado : "PAGADO",
      categoriaId,
      cuentaId: esGasto ? cuentaId : null,
    });
    setMoviendo(false);
    if (r.error) {
      setError(r.error);
      return;
    }
    onMovido();
  }

  return (
    <div className="space-y-3 rounded-2xl bg-white p-3 ring-2 ring-clay">
      <p className="text-sm text-ink">
        Pasar <span className="font-semibold">{formatoPesos(movimiento.monto)}</span> ({movimiento.categoria}) a tus
        cuentas. Se borra de la cuenta familiar.
      </p>
      <div>
        <p className="mb-1 text-xs text-taupe">Categoria en tus cuentas</p>
        <div className="flex flex-wrap gap-2">
          {categorias.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategoriaId(c.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                categoriaId === c.id ? "bg-clay text-white" : "bg-cream text-ink/70"
              }`}
            >
              {c.nombre}
            </button>
          ))}
        </div>
      </div>
      {esGasto && (
        <div>
          <p className="mb-1 text-xs text-taupe">¿Con que pagaste?</p>
          <div className="flex flex-wrap gap-2">
            {catalogo.cuentas.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCuentaId(c.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                  cuentaId === c.id ? "bg-clay text-white" : "bg-cream text-ink/70"
                }`}
              >
                {etiquetaCuentaPersonal(c)}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={mover}
          disabled={moviendo || !categoriaId || (esGasto && !cuentaId)}
          className="flex-1 rounded-xl bg-clay py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {moviendo ? "Moviendo..." : "Mover a mis cuentas"}
        </button>
        <button type="button" onClick={onCancelar} className="rounded-xl bg-cream px-3 py-2 text-sm">
          Cancelar
        </button>
      </div>
    </div>
  );
}
