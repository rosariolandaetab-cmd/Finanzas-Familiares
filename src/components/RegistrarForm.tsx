"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { encolarMovimiento, sincronizarPendientes } from "@/lib/offlineQueue";
import { hoyISO } from "@/lib/formato";
import { FijosDelMes } from "@/components/FijosDelMes";
import type { Categoria, Cuenta, Persona, RegistroMovimiento, TipoFlujo } from "@/types/database";

type MedioPago = "DEBITO" | "CREDITO";

const TIPOS: { valor: TipoFlujo; etiqueta: string }[] = [
  { valor: "GASTO", etiqueta: "Gasto" },
  { valor: "INGRESO", etiqueta: "Ingreso" },
  { valor: "TRANSFERENCIA", etiqueta: "Transferencia" },
];

const CODIGO_APORTE_INVERSION = "TR-01";

function formatoPesos(valor: number) {
  return valor.toLocaleString("es-CL");
}

export function RegistrarForm({ persona }: { persona: Persona | null }) {
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  const [tipo, setTipo] = useState<TipoFlujo>("GASTO");
  const [montoTexto, setMontoTexto] = useState("");
  const [categoriaId, setCategoriaId] = useState<number | null>(null);
  const [grupoSeleccionado, setGrupoSeleccionado] = useState<string | null>(null);
  const [medioPago, setMedioPago] = useState<MedioPago | null>(null);
  const [tarjetaId, setTarjetaId] = useState<number | null>(null);
  const [estadoCredito, setEstadoCredito] = useState<"PENDIENTE" | "PAGADO">("PENDIENTE");
  const [fecha, setFecha] = useState(hoyISO());
  const [comentario, setComentario] = useState("");
  const [activosInversion, setActivosInversion] = useState<{ id: number; nombre: string }[]>([]);
  const [activoId, setActivoId] = useState<number | null>(null);
  const [participantesInversion, setParticipantesInversion] = useState<{ id: number; nombre: string }[]>([]);
  // null = Rocha y Lalo segun sueldos; si no, todo el aporte es de ese participante
  const [aporteParaId, setAporteParaId] = useState<number | null>(null);

  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [pendientesSync, setPendientesSync] = useState(0);
  // comentarios usados antes, por categoria (para sugerirlos con un toque)
  const [comentariosPrevios, setComentariosPrevios] = useState<Record<number, string[]>>({});

  useEffect(() => {
    async function cargar() {
      const [{ data: cats, error: errCats }, { data: cts, error: errCts }, { data: activos }] = await Promise.all([
        supabase.from("categorias").select("*").eq("activa", true).order("orden", { ascending: true }),
        supabase.from("cuentas").select("*").eq("activa", true),
        supabase.from("inversion_activos").select("id, nombre").eq("activo", true).order("id"),
      ]);
      const { data: parts } = await supabase
        .from("inversion_participantes")
        .select("id, nombre")
        .eq("activo", true)
        .order("id");
      setParticipantesInversion(parts ?? []);
      const { data: recientes } = await supabase
        .from("movimientos")
        .select("categoria_id, comentario")
        .not("comentario", "is", null)
        .order("fecha_compra", { ascending: false })
        .limit(600);
      const conteo: Record<number, Map<string, { texto: string; veces: number }>> = {};
      for (const r of recientes ?? []) {
        const texto = (r.comentario ?? "").trim();
        if (!texto || texto.length > 40) continue;
        const mapa = (conteo[r.categoria_id] ??= new Map());
        const clave = texto.toLowerCase();
        const previo = mapa.get(clave);
        if (previo) previo.veces++;
        else mapa.set(clave, { texto, veces: 1 });
      }
      const sugeridos: Record<number, string[]> = {};
      for (const [cat, mapa] of Object.entries(conteo)) {
        // los mas usados primero; a igual uso, el mas reciente (orden de llegada)
        sugeridos[Number(cat)] = [...mapa.values()]
          .sort((a, b) => b.veces - a.veces)
          .slice(0, 5)
          .map((x) => x.texto);
      }
      setComentariosPrevios(sugeridos);
      setActivosInversion(activos ?? []);
      if ((activos ?? []).length === 1) setActivoId(activos![0].id);
      if (errCats || errCts) {
        setErrorCarga("No se pudieron cargar las categorias o cuentas. Revisa tu conexion.");
      } else {
        setCategorias(cats ?? []);
        setCuentas(cts ?? []);
      }
      setCargando(false);
    }
    cargar();

    async function intentarSync() {
      const { enviados, quedan } = await sincronizarPendientes();
      setPendientesSync(quedan);
      if (enviados > 0) {
        setMensaje(`Se sincronizaron ${enviados} movimiento(s) pendientes`);
        setTimeout(() => setMensaje(null), 2500);
      }
    }
    intentarSync();
    window.addEventListener("online", intentarSync);
    return () => window.removeEventListener("online", intentarSync);
  }, []);

  const categoriasDelTipo = useMemo(
    () => categorias.filter((c) => c.tipo === tipo).sort((a, b) => a.orden - b.orden),
    [categorias, tipo]
  );

  const top6 = categoriasDelTipo.slice(0, 6);

  const grupos = useMemo(() => {
    const vistos = new Set<string>();
    const lista: string[] = [];
    for (const c of categoriasDelTipo) {
      if (!vistos.has(c.grupo)) {
        vistos.add(c.grupo);
        lista.push(c.grupo);
      }
    }
    return lista;
  }, [categoriasDelTipo]);

  const listaVisible = useMemo(() => {
    if (grupoSeleccionado) {
      return categoriasDelTipo.filter((c) => c.grupo === grupoSeleccionado);
    }
    return top6;
  }, [grupoSeleccionado, categoriasDelTipo, top6]);

  const cuentaCorriente = useMemo(() => cuentas.find((c) => c.tipo === "CORRIENTE"), [cuentas]);
  const tarjetas = useMemo(() => cuentas.filter((c) => c.tipo === "TARJETA_CREDITO"), [cuentas]);
  const requiereMedioPago = tipo === "GASTO";

  useEffect(() => {
    if (medioPago === "CREDITO" && tarjetas.length === 1) {
      setTarjetaId(tarjetas[0].id);
    }
  }, [medioPago, tarjetas]);

  useEffect(() => {
    // Ingreso y Transferencia siempre van a la cuenta corriente: no hay
    // nada que elegir, así que no se le pregunta a la persona.
    if (!requiereMedioPago) setMedioPago("DEBITO");
  }, [requiereMedioPago]);

  const montoNumero = Number(montoTexto || "0");

  const cuentaResuelta: Cuenta | undefined = !requiereMedioPago
    ? cuentaCorriente
    : medioPago === "DEBITO"
    ? cuentaCorriente
    : medioPago === "CREDITO"
    ? tarjetas.find((t) => t.id === tarjetaId)
    : undefined;

  const faltaElegirTarjeta = requiereMedioPago && medioPago === "CREDITO" && tarjetas.length > 1 && !tarjetaId;

  const esAporteInversion = categorias.find((c) => c.id === categoriaId)?.codigo === CODIGO_APORTE_INVERSION;
  const faltaElegirActivo = esAporteInversion && !activoId;

  const puedeGuardar =
    montoNumero > 0 &&
    categoriaId !== null &&
    !!cuentaResuelta &&
    !faltaElegirTarjeta &&
    !faltaElegirActivo &&
    !guardando;

  function limpiarFormulario() {
    setTipo("GASTO");
    setMontoTexto("");
    setCategoriaId(null);
    setGrupoSeleccionado(null);
    setMedioPago(null);
    setTarjetaId(null);
    setEstadoCredito("PENDIENTE");
    setFecha(hoyISO());
    setComentario("");
    if (activosInversion.length !== 1) setActivoId(null);
    setAporteParaId(null);
  }

  async function guardar() {
    if (!puedeGuardar || !cuentaResuelta || categoriaId === null) return;
    setGuardando(true);

    const esCredito = requiereMedioPago && medioPago === "CREDITO";
    const estado = esCredito ? estadoCredito : "PAGADO";
    const categoriaElegida = categorias.find((c) => c.id === categoriaId);
    // todo en un paso (registrar_movimiento): el movimiento y, si corresponde,
    // el aporte a la inversion o al fondo
    const mov: RegistroMovimiento = {
      id: crypto.randomUUID(),
      fecha_compra: fecha,
      fecha_caja: estado === "PAGADO" ? fecha : null,
      categoria_id: categoriaId,
      monto: montoNumero,
      cuenta_id: cuentaResuelta.id,
      estado,
      comentario: comentario.trim() || null,
      origen: "MANUAL",
      creado_por: persona?.id ?? null,
      activo_id: categoriaElegida?.codigo === CODIGO_APORTE_INVERSION ? activoId : null,
      participante_id: categoriaElegida?.codigo === CODIGO_APORTE_INVERSION ? aporteParaId : null,
    };

    const { error } = await supabase.rpc("registrar_movimiento", { p: mov });

    if (error && !error.code) {
      // sin "code" = fallo de red (sin señal), no un error del servidor: se guarda para reintentar
      encolarMovimiento(mov);
      setPendientesSync((n) => n + 1);
      setMensaje("Sin conexion: guardado en el telefono, se enviara solo");
      setGuardando(false);
      limpiarFormulario();
      setTimeout(() => setMensaje(null), 2000);
      return;
    }

    if (error) {
      setMensaje(`No se pudo guardar: ${error.message}`);
      setGuardando(false);
      setTimeout(() => setMensaje(null), 2500);
      return;
    }

    setMensaje("Guardado ✓");
    setGuardando(false);
    limpiarFormulario();
    setTimeout(() => setMensaje(null), 2000);
  }

  if (cargando) {
    return <div className="flex min-h-dvh items-center justify-center text-taupe/70">Cargando...</div>;
  }

  if (errorCarga) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6 text-center text-red-600">
        {errorCarga}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-6 p-4">
      {pendientesSync > 0 && (
        <p className="rounded-xl bg-amber-100 px-3 py-2 text-center text-sm text-amber-800">
          {pendientesSync} movimiento(s) esperando señal para sincronizar
        </p>
      )}

      <FijosDelMes
        cuentas={cuentas}
        onRegistrado={(texto) => {
          setMensaje(texto);
          setTimeout(() => setMensaje(null), 2500);
        }}
      />

      <div>
        <label className="mb-1 block text-sm font-medium text-taupe">Monto</label>
        <input
          type="text"
          inputMode="numeric"
          autoFocus
          placeholder="$0"
          value={montoTexto ? `$${formatoPesos(montoNumero)}` : ""}
          onChange={(e) => setMontoTexto(e.target.value.replace(/[^0-9]/g, ""))}
          className="w-full rounded-2xl border border-sand bg-white px-4 py-5 text-center text-4xl font-semibold tracking-tight"
        />
      </div>

      <div className="flex gap-2">
        {TIPOS.map((t) => (
          <button
            key={t.valor}
            type="button"
            onClick={() => {
              setTipo(t.valor);
              setCategoriaId(null);
              setGrupoSeleccionado(null);
              if (t.valor === "GASTO") {
                setMedioPago(null);
                setTarjetaId(null);
                setEstadoCredito("PENDIENTE");
              }
            }}
            className={`flex-1 rounded-full py-2 text-sm font-medium transition ${
              tipo === t.valor
                ? "bg-ink text-white"
                : "bg-white text-ink/70 ring-1 ring-inset ring-sand"
            }`}
          >
            {t.etiqueta}
          </button>
        ))}
      </div>

      <div>
        <label className="mb-2 block text-sm font-medium text-taupe">Categoria</label>

        {grupos.length > 1 && (
          <div className="mb-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setGrupoSeleccionado(null)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                grupoSeleccionado === null
                  ? "bg-clay text-white"
                  : "bg-white text-ink/70 ring-1 ring-inset ring-sand"
              }`}
            >
              Mas usadas
            </button>
            {grupos.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGrupoSeleccionado(g)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                  grupoSeleccionado === g
                    ? "bg-clay text-white"
                    : "bg-white text-ink/70 ring-1 ring-inset ring-sand"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          {listaVisible.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategoriaId(c.id)}
              className={`rounded-2xl px-3 py-3 text-left text-sm font-medium ${
                categoriaId === c.id
                  ? "bg-clay text-white"
                  : "bg-white text-ink ring-1 ring-inset ring-sand"
              }`}
            >
              {c.nombre}
            </button>
          ))}
        </div>
      </div>

      {esAporteInversion && (
        <div>
          <label className="mb-2 block text-sm font-medium text-taupe">¿A que inversion?</label>
          {activosInversion.length === 0 ? (
            <p className="text-sm text-amber-700">
              No hay inversiones creadas. Crea una en la pestana Inversion (o corre 08_portafolio_inversion.sql).
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {activosInversion.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setActivoId(a.id)}
                  className={`rounded-full px-3 py-2 text-sm ${
                    activoId === a.id ? "bg-clay text-white" : "bg-white ring-1 ring-inset ring-sand"
                  }`}
                >
                  {a.nombre}
                </button>
              ))}
            </div>
          )}
          {participantesInversion.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              <span className="w-full text-xs text-taupe">¿Para quien?</span>
              {[{ id: null as number | null, nombre: "Rocha y Lalo (segun sueldos)" }, ...participantesInversion].map((p) => (
                <button
                  key={p.id ?? "rocha-lalo"}
                  type="button"
                  onClick={() => setAporteParaId(p.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                    aporteParaId === p.id ? "bg-clay text-white" : "bg-white ring-1 ring-inset ring-sand"
                  }`}
                >
                  {p.nombre}
                </button>
              ))}
            </div>
          )}
          <p className="mt-1 text-xs text-taupe/70">
            {aporteParaId
              ? `Todo el aporte queda para ${participantesInversion.find((p) => p.id === aporteParaId)?.nombre}.`
              : "Se reparte entre Rocha y Lalo segun los sueldos del mes."}
          </p>
        </div>
      )}

      {requiereMedioPago && (
        <div>
          <label className="mb-2 block text-sm font-medium text-taupe">Medio de pago</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMedioPago("DEBITO")}
              disabled={!cuentaCorriente}
              className={`rounded-2xl py-4 text-sm font-semibold disabled:opacity-40 ${
                medioPago === "DEBITO" ? "bg-ink text-white" : "bg-white ring-1 ring-inset ring-sand"
              }`}
            >
              Debito
            </button>
            <button
              type="button"
              onClick={() => setMedioPago("CREDITO")}
              disabled={tarjetas.length === 0}
              className={`rounded-2xl py-4 text-sm font-semibold disabled:opacity-40 ${
                medioPago === "CREDITO" ? "bg-ink text-white" : "bg-white ring-1 ring-inset ring-sand"
              }`}
            >
              Credito
            </button>
          </div>
          {medioPago === "CREDITO" && (
            <>
              {tarjetas.length > 1 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {tarjetas.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTarjetaId(t.id)}
                      className={`rounded-full px-3 py-2 text-sm ${
                        tarjetaId === t.id ? "bg-clay text-white" : "bg-white ring-1 ring-inset ring-sand"
                      }`}
                    >
                      {t.banco ?? t.nombre} •{t.ultimos4}
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-2 flex gap-2">
                {(["PENDIENTE", "PAGADO"] as const).map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setEstadoCredito(e)}
                    className={`flex-1 rounded-xl py-2 text-xs font-medium ${
                      estadoCredito === e ? "bg-clay text-white" : "bg-cream text-ink/70"
                    }`}
                  >
                    {e === "PENDIENTE" ? "Pendiente (aun no se paga)" : "Ya pagado"}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div className="flex gap-4">
        <div className="flex-1">
          <label className="mb-1 block text-sm font-medium text-taupe">Fecha</label>
          <input
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className="w-full rounded-2xl border border-sand px-3 py-3 text-base"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium text-taupe">Comentario (opcional)</label>
        <input
          type="text"
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          placeholder="Ej: almuerzo con amigos"
          className="w-full rounded-2xl border border-sand px-3 py-3 text-base"
        />
        {categoriaId !== null && (comentariosPrevios[categoriaId] ?? []).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(comentariosPrevios[categoriaId] ?? [])
              .filter((t) => t.toLowerCase() !== comentario.trim().toLowerCase())
              .map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setComentario(t)}
                  className="rounded-full bg-cream px-3 py-1 text-xs text-taupe ring-1 ring-sand"
                >
                  {t}
                </button>
              ))}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={guardar}
        disabled={!puedeGuardar}
        className="w-full rounded-2xl bg-clay py-4 text-lg font-semibold text-white disabled:opacity-40"
      >
        {guardando ? "Guardando..." : "Guardar"}
      </button>

      {mensaje && (
        <p className="fixed inset-x-0 bottom-24 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm text-white shadow-lg">
          {mensaje}
        </p>
      )}
    </div>
  );
}
