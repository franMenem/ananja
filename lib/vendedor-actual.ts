"use client";

import { useEffect, useState } from "react";

import { obtenerVendedorPorUserId } from "@/lib/rol-vendedor";
import { suscribirSesionRecuperada } from "@/lib/sesion-vencida";
import { createClient } from "@/lib/supabase/client";
import type { Tables } from "@/lib/types";

export type VendedorActual = Tables<"vendedores">;

/**
 * Vendedor vinculado al usuario de Supabase Auth logueado (cuentas
 * individuales — ver supabase/migrations/0007_vendedores_auth.sql). Ya no
 * hay selector: toda operación de escritura se atribuye automáticamente al
 * usuario de la sesión, resuelto también del lado del servidor (RPCs /
 * trigger de movimientos_stock) vía `auth.uid()`. Este helper es solo para
 * mostrarle al usuario "Registrando como {nombre}" en los formularios.
 *
 * Se cachea en memoria por sesión de la pestaña (no cambia mientras dura).
 */
let vendedorActualPromise: Promise<VendedorActual | null> | null = null;

function fetchVendedorActual(): Promise<VendedorActual | null> {
  if (!vendedorActualPromise) {
    vendedorActualPromise = (async () => {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;

      // Misma consulta que `lib/supabase/middleware.ts` y
      // `lib/revendedores.ts` (`obtenerMiRevendedor`) — resolución de rol
      // en un solo lugar, ver `lib/rol-vendedor.ts`.
      return obtenerVendedorPorUserId(supabase, user.id);
    })();
  }
  return vendedorActualPromise;
}

/** Limpia la caché en memoria (ej. tras cerrar sesión). */
export function resetVendedorActualCache() {
  vendedorActualPromise = null;
}

/**
 * Hook de conveniencia: `{ vendedor, loading }` del usuario logueado.
 * `vendedor` queda en `null` tanto mientras carga como si el usuario no
 * tiene una fila en `vendedores` (caso VENDEDOR_NO_REGISTRADO).
 *
 * Al recuperar la sesión vuelve a leer, sin pasar por `loading`. Un `null` (la
 * relectura falló) no reemplaza a un vendedor ya cargado ni queda en caché.
 */
export function useVendedorActual() {
  const [vendedor, setVendedor] = useState<VendedorActual | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    fetchVendedorActual().then((v) => {
      if (cancelled) return;
      // Una lectura vieja sin sesión no pisa a la que ya trajo la relectura.
      setVendedor((antes) => v ?? antes);
      setLoading(false);
    });

    const soltar = suscribirSesionRecuperada(() => {
      fetchVendedorActual().then(
        (v) => {
          if (!v) resetVendedorActualCache();
          if (cancelled || !v) return;
          setVendedor(v);
          setLoading(false);
        },
        () => resetVendedorActualCache(),
      );
    });

    return () => {
      cancelled = true;
      soltar();
    };
  }, []);

  return { vendedor, loading };
}
