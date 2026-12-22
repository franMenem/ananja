/**
 * Lecturas de los pagos que informan las revendedoras (`pagos_revendedor`,
 * 0040_revendedores_pagos_precios.sql) — capa `lib/data` (convención en
 * `lib/data/README.md`). Solo lectura: confirmar/rechazar un pago es el RPC
 * de `/tareas/pagos/[id]`. Nada de JSX ni reglas acá: el armado de la fila
 * de presentación y el filtro por estado viven en
 * `lib/dominio/pagos-revendedor.ts`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { ESTADO_PAGO_PENDIENTE, type PagoRevendedorFuente } from "@/lib/dominio/pagos-revendedor";
import { leerTodasLasPaginas } from "@/lib/paginado";
import type { Database } from "@/lib/types";

type Supa = SupabaseClient<Database>;

// `pagos_revendedor` tiene tres FK hacia `vendedores` (quién pagó, a quién,
// quién resolvió): sin la FK nombrada PostgREST tira PGRST201 (misma lección
// que `lib/data/README.md` § Qué va acá, `supabase/migrations/0049`).
const COLUMNAS_PAGO_LISTA =
  "id, monto_centavos, medio_pago, fecha, created_at, nota, estado, resuelto_en, motivo_rechazo, imagen_path, destinatario_id, " +
  "vendedor:vendedores!pagos_revendedor_vendedor_id_fkey(nombre), " +
  "destinatario:vendedores!pagos_revendedor_destinatario_id_fkey(nombre), " +
  "resolvio:vendedores!pagos_revendedor_resuelto_por_fkey(nombre)";

/**
 * Todos los pagos informados por revendedoras (de cualquier estado), más
 * recientes primero — usado por la pestaña "Pagos de revendedores" de
 * `/comprobantes`. Solo un admin ve todos (RLS).
 */
export async function listarPagosRevendedor(
  supabase: Supa,
): Promise<{ data: PagoRevendedorFuente[]; error: string | null }> {
  const { data, error } = await leerTodasLasPaginas((desde, hasta) =>
    supabase
      .from("pagos_revendedor")
      .select(COLUMNAS_PAGO_LISTA)
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(desde, hasta),
  );

  if (error) {
    console.error("listarPagosRevendedor", error);
    return { data: [], error: "No se pudo cargar la lista de pagos de revendedores." };
  }
  // Un `select` armado con una constante concatenada deja de inferirse
  // columna a columna — el cast queda encerrado acá (mismo criterio que
  // `lib/data/comprobantes.ts`).
  return { data: data as unknown as PagoRevendedorFuente[], error: null };
}

/**
 * Lo que cada persona informó y todavía no se confirmó (pagos en estado
 * `pendiente`), sumado por `vendedor_id` — para "por confirmar" de
 * `/revendedores`. Si falla, `data: null` (nunca un Map vacío: se leería
 * como "nada por confirmar").
 */
export async function sumarPendientesPorVendedor(
  supabase: Supa,
): Promise<{ data: Map<string, number> | null; error: string | null }> {
  const { data, error } = await supabase
    .from("pagos_revendedor")
    .select("vendedor_id, monto_centavos")
    .eq("estado", ESTADO_PAGO_PENDIENTE);

  if (error) {
    console.error("sumarPendientesPorVendedor", error);
    return { data: null, error: "No se pudieron cargar los pagos por confirmar." };
  }
  const porVendedor = new Map<string, number>();
  for (const fila of data ?? []) {
    porVendedor.set(fila.vendedor_id, (porVendedor.get(fila.vendedor_id) ?? 0) + fila.monto_centavos);
  }
  return { data: porVendedor, error: null };
}
