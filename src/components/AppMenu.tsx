"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { tieneCuentasPersonales } from "@/lib/personal";

const ITEMS = [
  { href: "/", etiqueta: "Registrar" },
  { href: "/mes", etiqueta: "Mes" },
  { href: "/presupuesto", etiqueta: "Presupuesto" },
  { href: "/historial", etiqueta: "Historial" },
  { href: "/analisis", etiqueta: "Analisis" },
  { href: "/inversion", etiqueta: "Inversion" },
  { href: "/patrimonio", etiqueta: "Patrimonio" },
  { href: "/importar", etiqueta: "Importar" },
];

const ITEMS_PERSONALES = [
  { href: "/personal", etiqueta: "Registrar" },
  { href: "/personal/mes", etiqueta: "Mes" },
  { href: "/personal/historial", etiqueta: "Historial" },
];

function esActivo(href: string, pathname: string) {
  if (href === "/" || href === "/personal") return pathname === href;
  return pathname.startsWith(href);
}

export function AppMenu({ nombreUsuario }: { nombreUsuario: string }) {
  const pathname = usePathname();
  const [abierto, setAbierto] = useState(false);
  const [conCuentasPersonales, setConCuentasPersonales] = useState(false);

  useEffect(() => {
    tieneCuentasPersonales().then(setConCuentasPersonales);
  }, []);

  useEffect(() => {
    setAbierto(false);
  }, [pathname]);

  const enPersonal = pathname.startsWith("/personal");

  return (
    <>
      <BarraInferior pathname={pathname} enPersonal={enPersonal} onMas={() => setAbierto(true)} />

      {abierto && (
        <div className="fixed inset-0 z-40 flex flex-col bg-ink p-6">
          <div className="mx-auto flex w-full max-w-md items-center justify-between">
            <span className="text-lg font-semibold text-white">Finanzas Familiares</span>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              aria-label="Cerrar menu"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-xl text-ink"
            >
              ✕
            </button>
          </div>

          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 overflow-y-auto py-6">
            <SeccionMenu
              titulo={conCuentasPersonales ? "Familia" : null}
              items={ITEMS}
              pathname={enPersonal ? "" : pathname}
            />
            {conCuentasPersonales && (
              <SeccionMenu titulo={nombreUsuario} items={ITEMS_PERSONALES} pathname={enPersonal ? pathname : ""} />
            )}
          </div>

          <CrearContrasena />

          <div className="mx-auto flex w-full max-w-md items-center justify-between text-sm text-white/60">
            <span>{nombreUsuario}</span>
            <button
              type="button"
              onClick={() => {
                if (confirm("¿Cerrar sesion?")) supabase.auth.signOut();
              }}
              className="underline"
            >
              Salir
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function SeccionMenu({
  titulo,
  items,
  pathname,
}: {
  titulo: string | null;
  items: { href: string; etiqueta: string }[];
  pathname: string;
}) {
  return (
    <div>
      {titulo && <p className="mb-2 text-xs font-medium uppercase tracking-wide text-white/50">{titulo}</p>}
      <div className="grid grid-cols-3 gap-3">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`flex aspect-square flex-col items-center justify-center rounded-2xl text-center text-sm font-semibold ${
              esActivo(item.href, pathname) ? "bg-clay text-white" : "bg-white text-ink"
            }`}
          >
            {item.etiqueta}
          </Link>
        ))}
      </div>
    </div>
  );
}

// Con contraseña se entra desde la app de la pantalla de inicio y la sesion
// queda guardada ahi (el link del correo abre el navegador, que es aparte).
function CrearContrasena() {
  const [abierto, setAbierto] = useState(false);
  const [contrasena, setContrasena] = useState("");
  const [repetir, setRepetir] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);

  async function guardar() {
    if (contrasena.length < 6) return setMensaje("Debe tener al menos 6 caracteres.");
    if (contrasena !== repetir) return setMensaje("Las dos contraseñas no coinciden.");
    setGuardando(true);
    const { error } = await supabase.auth.updateUser({ password: contrasena });
    setGuardando(false);
    if (error) return setMensaje(`No se pudo guardar: ${error.message}`);
    setMensaje("Contraseña guardada ✓ Ya puedes entrar con ella desde la app.");
    setContrasena("");
    setRepetir("");
  }

  if (!abierto) {
    return (
      <div className="mx-auto mb-3 w-full max-w-md text-sm">
        <button type="button" onClick={() => setAbierto(true)} className="text-white/60 underline">
          Crear o cambiar contraseña
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto mb-3 w-full max-w-md space-y-2 rounded-2xl bg-white/10 p-3 text-sm">
      <input
        type="password"
        autoComplete="new-password"
        placeholder="Nueva contraseña"
        value={contrasena}
        onChange={(e) => setContrasena(e.target.value)}
        className="w-full rounded-xl px-3 py-2 text-ink"
      />
      <input
        type="password"
        autoComplete="new-password"
        placeholder="Repetir contraseña"
        value={repetir}
        onChange={(e) => setRepetir(e.target.value)}
        className="w-full rounded-xl px-3 py-2 text-ink"
      />
      {mensaje && <p className="text-white/80">{mensaje}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="flex-1 rounded-xl bg-clay py-2 font-medium text-white disabled:opacity-50"
        >
          {guardando ? "Guardando..." : "Guardar contraseña"}
        </button>
        <button
          type="button"
          onClick={() => {
            setAbierto(false);
            setMensaje(null);
          }}
          className="rounded-xl bg-white/20 px-3 py-2 text-white"
        >
          Cerrar
        </button>
      </div>
    </div>
  );
}

// Barra fija abajo: lo de todos los dias a un toque. En la seccion personal
// las pestanas llevan a las pantallas personales.
function BarraInferior({ pathname, enPersonal, onMas }: { pathname: string; enPersonal: boolean; onMas: () => void }) {
  const base = enPersonal ? "/personal" : "";
  const pestanas = [
    { href: base || "/", etiqueta: "Registrar", icono: <IconoMas /> },
    { href: `${base}/mes`, etiqueta: "Mes", icono: <IconoMes /> },
    { href: `${base}/historial`, etiqueta: "Historial", icono: <IconoLista /> },
  ];
  const algunaActiva = pestanas.some((p) => esActivo(p.href, pathname));
  const clase = (activa: boolean) =>
    `flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${activa ? "text-clay" : "text-taupe"}`;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-sand bg-cream/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div className="mx-auto flex max-w-md">
        {pestanas.map((p) => (
          <Link key={p.href} href={p.href} className={clase(esActivo(p.href, pathname))}>
            {p.icono}
            {p.etiqueta}
          </Link>
        ))}
        <button type="button" onClick={onMas} aria-label="Abrir menu" className={clase(!algunaActiva)}>
          <IconoPuntos />
          Mas
        </button>
      </div>
    </nav>
  );
}

const trazo = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

function IconoMas() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" {...trazo}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}
function IconoMes() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" {...trazo}>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </svg>
  );
}
function IconoLista() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" {...trazo}>
      <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
    </svg>
  );
}
function IconoPuntos() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" {...trazo}>
      <rect x="4" y="4" width="6" height="6" rx="1.5" />
      <rect x="14" y="4" width="6" height="6" rx="1.5" />
      <rect x="4" y="14" width="6" height="6" rx="1.5" />
      <rect x="14" y="14" width="6" height="6" rx="1.5" />
    </svg>
  );
}
