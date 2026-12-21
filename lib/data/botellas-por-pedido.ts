/**
 * Lectura de lo que tienen las revendedoras, por persona, pedido y tamaño,
 * para la tabla de /stock (capa `lib/data`, convención en `lib/data/README.md`).
 * Solo lectura. El armado de la tabla es `lib/dominio/botellas-por-pedido.ts`.
 *
 * Reusa `listarStockRevendedorasPorLote` (FIFO por entrega, el mismo reparto
 * que usa /revendedores) y suma los nombres. Tolerante: si algo falla,
 * devuelve `error` y la pantalla sigue mostrando los totales.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { listarStockRevendedorasPorLote } from "@/lib/data/stock";
import type { EnManosFila } from "@/lib/dominio/lote-en-manos";
import { leerTodasLasPaginas } from "@/lib/paginado";
import type { Database } from "@/lib/types";

export async function listarEnManosConNombres(
  supabase: SupabaseClient<Database>,
): Promise<{ enManos: EnManosFila[]; nombres: Map<string, string>; error: string | null }> {
  const [stock, vendedores] = await Promise.all([
    listarStockRevendedorasPorLote(supabase),
    leerTodasLasPaginas((desde, hasta) =>
      supabase.from("vendedores").select("id, nombre").order("id").range(desde, hasta),
    ),
  ]);
  if (stock.error || vendedores.error) {
    if (vendedores.error) console.error("listarEnManosConNombres", vendedores.error);
    return { enManos: [], nombres: new Map(), error: "No se pudo cargar quién tiene cada una." };
  }
  return {
    enManos: stock.data,
    nombres: new Map(vendedores.data.map((v) => [v.id, v.nombre])),
    error: null,
  };
}
