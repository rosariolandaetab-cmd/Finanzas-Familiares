import { createClient } from "@supabase/supabase-js";

// Despertador: Vercel llama esta ruta una vez al dia (vercel.json) y hace una
// consulta minima, para que Supabase no pause el proyecto por inactividad.
export const dynamic = "force-dynamic";

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const clave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !clave) return Response.json({ ok: false, error: "faltan variables de Supabase" }, { status: 500 });

  const { data, error } = await createClient(url, clave).rpc("ping");
  if (error) return Response.json({ ok: false, error: error.message }, { status: 502 });
  return Response.json({ ok: true, categorias: data });
}
