// Valor de la UF de hoy (mindicador.cl, datos del Banco Central).
// Se guarda en cache 6 horas; si el servicio no responde, la app usa la
// ultima UF conocida.
export const revalidate = 21600;

export async function GET() {
  try {
    const r = await fetch("https://mindicador.cl/api/uf", { next: { revalidate: 21600 } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const datos = (await r.json()) as { serie?: { fecha: string; valor: number }[] };
    const hoy = datos.serie?.[0];
    if (!hoy || !(hoy.valor > 0)) throw new Error("respuesta sin UF");
    return Response.json({ ok: true, valor: hoy.valor, fecha: hoy.fecha.slice(0, 10) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "error" }, { status: 502 });
  }
}
