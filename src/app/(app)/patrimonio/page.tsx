"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/lib/supabase/client";
import { etiquetaPeriodo, formatoPesos, periodoActual } from "@/lib/formato";
import { obtenerPortafolio } from "@/lib/inversion";
import { useCambios } from "@/lib/useCambios";
import type { PatrimonioFoto, PatrimonioItem, Persona } from "@/types/database";

const UF_RESPALDO = 41300;
const CLAVE_UF = "uf_ultima";
const COMUN = "comun";

type Dueno = number | typeof COMUN; // persona_id o "de los dos"

// una linea del patrimonio ya en pesos (+ lo que tienen, - lo que deben)
type Linea = {
  clave: string;
  nombre: string;
  rubro: "DEPTOS" | "TERRENOS" | "INVERSION" | "AHORRO" | "DEUDA";
  dueno: Dueno;
  pesos: number;
  opcional?: boolean;
  item?: PatrimonioItem;
};

const formatoUF = (v: number) => `${v.toLocaleString("es-CL", { maximumFractionDigits: 2 })} UF`;
const millones = (v: number) => `$${(v / 1_000_000).toLocaleString("es-CL", { maximumFractionDigits: 1 })} MM`;
const fechaCorta = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;

function mesesDesde(fecha: string) {
  const [a, m] = fecha.split("-").map(Number);
  const hoy = new Date();
  return (hoy.getFullYear() - a) * 12 + (hoy.getMonth() + 1 - m);
}

export default function PatrimonioPage() {
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [items, setItems] = useState<PatrimonioItem[]>([]);
  const [otras, setOtras] = useState<Linea[]>([]);
  const [fotos, setFotos] = useState<PatrimonioFoto[]>([]);
  const [uf, setUf] = useState<{ valor: number; fecha: string | null; aprox: boolean } | null>(null);
  const [sinCuadrar, setSinCuadrar] = useState(false);
  const [completo, setCompleto] = useState(false); // se pudo leer todo (si no, no se guarda la foto del mes)
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [conOpcionales, setConOpcionales] = useState(true);
  const [filtro, setFiltro] = useState<Dueno | null>(null);
  const [editando, setEditando] = useState<PatrimonioItem | "NUEVO" | null>(null);

  const cargar = useCallback(async () => {
    const [{ data: pers }, { data: its, error: errItems }, { data: fts }, { data: fondos }, { data: saldos }, { data: tarjetas }, portafolio] =
      await Promise.all([
        supabase.from("personas").select("*").eq("activa", true).order("id"),
        supabase.from("patrimonio_items").select("*").eq("activo", true).order("orden"),
        supabase.from("patrimonio_fotos").select("*").order("periodo"),
        supabase.from("v_fondos_saldos").select("*"),
        supabase.from("v_saldo_cuentas").select("*").eq("tipo", "CORRIENTE"),
        supabase.from("v_deuda_tarjeta").select("*"),
        obtenerPortafolio().catch(() => null),
      ]);
    if (errItems) {
      setError(
        errItems.message.includes("patrimonio_items")
          ? "Falta correr el script 17_patrimonio.sql en Supabase."
          : `No se pudo cargar: ${errItems.message}`
      );
      setCargando(false);
      return;
    }
    const listaPersonas = pers ?? [];
    setPersonas(listaPersonas);
    setItems((its ?? []).map((i) => ({ ...i, valor: Number(i.valor) })));
    setFotos(fts ?? []);

    // lo que ya registra la app
    const lineas: Linea[] = [];
    const personaDe = (nombre: string): Dueno =>
      listaPersonas.find((p) => p.nombre.toLowerCase() === nombre.trim().toLowerCase())?.id ?? COMUN;
    // los terrenos (y propiedades) del portafolio van aparte, como bienes
    // raices; el resto queda como "Inversiones de ..."
    const participantes = portafolio?.participantes ?? [];
    const duenoDe = (participanteId: number): Dueno => {
      const p = participantes.find((x) => x.id === participanteId);
      return !p || p.tipo === "META" ? COMUN : personaDe(p.nombre);
    };
    const raices = new Set(
      (portafolio?.porActivo ? portafolio.activos : [])
        .filter((a) => a.activo && (a.tipo === "TERRENO" || a.tipo === "PROPIEDAD") && Math.round(a.valor) !== 0)
        .map((a) => a.id)
    );
    for (const a of portafolio?.activos ?? []) {
      if (!raices.has(a.id)) continue;
      for (const d of a.duenos) {
        lineas.push({ clave: `ter-${a.id}-${d.participanteId}`, nombre: a.nombre, rubro: "TERRENOS", dueno: duenoDe(d.participanteId), pesos: d.valor });
      }
    }
    for (const p of participantes) {
      const valor = Math.round(p.valor - p.partes.filter((x) => raices.has(x.activoId)).reduce((t, x) => t + x.valor, 0));
      if (!p.activo || valor === 0) continue;
      lineas.push({
        clave: `inv-${p.id}`,
        nombre: p.tipo === "META" ? `Inversiones: ${p.nombre}` : `Inversiones de ${p.nombre}`,
        rubro: "INVERSION",
        dueno: duenoDe(p.id),
        pesos: valor,
      });
    }
    const totalFondos = (fondos ?? []).reduce((a, f) => a + Number(f.saldo_actual), 0);
    if (totalFondos !== 0) lineas.push({ clave: "fondos", nombre: "Fondos de ahorro", rubro: "AHORRO", dueno: COMUN, pesos: totalFondos });
    const corriente = (saldos ?? [])[0];
    setSinCuadrar(!!corriente && corriente.saldo_actual === null);
    if (corriente && corriente.saldo_actual !== null)
      lineas.push({ clave: "cuenta", nombre: "Cuenta corriente", rubro: "AHORRO", dueno: COMUN, pesos: Number(corriente.saldo_actual) });
    const deudaTarjeta = (tarjetas ?? []).reduce((a, t) => a + Number(t.total_pendiente), 0);
    if (deudaTarjeta > 0)
      lineas.push({ clave: "tarjeta", nombre: "Tarjeta de crédito (por pagar)", rubro: "DEUDA", dueno: COMUN, pesos: -deudaTarjeta });
    setOtras(lineas);
    setCompleto(portafolio !== null);
    setCargando(false);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);
  useCambios(["patrimonio_items", "movimientos", "inversion_activo_movs", "fondos_movimientos"], cargar);

  // UF del dia: del Banco Central; si no responde, la ultima conocida
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/uf");
        const d = (await r.json()) as { ok: boolean; valor?: number; fecha?: string };
        if (d.ok && d.valor) {
          setUf({ valor: d.valor, fecha: d.fecha ?? null, aprox: false });
          try {
            window.localStorage.setItem(CLAVE_UF, JSON.stringify({ valor: d.valor, fecha: d.fecha }));
          } catch {}
          return;
        }
      } catch {}
      let guardada: { valor: number; fecha: string } | null = null;
      try {
        guardada = JSON.parse(window.localStorage.getItem(CLAVE_UF) ?? "null");
      } catch {}
      setUf(guardada ? { valor: guardada.valor, fecha: guardada.fecha, aprox: true } : { valor: UF_RESPALDO, fecha: null, aprox: true });
    })();
  }, []);

  const aPesos = useCallback(
    (i: PatrimonioItem) => Math.round(i.moneda === "UF" ? i.valor * (uf?.valor ?? UF_RESPALDO) : i.valor),
    [uf]
  );

  const todas: Linea[] = useMemo(() => {
    const propias: Linea[] = items.map((i) => ({
      clave: `item-${i.id}`,
      nombre: i.nombre,
      rubro: i.clase === "PROPIEDAD" || i.clase === "HIPOTECA" ? "DEPTOS" : i.tipo === "DEUDA" ? "DEUDA" : "AHORRO",
      dueno: i.persona_id ?? COMUN,
      pesos: i.tipo === "DEUDA" ? -aPesos(i) : aPesos(i),
      opcional: i.opcional,
      item: i,
    }));
    return [...propias, ...otras];
  }, [items, otras, aPesos]);

  const hayOpcionales = todas.some((l) => l.opcional);
  const cuentan = todas.filter((l) => conOpcionales || !l.opcional);
  const visibles = filtro === null ? cuentan : cuentan.filter((l) => l.dueno === filtro);
  const tienen = visibles.filter((l) => l.pesos > 0).reduce((a, l) => a + l.pesos, 0);
  const deben = Math.abs(visibles.filter((l) => l.pesos < 0).reduce((a, l) => a + l.pesos, 0));
  const neto = tienen - deben;

  const duenos: { id: Dueno; nombre: string }[] = [
    ...personas.map((p) => ({ id: p.id as Dueno, nombre: p.nombre })),
    ...(cuentan.some((l) => l.dueno === COMUN) ? [{ id: COMUN as Dueno, nombre: "Común" }] : []),
  ];
  const netoDe = (d: Dueno) => cuentan.filter((l) => l.dueno === d).reduce((a, l) => a + l.pesos, 0);
  const nombreDueno = (d: Dueno) => (d === COMUN ? "Los dos" : personas.find((p) => p.id === d)?.nombre ?? "");

  // foto del mes (con todo, incluido lo opcional) para el grafico de evolucion
  useEffect(() => {
    if (cargando || error || !completo || !uf || uf.aprox || personas.length === 0) return;
    const total = todas.reduce((a, l) => a + l.pesos, 0);
    const detalle: Record<string, number> = {};
    for (const l of todas) {
      const clave = l.dueno === COMUN ? "comun" : `persona_${l.dueno}`;
      detalle[clave] = (detalle[clave] ?? 0) + l.pesos;
      detalle[`rubro_${l.rubro}`] = (detalle[`rubro_${l.rubro}`] ?? 0) + l.pesos;
      if (l.opcional) detalle.opcionales = (detalle.opcionales ?? 0) + l.pesos;
    }
    const periodo = periodoActual();
    const previa = fotos.find((f) => f.periodo === periodo);
    if (previa && Number(previa.total) === total) return;
    const t = setTimeout(() => {
      supabase
        .from("patrimonio_fotos")
        .upsert({ periodo, uf: uf.valor, total, detalle, actualizado_en: new Date().toISOString() })
        .then(({ error: e }) => {
          if (!e) setFotos((prev) => [...prev.filter((f) => f.periodo !== periodo), { periodo, uf: uf.valor, total, detalle, actualizado_en: "" }].sort((a, b) => a.periodo.localeCompare(b.periodo)));
        });
    }, 1500);
    return () => clearTimeout(t);
  }, [cargando, error, completo, uf, todas, personas, fotos]);

  if (cargando) return <p className="py-8 text-center text-taupe/70">Cargando...</p>;
  if (error) return <p className="p-6 text-center text-red-600">{error}</p>;

  const propiedades = items.filter((i) => i.clase === "PROPIEDAD" && (filtro === null || (i.persona_id ?? COMUN) === filtro));
  const hipotecaDe = (p: PatrimonioItem) => items.filter((i) => i.clase === "HIPOTECA" && i.propiedad_id === p.id);
  const sueltas = visibles.filter(
    (l) =>
      l.rubro !== "TERRENOS" &&
      (l.rubro !== "DEPTOS" || (l.item?.clase === "HIPOTECA" && !items.some((p) => p.id === l.item?.propiedad_id)))
  );
  // terrenos agrupados: uno por terreno, con lo de cada dueño
  const terrenos = new Map<string, Linea[]>();
  for (const l of visibles.filter((x) => x.rubro === "TERRENOS")) {
    const id = l.clave.split("-")[1];
    terrenos.set(id, [...(terrenos.get(id) ?? []), l]);
  }
  const activosSueltos = sueltas.filter((l) => l.pesos > 0);
  const deudasSueltas = sueltas.filter((l) => l.pesos <= 0);

  const puntos = fotos.map((f) => ({
    etiqueta: etiquetaPeriodo(f.periodo).slice(0, 3) + " " + f.periodo.slice(2, 4),
    total: conOpcionales ? Number(f.total) : Number(f.total) - Number(f.detalle.opcionales ?? 0),
  }));

  return (
    <div className="mx-auto max-w-md space-y-4 p-4">
      <div className="rounded-3xl bg-ink p-5 text-white">
        <p className="text-sm text-white/70">Patrimonio neto{filtro !== null ? ` · ${nombreDueno(filtro)}` : ""}</p>
        <p className="mt-1 text-3xl font-semibold">{formatoPesos(neto)}</p>
        <p className="mt-1 text-sm text-white/70">
          Tienen {millones(tienen)} · Deben {millones(deben)}
        </p>
        <p className="mt-3 text-xs text-white/60">
          UF {uf ? `$${uf.valor.toLocaleString("es-CL", { maximumFractionDigits: 2 })}` : "..."}
          {uf?.aprox ? " (aproximada: no se pudo traer la de hoy)" : uf?.fecha ? ` del ${fechaCorta(uf.fecha)}` : ""}
        </p>
        {hayOpcionales && (
          <label className="mt-2 flex items-center gap-2 text-xs text-white/80">
            <input type="checkbox" checked={conOpcionales} onChange={(e) => setConOpcionales(e.target.checked)} className="accent-clay" />
            Incluir {todas.filter((l) => l.opcional).map((l) => l.nombre).join(", ")}
          </label>
        )}
      </div>

      <div className="flex gap-2 overflow-x-auto">
        {duenos.map((d) => (
          <button
            key={String(d.id)}
            type="button"
            onClick={() => setFiltro((f) => (f === d.id ? null : d.id))}
            className={`min-w-[6.5rem] flex-1 rounded-2xl p-3 text-left ring-1 ${
              filtro === d.id ? "bg-clay text-white ring-clay" : "bg-white text-ink ring-sand"
            }`}
          >
            <span className={`block text-xs ${filtro === d.id ? "text-white/80" : "text-taupe"}`}>{d.nombre}</span>
            <span className="block text-sm font-semibold">{millones(netoDe(d.id))}</span>
          </button>
        ))}
      </div>
      {filtro !== null && (
        <button type="button" onClick={() => setFiltro(null)} className="-mt-2 text-xs text-clay underline">
          Ver el de la familia completa
        </button>
      )}

      {propiedades.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-taupe">Departamentos</h2>
          {propiedades.map((p) => {
            const hipotecas = hipotecaDe(p);
            const valor = aPesos(p);
            const deuda = hipotecas.reduce((a, h) => a + aPesos(h), 0);
            const propio = valor - deuda;
            const pct = valor > 0 ? Math.max(0, Math.min(100, (propio / valor) * 100)) : 0;
            return (
              <div key={p.id} className="rounded-2xl bg-white p-3 ring-1 ring-sand">
                <button type="button" onClick={() => setEditando(p)} className="flex w-full items-start justify-between text-left">
                  <span>
                    <span className="block font-medium text-ink">{p.nombre}</span>
                    <span className="text-xs text-taupe">de {nombreDueno(p.persona_id ?? COMUN)}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-semibold text-ink">{millones(valor)}</span>
                    <span className="text-xs text-taupe">{p.moneda === "UF" ? formatoUF(p.valor) : "valor"}</span>
                  </span>
                </button>
                {hipotecas.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setEditando(h)}
                    className="mt-2 flex w-full items-start justify-between border-t border-sand/60 pt-2 text-left"
                  >
                    <span>
                      <span className="block text-sm text-ink">− {h.nombre}</span>
                      <span className="text-xs text-taupe">
                        {h.cuotas_restantes ? `quedan ${h.cuotas_restantes} cuotas` : ""}
                        {mesesDesde(h.valor_fecha) >= 3 ? " · actualizar saldo" : ""}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm text-red-700">−{millones(aPesos(h))}</span>
                      <span className="text-xs text-taupe">{h.moneda === "UF" ? formatoUF(h.valor) : ""}</span>
                    </span>
                  </button>
                ))}
                <div className="mt-2 border-t border-sand/60 pt-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-taupe">Es suyo</span>
                    <span className="font-semibold text-ink">{millones(propio)}</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-sand/60">
                    <div className="h-full rounded-full bg-clay" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-1 text-[11px] text-taupe/80">{Math.round(pct)}% pagado del valor del depto</p>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {terrenos.size > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-taupe">Terrenos</h2>
          <div className="divide-y divide-sand/60 rounded-2xl bg-white ring-1 ring-sand">
            {[...terrenos.entries()].map(([id, partes]) => {
              const total = partes.reduce((a, l) => a + l.pesos, 0);
              return (
                <div key={id} className="flex items-start justify-between p-3">
                  <span>
                    <span className="block text-sm text-ink">{partes[0].nombre}</span>
                    <span className="text-xs text-taupe">
                      {partes
                        .sort((a, b) => b.pesos - a.pesos)
                        .map((l) => `${nombreDueno(l.dueno)} ${millones(l.pesos)}`)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="text-sm font-semibold text-ink">{millones(total)}</span>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-taupe/70">Su valor y dueños se manejan en Inversión.</p>
        </section>
      )}

      <Seccion titulo="Inversiones y ahorro" lineas={activosSueltos} onEditar={setEditando} nombreDueno={nombreDueno} />
      <Seccion titulo="Otras deudas" lineas={deudasSueltas} onEditar={setEditando} nombreDueno={nombreDueno} />

      {sinCuadrar && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
          La cuenta corriente no suma todavía: falta cuadrarla con el banco (en Mes, &quot;Tu plata hoy&quot;).
        </p>
      )}

      <button
        type="button"
        onClick={() => setEditando("NUEVO")}
        className="w-full rounded-2xl border border-dashed border-taupe/50 py-3 text-sm text-taupe"
      >
        + Agregar un bien o una deuda
      </button>

      <section className="rounded-2xl bg-white p-3 ring-1 ring-sand">
        <h2 className="text-sm font-semibold text-taupe">Cómo evoluciona</h2>
        {puntos.length >= 2 ? (
          <div className="mt-2 h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={puntos} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <XAxis dataKey="etiqueta" tick={{ fontSize: 11, fill: "#8A7A63" }} />
                <YAxis tickFormatter={(v) => `${Math.round(v / 1_000_000)}MM`} tick={{ fontSize: 11, fill: "#B3A588" }} width={44} />
                <Tooltip formatter={(v) => formatoPesos(Number(v))} labelStyle={{ color: "#4A3D2A" }} />
                <Line type="monotone" dataKey="total" name="Patrimonio" stroke="#B5602F" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="mt-1 text-xs text-taupe">
            Cada mes queda guardada una foto del patrimonio. El gráfico aparece desde el segundo mes.
          </p>
        )}
      </section>

      <p className="text-[11px] text-taupe/70">
        Departamentos, hipotecas y CAE se actualizan aquí (toca cualquiera para cambiar su valor). Inversiones, fondos,
        cuenta corriente y tarjeta se calculan solos con lo que registran en la app.
      </p>

      {editando && (
        <EditarItem
          item={editando === "NUEVO" ? null : editando}
          personas={personas}
          propiedades={items.filter((i) => i.clase === "PROPIEDAD")}
          onCerrar={() => setEditando(null)}
          onListo={() => {
            setEditando(null);
            cargar();
          }}
        />
      )}
    </div>
  );
}

function Seccion({
  titulo,
  lineas,
  onEditar,
  nombreDueno,
}: {
  titulo: string;
  lineas: Linea[];
  onEditar: (i: PatrimonioItem) => void;
  nombreDueno: (d: Dueno) => string;
}) {
  if (lineas.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-taupe">{titulo}</h2>
      <div className="divide-y divide-sand/60 rounded-2xl bg-white ring-1 ring-sand">
        {lineas.map((l) => {
          const contenido = (
            <>
              <span>
                <span className="block text-sm text-ink">{l.nombre}</span>
                <span className="text-xs text-taupe">
                  {l.item ? `de ${nombreDueno(l.dueno)}` : "se calcula solo"}
                  {l.item && l.item.valor === 0 ? " · falta ingresar el saldo" : ""}
                </span>
              </span>
              <span className={`text-sm font-semibold ${l.pesos < 0 ? "text-red-700" : "text-ink"}`}>
                {l.pesos < 0 ? "−" : ""}
                {formatoPesos(Math.abs(l.pesos))}
              </span>
            </>
          );
          return l.item ? (
            <button
              key={l.clave}
              type="button"
              onClick={() => onEditar(l.item!)}
              className="flex w-full items-center justify-between p-3 text-left"
            >
              {contenido}
            </button>
          ) : (
            <div key={l.clave} className="flex items-center justify-between p-3">
              {contenido}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const CLASES: { valor: PatrimonioItem["clase"]; etiqueta: string; tipo: PatrimonioItem["tipo"] }[] = [
  { valor: "PROPIEDAD", etiqueta: "Propiedad", tipo: "ACTIVO" },
  { valor: "VEHICULO", etiqueta: "Vehículo", tipo: "ACTIVO" },
  { valor: "OTRO", etiqueta: "Otro bien", tipo: "ACTIVO" },
  { valor: "HIPOTECA", etiqueta: "Hipoteca", tipo: "DEUDA" },
  { valor: "CREDITO", etiqueta: "Crédito o deuda", tipo: "DEUDA" },
];

function EditarItem({
  item,
  personas,
  propiedades,
  onCerrar,
  onListo,
}: {
  item: PatrimonioItem | null;
  personas: Persona[];
  propiedades: PatrimonioItem[];
  onCerrar: () => void;
  onListo: () => void;
}) {
  const [clase, setClase] = useState<PatrimonioItem["clase"]>(item?.clase ?? "PROPIEDAD");
  const [nombre, setNombre] = useState(item?.nombre ?? "");
  const [moneda, setMoneda] = useState<"UF" | "CLP">(item?.moneda ?? "UF");
  const [valorTexto, setValorTexto] = useState(item ? item.valor.toLocaleString("es-CL", { maximumFractionDigits: 2 }) : "");
  const [dueno, setDueno] = useState<number | null>(item?.persona_id ?? null);
  const [propiedadId, setPropiedadId] = useState<number | null>(item?.propiedad_id ?? null);
  const [cuotas, setCuotas] = useState(item?.cuotas_restantes ? String(item.cuotas_restantes) : "");
  const [detalle, setDetalle] = useState(item?.detalle ?? "");
  const [opcional, setOpcional] = useState(item?.opcional ?? false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tipo = CLASES.find((c) => c.valor === clase)!.tipo;
  const valor = Number(valorTexto.replace(/\./g, "").replace(",", ".")) || 0;

  async function guardar() {
    if (!nombre.trim()) return setError("Ponle un nombre.");
    setGuardando(true);
    const datos: Partial<PatrimonioItem> = {
      tipo,
      clase,
      nombre: nombre.trim(),
      moneda,
      valor: moneda === "CLP" ? Math.round(valor) : Math.round(valor * 100) / 100,
      persona_id: dueno,
      propiedad_id: clase === "HIPOTECA" ? propiedadId : null,
      cuotas_restantes: tipo === "DEUDA" && cuotas ? Number(cuotas) : null,
      detalle: detalle.trim() || null,
      opcional,
      actualizado_en: new Date().toISOString(),
    };
    if (!item || item.valor !== datos.valor || item.moneda !== moneda) datos.valor_fecha = new Date().toISOString().slice(0, 10);
    const { error: e } = item
      ? await supabase.from("patrimonio_items").update(datos).eq("id", item.id)
      : await supabase.from("patrimonio_items").insert({ ...datos, orden: 99 });
    setGuardando(false);
    if (e) return setError(e.message);
    onListo();
  }

  async function quitar() {
    if (!item || !window.confirm(`¿Quitar "${item.nombre}" del patrimonio?`)) return;
    setGuardando(true);
    const { error: e } = await supabase.from("patrimonio_items").update({ activo: false }).eq("id", item.id);
    setGuardando(false);
    if (e) return setError(e.message);
    onListo();
  }

  const campo = "mt-1 w-full rounded-xl border border-sand bg-white px-3 py-2.5 text-base text-ink";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" onClick={onCerrar}>
      <div
        className="max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-3xl bg-cream p-4 pb-8 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <p className="text-base font-semibold text-ink">{item ? item.nombre : "Agregar al patrimonio"}</p>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="px-2 text-lg text-taupe">
            ✕
          </button>
        </div>

        {!item && (
          <div className="flex flex-wrap gap-1.5">
            {CLASES.map((c) => (
              <button
                key={c.valor}
                type="button"
                onClick={() => setClase(c.valor)}
                className={`rounded-full px-3 py-1 text-xs ${clase === c.valor ? "bg-ink text-white" : "bg-white text-taupe ring-1 ring-sand"}`}
              >
                {c.etiqueta}
              </button>
            ))}
          </div>
        )}

        <label className="block text-xs text-taupe">
          Nombre
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo} />
        </label>

        <div>
          <span className="text-xs text-taupe">{tipo === "DEUDA" ? "Cuánto se debe hoy" : "Cuánto vale hoy"}</span>
          <div className="mt-1 flex gap-2">
            <div className="flex shrink-0 overflow-hidden rounded-xl ring-1 ring-sand">
              {(["UF", "CLP"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMoneda(m)}
                  className={`w-11 text-sm ${moneda === m ? "bg-ink text-white" : "bg-white text-taupe"}`}
                >
                  {m === "UF" ? "UF" : "$"}
                </button>
              ))}
            </div>
            <input
              inputMode="decimal"
              value={valorTexto}
              onChange={(e) => setValorTexto(e.target.value.replace(/[^0-9.,]/g, ""))}
              placeholder={moneda === "UF" ? "Ej: 2.750" : "Ej: 5.000.000"}
              className="w-full rounded-xl border border-sand bg-white px-3 py-2.5 text-base text-ink"
            />
          </div>
          {item && <p className="mt-1 text-[11px] text-taupe/80">Último valor ingresado el {fechaCorta(item.valor_fecha)}</p>}
        </div>

        <div>
          <span className="text-xs text-taupe">¿De quién es?</span>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {[...personas.map((p) => ({ id: p.id as number | null, nombre: p.nombre })), { id: null, nombre: "De los dos" }].map((p) => (
              <button
                key={String(p.id)}
                type="button"
                onClick={() => setDueno(p.id)}
                className={`rounded-full px-3 py-1.5 text-sm ${dueno === p.id ? "bg-clay text-white" : "bg-white text-taupe ring-1 ring-sand"}`}
              >
                {p.nombre}
              </button>
            ))}
          </div>
        </div>

        {clase === "HIPOTECA" && (
          <label className="block text-xs text-taupe">
            ¿De qué propiedad?
            <select value={propiedadId ?? ""} onChange={(e) => setPropiedadId(e.target.value ? Number(e.target.value) : null)} className={campo}>
              <option value="">(ninguna)</option>
              {propiedades.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </label>
        )}

        {tipo === "DEUDA" && (
          <label className="block text-xs text-taupe">
            Cuotas que quedan (opcional)
            <input inputMode="numeric" value={cuotas} onChange={(e) => setCuotas(e.target.value.replace(/[^0-9]/g, ""))} className={campo} />
          </label>
        )}

        <label className="block text-xs text-taupe">
          Nota (opcional)
          <input value={detalle} onChange={(e) => setDetalle(e.target.value)} className={campo} />
        </label>

        <label className="flex items-center gap-2 text-xs text-taupe">
          <input type="checkbox" checked={opcional} onChange={(e) => setOpcional(e.target.checked)} className="accent-clay" />
          Permitir ver el patrimonio sin esto (como el CAE)
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="w-full rounded-2xl bg-clay py-3 text-base font-semibold text-white disabled:opacity-50"
        >
          {guardando ? "Guardando..." : "Guardar"}
        </button>
        {item && (
          <button type="button" onClick={quitar} disabled={guardando} className="w-full py-1 text-sm text-red-700 underline">
            Quitar del patrimonio
          </button>
        )}
      </div>
    </div>
  );
}
