"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { formatoPesos } from "@/lib/formato";
import {
  crearSugeridor,
  detectarColumnas,
  idEstable,
  interpretarFecha,
  interpretarMonto,
  leerArchivo,
  type Celda,
  type Columnas,
} from "@/lib/importar";
import type { Categoria, Cuenta } from "@/types/database";

type Fila = {
  clave: string;
  fecha: string;
  descripcion: string;
  monto: number;
  tipo: "GASTO" | "INGRESO";
  categoriaId: number | null;
  incluir: boolean;
  duplicado: string | null;
  estado: "NUEVA" | "IMPORTADA" | "ERROR";
};

type Filtro = "TODAS" | "SIN_CATEGORIA" | "DUPLICADAS";

function etiquetaCuenta(c: Cuenta) {
  if (c.tipo === "TARJETA_CREDITO") return `Tarjeta ${c.banco ?? c.nombre} •${c.ultimos4 ?? ""}`;
  return c.tipo === "CORRIENTE" ? `${c.nombre} (débito)` : c.nombre;
}

const diasEntre = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

function sumarDias(fecha: string, dias: number) {
  const d = new Date(`${fecha}T12:00:00`);
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

export default function ImportarPage() {
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [cuentaId, setCuentaId] = useState<number | null>(null);
  const [nombreArchivo, setNombreArchivo] = useState("");
  const [crudas, setCrudas] = useState<Celda[][]>([]);
  const [columnas, setColumnas] = useState<Columnas | null>(null);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [filtro, setFiltro] = useState<Filtro>("TODAS");
  const [error, setError] = useState<string | null>(null);
  const [procesando, setProcesando] = useState(false);
  const [progreso, setProgreso] = useState<{ hechas: number; total: number } | null>(null);
  const [resultado, setResultado] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data: cats }, { data: cts }] = await Promise.all([
        supabase.from("categorias").select("*").eq("activa", true).order("orden"),
        supabase.from("cuentas").select("*").eq("activa", true).order("id"),
      ]);
      setCategorias(cats ?? []);
      setCuentas((cts ?? []).filter((c) => c.tipo === "CORRIENTE" || c.tipo === "TARJETA_CREDITO"));
    })();
  }, []);

  const cuenta = cuentas.find((c) => c.id === cuentaId) ?? null;
  const esTarjeta = cuenta?.tipo === "TARJETA_CREDITO";

  async function elegirArchivo(archivo: File | undefined) {
    if (!archivo) return;
    setError(null);
    setResultado(null);
    setFilas([]);
    setNombreArchivo(archivo.name);
    try {
      const datos = await leerArchivo(archivo);
      if (datos.length === 0) throw new Error("El archivo esta vacio.");
      setCrudas(datos);
      setColumnas(detectarColumnas(datos));
    } catch (e) {
      setCrudas([]);
      setColumnas(null);
      setError(e instanceof Error ? e.message : "No se pudo leer el archivo.");
    }
  }

  // cada vez que cambia el archivo o las columnas elegidas, se arma la lista
  useEffect(() => {
    if (!columnas || crudas.length === 0 || categorias.length === 0) return;
    let cancelado = false;
    (async () => {
      setProcesando(true);
      const base: Omit<Fila, "categoriaId" | "duplicado" | "clave">[] = [];
      for (const f of crudas.slice(columnas.fila)) {
        const fecha = interpretarFecha(f[columnas.fecha] ?? null);
        if (!fecha) continue;
        const cargo = interpretarMonto(f[columnas.cargo] ?? null) ?? 0;
        const abono = columnas.abono !== null ? interpretarMonto(f[columnas.abono] ?? null) ?? 0 : 0;
        // con columna de abonos: cargo = gasto, abono = ingreso.
        // con una sola columna: positivo = gasto, negativo = abono/pago
        let monto = 0;
        let tipo: "GASTO" | "INGRESO" = "GASTO";
        if (cargo !== 0) {
          monto = Math.abs(cargo);
          tipo = cargo > 0 || columnas.abono !== null ? "GASTO" : "INGRESO";
        } else if (abono !== 0) {
          monto = Math.abs(abono);
          tipo = "INGRESO";
        }
        if (monto === 0) continue;
        const descripcion = String(f[columnas.descripcion] ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
        // en la tarjeta, los abonos suelen ser el pago de la tarjeta: no se importan
        base.push({ fecha, descripcion, monto, tipo, incluir: !(tipo === "INGRESO" && esTarjeta), estado: "NUEVA" });
      }
      if (base.length === 0) {
        if (!cancelado) {
          setFilas([]);
          setError("No encontre movimientos con fecha y monto. Revisa que columnas son cuales.");
          setProcesando(false);
        }
        return;
      }
      setError(null);

      const fechas = base.map((b) => b.fecha).sort();
      const [{ data: historial }, { data: existentes }] = await Promise.all([
        supabase
          .from("movimientos")
          .select("categoria_id, comentario")
          .not("comentario", "is", null)
          .order("fecha_compra", { ascending: false })
          .limit(3000),
        supabase
          .from("movimientos")
          .select("id, fecha_compra, monto, comentario")
          .gte("fecha_compra", sumarDias(fechas[0], -3))
          .lte("fecha_compra", sumarDias(fechas[fechas.length - 1], 3)),
      ]);
      const sugerir = crearSugeridor(
        (historial ?? []).map((h) => ({ descripcion: h.comentario ?? "", categoria_id: h.categoria_id })),
        categorias
      );
      // cada movimiento ya anotado puede "explicar" solo una fila del archivo
      const libres = [...(existentes ?? [])];
      const vistas = new Map<string, number>();
      const resultado: Fila[] = base.map((b) => {
        const i = libres.findIndex((m) => m.monto === b.monto && diasEntre(m.fecha_compra, b.fecha) <= 3);
        let duplicado: string | null = null;
        if (i >= 0) {
          const m = libres.splice(i, 1)[0];
          duplicado = `Ya anotado el ${m.fecha_compra.slice(8, 10)}/${m.fecha_compra.slice(5, 7)}${m.comentario ? ` (${m.comentario})` : ""}`;
        }
        // dos compras identicas el mismo dia son legitimas: se numeran
        const base1 = `${b.fecha}|${b.monto}|${b.descripcion.toLowerCase()}`;
        const n = (vistas.get(base1) ?? 0) + 1;
        vistas.set(base1, n);
        return {
          ...b,
          clave: `${base1}|${n}`,
          categoriaId: sugerir(b.descripcion, b.tipo),
          duplicado,
          incluir: b.incluir && !duplicado,
        };
      });
      if (!cancelado) {
        setFilas(resultado);
        setFiltro("TODAS");
        setProcesando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
    // esTarjeta se lee solo al armar la lista: cambiar la cuenta despues no borra lo revisado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnas, crudas, categorias]);

  const categoriasPorTipo = useMemo(() => {
    const armar = (tipo: "GASTO" | "INGRESO") => {
      const grupos = new Map<string, Categoria[]>();
      for (const c of categorias.filter((x) => x.tipo === tipo)) grupos.set(c.grupo, [...(grupos.get(c.grupo) ?? []), c]);
      return [...grupos.entries()];
    };
    return { GASTO: armar("GASTO"), INGRESO: armar("INGRESO") };
  }, [categorias]);

  const nuevas = filas.filter((f) => f.estado !== "IMPORTADA");
  const elegidas = nuevas.filter((f) => f.incluir);
  const sinCategoria = elegidas.filter((f) => f.categoriaId === null).length;
  const duplicadas = nuevas.filter((f) => f.duplicado).length;
  const totalGastos = elegidas.filter((f) => f.tipo === "GASTO").reduce((a, f) => a + f.monto, 0);
  const totalIngresos = elegidas.filter((f) => f.tipo === "INGRESO").reduce((a, f) => a + f.monto, 0);

  const visibles = nuevas.filter((f) =>
    filtro === "SIN_CATEGORIA" ? f.incluir && f.categoriaId === null : filtro === "DUPLICADAS" ? !!f.duplicado : true
  );

  function cambiar(clave: string, cambios: Partial<Fila>) {
    setFilas((prev) => prev.map((f) => (f.clave === clave ? { ...f, ...cambios } : f)));
  }

  async function importar() {
    if (!cuenta || elegidas.length === 0 || sinCategoria > 0) return;
    setProcesando(true);
    setProgreso({ hechas: 0, total: elegidas.length });
    let hechas = 0;
    let fallo: string | null = null;
    for (const f of elegidas) {
      const enTarjeta = cuenta.tipo === "TARJETA_CREDITO" && f.tipo === "GASTO";
      const { error: err } = await supabase.rpc("registrar_movimiento", {
        p: {
          id: await idEstable(`importacion|${cuenta.id}|${f.clave}`),
          fecha_compra: f.fecha,
          fecha_caja: enTarjeta ? null : f.fecha,
          categoria_id: f.categoriaId!,
          monto: f.monto,
          cuenta_id: enTarjeta ? cuenta.id : cuentas.find((c) => c.tipo === "CORRIENTE")?.id ?? cuenta.id,
          estado: enTarjeta ? "PENDIENTE" : "PAGADO",
          comentario: f.descripcion || null,
          origen: "IMPORTACION",
          creado_por: null,
        },
      });
      if (err) {
        fallo = `${f.descripcion || f.fecha}: ${err.message}`;
        cambiar(f.clave, { estado: "ERROR" });
        break;
      }
      hechas++;
      cambiar(f.clave, { estado: "IMPORTADA" });
      setProgreso({ hechas, total: elegidas.length });
    }
    setProcesando(false);
    setProgreso(null);
    setResultado(
      fallo
        ? `Se importaron ${hechas} de ${elegidas.length}. Se detuvo en "${fallo}". Puedes reintentar: lo ya importado no se repite.`
        : `Listo: se importaron ${hechas} movimiento${hechas === 1 ? "" : "s"}.`
    );
  }

  const columnasDisponibles = useMemo(() => {
    if (!columnas) return [];
    const titulos = columnas.fila > 0 ? crudas[columnas.fila - 1] : [];
    const ejemplo = crudas[columnas.fila] ?? [];
    const ancho = Math.max(...crudas.slice(0, 40).map((f) => f.length));
    return Array.from({ length: ancho }, (_, i) => {
      const t = titulos[i] ? String(titulos[i]) : `Columna ${i + 1}`;
      const e = ejemplo[i] instanceof Date ? interpretarFecha(ejemplo[i]) : ejemplo[i];
      return { i, etiqueta: e !== null && e !== undefined && e !== "" ? `${t} (ej: ${String(e).slice(0, 18)})` : t };
    });
  }, [columnas, crudas]);

  return (
    <div className="mx-auto max-w-md space-y-4 p-4">
      <div>
        <h1 className="text-xl font-semibold text-ink">Importar cartola</h1>
        <p className="text-sm text-taupe">
          Sube el Excel o CSV del banco o de la tarjeta. Te sugiero la categoria de cada movimiento y te aviso cuales
          ya estan anotados.
        </p>
      </div>

      <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-sand">
        <div>
          <label className="mb-1 block text-sm font-medium text-taupe">1. ¿De donde es la cartola?</label>
          <div className="flex flex-wrap gap-2">
            {cuentas.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCuentaId(c.id)}
                disabled={filas.length > 0}
                className={`rounded-full px-3 py-1.5 text-sm ${
                  cuentaId === c.id ? "bg-clay text-white" : "bg-cream text-taupe ring-1 ring-sand"
                } disabled:opacity-60`}
              >
                {etiquetaCuenta(c)}
              </button>
            ))}
          </div>
        </div>

        {cuentaId !== null && (
          <div>
            <label className="mb-1 block text-sm font-medium text-taupe">2. Archivo (.xlsx o .csv)</label>
            <input
              type="file"
              accept=".xlsx,.csv,.txt,.xls"
              onChange={(e) => elegirArchivo(e.target.files?.[0])}
              className="block w-full text-sm text-taupe file:mr-3 file:rounded-full file:border-0 file:bg-clay file:px-4 file:py-2 file:text-sm file:font-medium file:text-white"
            />
            {nombreArchivo && filas.length > 0 && (
              <p className="mt-1 text-xs text-taupe/70">
                {nombreArchivo}: {filas.length} movimientos encontrados
              </p>
            )}
          </div>
        )}

        {columnas && columnasDisponibles.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-taupe">¿Las columnas no calzan? Elígelas aquí</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(
                [
                  ["fecha", "Fecha"],
                  ["descripcion", "Descripción"],
                  ["cargo", "Monto / cargos"],
                  ["abono", "Abonos (opcional)"],
                ] as const
              ).map(([campo, etiqueta]) => (
                <label key={campo} className="block text-xs text-taupe">
                  {etiqueta}
                  <select
                    value={columnas[campo] ?? ""}
                    onChange={(e) =>
                      setColumnas({ ...columnas, [campo]: e.target.value === "" ? null : Number(e.target.value) })
                    }
                    className="mt-0.5 w-full rounded-lg border border-sand bg-white px-1 py-1 text-xs"
                  >
                    {campo === "abono" && <option value="">(no hay)</option>}
                    {columnasDisponibles.map((c) => (
                      <option key={c.i} value={c.i}>
                        {c.etiqueta}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </details>
        )}
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {procesando && !progreso && <p className="text-center text-sm text-taupe/70">Revisando...</p>}

      {filas.length > 0 && (
        <>
          <div className="rounded-2xl bg-white p-3 text-sm ring-1 ring-sand">
            <p className="text-ink">
              <span className="font-medium">{elegidas.length}</span> para importar
              {totalGastos > 0 && <> · gastos {formatoPesos(totalGastos)}</>}
              {totalIngresos > 0 && <> · ingresos {formatoPesos(totalIngresos)}</>}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(
                [
                  ["TODAS", `Todas (${nuevas.length})`],
                  ["SIN_CATEGORIA", `Sin categoría (${sinCategoria})`],
                  ["DUPLICADAS", `Ya anotadas (${duplicadas})`],
                ] as const
              ).map(([valor, etiqueta]) => (
                <button
                  key={valor}
                  type="button"
                  onClick={() => setFiltro(valor)}
                  className={`rounded-full px-3 py-1 text-xs ${
                    filtro === valor ? "bg-ink text-white" : "bg-cream text-taupe ring-1 ring-sand"
                  }`}
                >
                  {etiqueta}
                </button>
              ))}
            </div>
          </div>

          <ul className="space-y-2">
            {visibles.map((f) => (
              <li
                key={f.clave}
                className={`rounded-2xl bg-white p-3 ring-1 ${f.estado === "ERROR" ? "ring-red-300" : "ring-sand"} ${
                  f.incluir ? "" : "opacity-60"
                }`}
              >
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={f.incluir}
                    onChange={(e) => cambiar(f.clave, { incluir: e.target.checked })}
                    className="mt-1.5 h-5 w-5 accent-clay"
                    aria-label="Importar este movimiento"
                  />
                  <div className="min-w-0 flex-1">
                    <input
                      type="text"
                      value={f.descripcion}
                      onChange={(e) => cambiar(f.clave, { descripcion: e.target.value })}
                      className="w-full rounded-lg border border-transparent px-1 py-0.5 text-sm font-medium text-ink focus:border-sand"
                      aria-label="Comentario"
                    />
                    <p className="px-1 text-xs text-taupe">
                      {f.fecha.slice(8, 10)}/{f.fecha.slice(5, 7)}/{f.fecha.slice(0, 4)} ·{" "}
                      <span className={f.tipo === "INGRESO" ? "text-emerald-700" : "text-ink"}>
                        {f.tipo === "INGRESO" ? "+" : ""}
                        {formatoPesos(f.monto)}
                      </span>
                      {f.tipo === "INGRESO" && " (abono)"}
                    </p>
                    <select
                      value={f.categoriaId ?? ""}
                      onChange={(e) => cambiar(f.clave, { categoriaId: e.target.value ? Number(e.target.value) : null })}
                      className={`mt-1.5 w-full rounded-lg border bg-white px-2 py-1.5 text-sm ${
                        f.categoriaId === null && f.incluir ? "border-amber-400" : "border-sand"
                      }`}
                    >
                      <option value="">Elige categoría...</option>
                      {categoriasPorTipo[f.tipo].map(([grupo, cats]) => (
                        <optgroup key={grupo} label={grupo}>
                          {cats.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nombre}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {f.duplicado && <p className="mt-1 px-1 text-xs text-amber-700">⚠ {f.duplicado}</p>}
                  </div>
                </div>
              </li>
            ))}
            {visibles.length === 0 && <li className="py-4 text-center text-sm text-taupe/70">Nada por aqui.</li>}
          </ul>

          <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] -mx-4 space-y-1 bg-cream px-4 pb-2 pt-2">
            {sinCategoria > 0 && (
              <p className="rounded-xl bg-amber-50 px-3 py-1.5 text-center text-xs text-amber-800">
                Falta elegir categoría en {sinCategoria} movimiento{sinCategoria === 1 ? "" : "s"} (o desmárcalos)
              </p>
            )}
            <button
              type="button"
              onClick={importar}
              disabled={procesando || elegidas.length === 0 || sinCategoria > 0}
              className="w-full rounded-2xl bg-clay py-3.5 text-base font-semibold text-white shadow-lg disabled:bg-sand disabled:text-taupe disabled:shadow-none"
            >
              {progreso
                ? `Importando ${progreso.hechas} de ${progreso.total}...`
                : `Importar ${elegidas.length} movimiento${elegidas.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </>
      )}

      {resultado && (
        <div className="rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-800">
          {resultado}{" "}
          <Link href="/historial" className="underline">
            Ver en Historial
          </Link>
        </div>
      )}

      <p className="text-[11px] text-taupe/70">
        Los gastos de tarjeta quedan como pendientes de pago (se pagan con &quot;Pagar tarjeta&quot;); los de la cuenta
        corriente quedan pagados. Si importas el mismo archivo dos veces no se duplica nada.
      </p>
    </div>
  );
}
