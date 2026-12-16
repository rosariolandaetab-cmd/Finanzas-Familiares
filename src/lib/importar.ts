// Lectura de cartolas (Excel o CSV) y sugerencias para importarlas.

import type { Categoria } from "@/types/database";

export type Celda = string | number | boolean | Date | null;

// ---------- leer el archivo ----------

export async function leerArchivo(archivo: File): Promise<Celda[][]> {
  const nombre = archivo.name.toLowerCase();
  if (nombre.endsWith(".xlsx")) {
    const { default: readXlsxFile } = await import("read-excel-file");
    return (await readXlsxFile(archivo)) as Celda[][];
  }
  if (nombre.endsWith(".xls")) {
    throw new Error("El formato .xls antiguo no se puede leer. Abrelo en Excel y guardalo como .xlsx o .csv.");
  }
  return leerCsv(await archivo.text());
}

function leerCsv(texto: string): Celda[][] {
  const lineas = texto.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lineas.length === 0) return [];
  // separador: el que mas aparece en las primeras lineas
  const muestra = lineas.slice(0, 5).join("\n");
  const separador = [";", ",", "\t"].sort((a, b) => muestra.split(b).length - muestra.split(a).length)[0];
  return lineas.map((linea) => {
    const celdas: string[] = [];
    let actual = "";
    let entreComillas = false;
    for (let i = 0; i < linea.length; i++) {
      const c = linea[i];
      if (c === '"') {
        if (entreComillas && linea[i + 1] === '"') {
          actual += '"';
          i++;
        } else entreComillas = !entreComillas;
      } else if (c === separador && !entreComillas) {
        celdas.push(actual);
        actual = "";
      } else actual += c;
    }
    celdas.push(actual);
    return celdas.map((x) => x.trim());
  });
}

// ---------- interpretar celdas ----------

const aISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function interpretarFecha(valor: Celda): string | null {
  if (valor === null || valor === "" || typeof valor === "boolean") return null;
  if (valor instanceof Date) {
    // las fechas de Excel llegan a medianoche UTC
    return `${valor.getUTCFullYear()}-${String(valor.getUTCMonth() + 1).padStart(2, "0")}-${String(valor.getUTCDate()).padStart(2, "0")}`;
  }
  if (typeof valor === "number") {
    if (valor < 20000 || valor > 80000) return null;
    return aISO(new Date(Math.round((valor - 25569) * 86400000) + new Date().getTimezoneOffset() * 60000));
  }
  const t = valor.trim();
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return valida(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) return valida(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  // "15/11" sin año: el año en curso (o el pasado si quedaria en el futuro)
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const hoy = new Date();
    const conEsteAnio = valida(hoy.getFullYear(), +m[2], +m[1]);
    if (conEsteAnio && conEsteAnio <= aISO(hoy)) return conEsteAnio;
    return valida(hoy.getFullYear() - 1, +m[2], +m[1]);
  }
  return null;
}

function valida(anio: number, mes: number, dia: number): string | null {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || anio < 2000 || anio > 2100) return null;
  const d = new Date(anio, mes - 1, dia);
  if (d.getMonth() !== mes - 1) return null;
  return aISO(d);
}

// "$12.345" / "-12.345" / "12,345.00" / "(12.345)" -> numero entero de pesos
export function interpretarMonto(valor: Celda): number | null {
  if (valor === null || valor === "" || typeof valor === "boolean" || valor instanceof Date) return null;
  if (typeof valor === "number") return Math.round(valor);
  let t = valor.trim();
  const negativo = /^-|^\(.*\)$|-$/.test(t);
  t = t.replace(/[^0-9.,]/g, "");
  if (!t) return null;
  // decimales (1 o 2 cifras al final): los pesos no los usan, se descartan
  t = t.replace(/[.,]\d{1,2}$/, "");
  const n = Number(t.replace(/[.,]/g, ""));
  if (!Number.isFinite(n)) return null;
  return negativo ? -n : n;
}

// ---------- detectar columnas ----------

export type Columnas = { fila: number; fecha: number; descripcion: number; cargo: number; abono: number | null };

const texto = (c: Celda) => (typeof c === "string" ? c.toLowerCase() : "");

export function detectarColumnas(filas: Celda[][]): Columnas {
  // fila de titulos: la primera (de las 30 primeras) que nombra fecha y monto
  for (let i = 0; i < Math.min(filas.length, 30); i++) {
    const f = filas[i].map(texto);
    const fecha = f.findIndex((c) => c.includes("fecha"));
    const cargo = f.findIndex((c) => /cargo|monto|importe|valor|débito|debito|giro/.test(c) && !/saldo/.test(c));
    if (fecha >= 0 && cargo >= 0) {
      const descripcion = f.findIndex((c) => /descrip|detalle|glosa|concepto|comercio|movimiento|nombre/.test(c));
      const abono = f.findIndex((c, j) => j !== cargo && /abono|crédito|credito|depósito|deposito/.test(c));
      return {
        fila: i + 1,
        fecha,
        cargo,
        abono: abono >= 0 ? abono : null,
        descripcion: descripcion >= 0 ? descripcion : f.findIndex((_, j) => j !== fecha && j !== cargo),
      };
    }
  }
  // sin titulos: se adivina por el contenido de la primera fila con fecha
  for (let i = 0; i < Math.min(filas.length, 30); i++) {
    const f = filas[i];
    const fecha = f.findIndex((c) => interpretarFecha(c) !== null);
    if (fecha < 0) continue;
    const cargo = f.findIndex(
      (c, j) =>
        j !== fecha &&
        interpretarMonto(c) !== null &&
        (typeof c === "number" || (typeof c === "string" && /^[-$(]?\s*\$?\s*[\d.,]+\)?-?$/.test(c.trim())))
    );
    const descripcion = f.findIndex((c, j) => j !== fecha && j !== cargo && typeof c === "string" && /[a-z]/i.test(c));
    return { fila: i, fecha, cargo: Math.max(cargo, 0), abono: null, descripcion: Math.max(descripcion, 0) };
  }
  return { fila: 0, fecha: 0, descripcion: 1, cargo: 2, abono: null };
}

// ---------- sugerir categoria ----------

export function normalizarDescripcion(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const palabras = (s: string) => normalizarDescripcion(s).split(" ").filter((p) => p.length >= 3);

// reglas por palabra clave cuando el historial no alcanza (codigo de categoria)
const REGLAS: [RegExp, string][] = [
  [/uber ?eats|rappi|pedidos ?ya|justo|cornershop|pedidos/, "VA-07"],
  [/lider|jumbo|unimarc|tottus|santa isabel|acuenta|oxxo|ok market|kiosko|supermerc|super\b/, "VA-01"],
  [/copec|shell|petrobras|aramco|enex|bencin|combustible/, "VA-02"],
  [/estacion|parking|uber|cabify|didi|metro|bip|autopista|peaje|costanera|vespucio|tag\b|transporte/, "VA-05"],
  [/starbucks|cafe|restaur|mcdonald|burger|sushi|pizza|bar\b|helad|almuerzo/, "VA-06"],
  [/farmac|cruz verde|salcobrand|ahumada|clinic|dentist|medic|kine|isapre|laborat|salud/, "VA-09"],
  [/netflix|spotify|hbo|max\b|disney|prime video|youtube|apple|icloud|google one/, "FI-09"],
  [/sodimac|easy|homecenter|ferreter|construmart/, "VA-13"],
];

export type Historial = { descripcion: string; categoria_id: number }[];

export function crearSugeridor(historial: Historial, categorias: Categoria[]) {
  const porCodigo = new Map(categorias.map((c) => [c.codigo, c]));
  const exactas = new Map<string, Map<number, number>>();
  const porPalabra = new Map<string, Map<number, number>>();
  const sumar = (mapa: Map<string, Map<number, number>>, clave: string, cat: number) => {
    const m = mapa.get(clave) ?? new Map<number, number>();
    m.set(cat, (m.get(cat) ?? 0) + 1);
    mapa.set(clave, m);
  };
  for (const h of historial) {
    const norm = normalizarDescripcion(h.descripcion);
    if (!norm) continue;
    sumar(exactas, norm, h.categoria_id);
    for (const p of new Set(palabras(h.descripcion))) sumar(porPalabra, p, h.categoria_id);
  }
  const mejor = (m: Map<number, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return (descripcion: string, tipo: "GASTO" | "INGRESO"): number | null => {
    const validas = new Set(categorias.filter((c) => c.tipo === tipo).map((c) => c.id));
    const norm = normalizarDescripcion(descripcion);
    const exacta = exactas.get(norm);
    if (exacta) {
      const id = mejor(new Map([...exacta].filter(([c]) => validas.has(c))));
      if (id) return id;
    }
    const puntaje = new Map<number, number>();
    for (const p of palabras(descripcion)) {
      const m = porPalabra.get(p);
      if (!m) continue;
      const total = [...m.values()].reduce((a, b) => a + b, 0);
      for (const [cat, veces] of m) if (validas.has(cat)) puntaje.set(cat, (puntaje.get(cat) ?? 0) + veces / total);
    }
    // un comercio conocido (Lider, Copec, Uber Eats...) manda sobre las
    // palabras sueltas, que pueden ser una comuna ("Providencia")
    if (tipo === "GASTO") {
      for (const [regla, codigo] of REGLAS) {
        const cat = porCodigo.get(codigo);
        if (cat && validas.has(cat.id) && regla.test(norm)) return cat.id;
      }
    }
    const porHistorial = mejor(puntaje);
    return porHistorial && (puntaje.get(porHistorial) ?? 0) >= 0.5 ? porHistorial : null;
  };
}

// ---------- id estable por fila ----------
// Importar dos veces el mismo archivo no duplica: cada fila genera siempre el
// mismo id y registrar_movimiento ignora un id que ya existe.
export async function idEstable(partes: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(partes)));
  const b = hash.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
