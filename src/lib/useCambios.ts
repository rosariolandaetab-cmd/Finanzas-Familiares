"use client";

import { useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase/client";

// Sincronizacion entre telefonos: cuando alguien (este telefono u otro)
// cambia alguna de estas tablas, se llama alCambiar para recargar la pantalla.
// Varios cambios seguidos (una operacion que toca varias filas) se juntan en
// una sola recarga.
export function useCambios(tablas: string[], alCambiar: () => void) {
  const callback = useRef(alCambiar);
  callback.current = alCambiar;
  const clave = tablas.join(",");

  useEffect(() => {
    let espera: ReturnType<typeof setTimeout> | null = null;
    const avisar = () => {
      if (espera) clearTimeout(espera);
      espera = setTimeout(() => callback.current(), 600);
    };
    let canal = supabase.channel(`cambios-${clave}-${Math.random().toString(36).slice(2)}`);
    for (const tabla of clave.split(",")) {
      canal = canal.on("postgres_changes", { event: "*", schema: "public", table: tabla }, avisar);
    }
    canal.subscribe();
    return () => {
      if (espera) clearTimeout(espera);
      supabase.removeChannel(canal);
    };
  }, [clave]);
}
