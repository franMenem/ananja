/**
 * Lecturas de `/stock/movimientos` (cuadre + lista) — capa `lib/data`.
 * Sin embeds de PostgREST: los nombres se resuelven en memoria con consultas
 * aparte (`entregas_revendedor` tiene dos FK a `vendedores`: PGRST201).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { fechasDeLotes } from "@/lib/data/stock";
import type { FilaMovimiento, MovimientoCrudo } from "@/lib/dominio/cuadre-stock";
import { leerTodasLasPaginas } from "@/lib/paginado";
import type { Database } from "@/lib/types";

type Supa = SupabaseClient<Database>;

export interface EntregaParaMovimientos {
  id: string;
  vendedor_id: string;
  tipo: string;
  fecha: string;
  automatica: boolean;
}

export interface HistorialStock {
  movimientos: MovimientoCrudo[];
  entregas: EntregaParaMovimientos[];
  /** Tamaños (de `v_stock_actual`), en orden de presentación. */
  presentaciones: { productoId: string; nombre: string | null; presentacionMl: number | null; stock: number }[];
}

/**
 * Todo el historial de movimientos + las entregas (clasifican: automáticas) +
 * las presentaciones. Si CUALQUIERA falla (o viene parcial) devuelve
 * `error`: un cuadre armado con datos parciales engañaría.
 */
export async function leerHistorialStock(
  supabase: Supa,
): Promise<{ data: HistorialStock | null; error: string | null }> {
  const [movs, ents, pres] = await Promise.all([
    leerTodasLasPaginas<MovimientoCrudo>((desde, hasta) =>
      supabase
        .from("movimientos_stock")
        .select("id, producto_id, tipo, cantidad, created_at, entrega_id, comprobante_id, lote_id, nota, motivo, vendedor_id")
        .order("created_at")
        .order("id")
        .range(desde, hasta),
    ),
    leerTodasLasPaginas<EntregaParaMovimientos>((desde, hasta) =>
      supabase
        .from("entregas_revendedor")
        .select("id, vendedor_id, tipo, fecha, automatica")
        .order("id")
        .range(desde, hasta),
    ),
    supabase.from("v_stock_actual").select("producto_id, nombre, presentacion_ml, stock").order("presentacion_ml", { ascending: true }),
  ]);
  if (movs.error || ents.error || pres.error) {
    console.error("leerHistorialStock", movs.error ?? ents.error ?? pres.error);
    return { data: null, error: "No se pudo cargar el historial." };
  }
  return {
    data: {
      movimientos: movs.data,
      entregas: ents.data,
      presentaciones: (pres.data ?? []).flatMap((p) =>
        p.producto_id
          ? [{ productoId: p.producto_id, nombre: p.nombre, presentacionMl: p.presentacion_ml, stock: p.stock ?? 0 }]
          : [],
      ),
    },
    error: null,
  };
}

export interface QuienDeMovimientos {
  /** Nombre por id de vendedor/persona. */
  personas: Map<string, string>;
  /** comprobante id → cliente (id y nombre; `null` sin cliente). */
  comprobantes: Map<string, { clienteId: string | null; cliente: string | null }>;
  /** Fecha ("yyyy-mm-dd") de cada pedido (lote). */
  lotes: Map<string, string>;
  /** `true` si alguna lectura auxiliar falló (la pantalla avisa y muestra "—"). */
  incompleto: boolean;
}

const unicos = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => x !== null))];

/**
 * Nombres, clientes y fechas de pedido SOLO de las filas visibles (máximo
 * unas decenas de ids). Tolerante: ante un error devuelve lo que pudo y
 * `incompleto: true`.
 */
export async function resolverQuien(
  supabase: Supa,
  visibles: readonly FilaMovimiento[],
  entregas: ReadonlyMap<string, EntregaParaMovimientos>,
): Promise<QuienDeMovimientos> {
  const personaIds = unicos(
    visibles.flatMap((f) => [f.vendedorId, f.entregaId ? (entregas.get(f.entregaId)?.vendedor_id ?? null) : null]),
  );
  const comprobanteIds = unicos(visibles.map((f) => f.comprobanteId));
  const loteIds = unicos(visibles.map((f) => f.loteId));
  let incompleto = false;

  const [personasRes, comprobantesRes, lotes] = await Promise.all([
    personaIds.length ? supabase.from("vendedores").select("id, nombre").in("id", personaIds) : null,
    comprobanteIds.length ? supabase.from("comprobantes").select("id, cliente_id").in("id", comprobanteIds) : null,
    fechasDeLotes(supabase, loteIds),
  ]);
  if (personasRes?.error || comprobantesRes?.error) incompleto = true;
  if (loteIds.length > 0 && lotes.size === 0) incompleto = true;

  const clienteIds = unicos((comprobantesRes?.data ?? []).map((c) => c.cliente_id));
  const clientesRes = clienteIds.length ? await supabase.from("clientes").select("id, nombre").in("id", clienteIds) : null;
  if (clientesRes?.error) incompleto = true;
  const nombreCliente = new Map((clientesRes?.data ?? []).map((c) => [c.id, c.nombre]));

  return {
    personas: new Map((personasRes?.data ?? []).map((p) => [p.id, p.nombre])),
    comprobantes: new Map(
      (comprobantesRes?.data ?? []).map((c) => [
        c.id,
        { clienteId: c.cliente_id, cliente: c.cliente_id ? (nombreCliente.get(c.cliente_id) ?? null) : null },
      ]),
    ),
    lotes,
    incompleto,
  };
}
