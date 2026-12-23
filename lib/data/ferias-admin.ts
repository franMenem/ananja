/**
 * Lecturas de la feria para las pantallas de admin (`/ferias`). Complementa
 * `lib/data/ferias.ts`. Solo lecturas.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { leerCostosDeEntregaItems } from "@/lib/data/entrega-items-costos";
import type { FeriaRow, ParticipanteFeriaRow } from "@/lib/data/ferias";
import { totalesFeria } from "@/lib/dominio/feria-admin";
import type { CuentasFeria } from "@/lib/dominio/feria-precio-eliminar";
import { leerTodasLasPaginas } from "@/lib/paginado";
import type { Database } from "@/lib/types";

type Supa = SupabaseClient<Database>;

export type FeriaConTotales = FeriaRow & {
  participantes: number;
  /** Botellas entregadas a todas las revendedoras de la feria. */
  llevaron: number;
  vendieron: number;
  volvieron: number;
};

/** Ferias con los totales de cada una, sumados de `v_feria_participantes`. */
export async function listarFeriasConTotales(
  supabase: Supa,
): Promise<{ data: FeriaConTotales[]; error: string | null }> {
  const [ferias, participantes] = await Promise.all([
    supabase
      .from("feria_revendedoras")
      .select("*")
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id"),
    leerTodasLasPaginas<ParticipanteFeriaRow>((desde, hasta) =>
      supabase
        .from("v_feria_participantes")
        .select("*")
        .order("feria_id")
        .order("vendedor_id")
        .range(desde, hasta),
    ),
  ]);

  const fallo = ferias.error ?? participantes.error;
  if (fallo) {
    console.error("listarFeriasConTotales", fallo);
    return { data: [], error: "No se pudieron cargar las ferias." };
  }

  const porFeria = new Map<string, ParticipanteFeriaRow[]>();
  for (const p of participantes.data) {
    if (!p.feria_id) continue;
    const filas = porFeria.get(p.feria_id);
    if (filas) filas.push(p);
    else porFeria.set(p.feria_id, [p]);
  }
  return {
    data: (ferias.data ?? []).map((f) => {
      const t = totalesFeria(porFeria.get(f.id) ?? []);
      return {
        ...f,
        participantes: t.participantes,
        llevaron: t.entregadas,
        vendieron: t.vendidas,
        volvieron: t.devueltas,
      };
    }),
    error: null,
  };
}

/** Lo que llevó cada persona a la feria (con lo que se le cobra y lo vendido) y
 * su deuda: lo que hace falta para eliminar la feria o cambiar precios. `null` =
 * no se pudo leer algo; entonces no se ofrecen esas acciones. Solo admin. */
export async function leerCuentasFeria(
  supabase: Supa,
  feriaId: string,
  participantes: ParticipanteFeriaRow[],
): Promise<CuentasFeria | null> {
  const [items, vendedores] = await Promise.all([
    leerTodasLasPaginas((desde, hasta) =>
      supabase
        .from("entrega_items")
        .select(
          "id, producto_id, cantidad, costo_ananja_unitario_centavos, entregas_revendedor!inner(vendedor_id), ventas_revendedor(cantidad, precio_costo_centavos)",
        )
        .eq("entregas_revendedor.feria_id", feriaId)
        .eq("entregas_revendedor.tipo", "entrega")
        .order("id")
        .range(desde, hasta),
    ),
    leerTodasLasPaginas((desde, hasta) =>
      supabase.from("vendedores").select("id, nombre, encargado_id").order("id").range(desde, hasta),
    ),
  ]);
  if (items.error || vendedores.error) {
    console.error("leerCuentasFeria", items.error ?? vendedores.error);
    return null;
  }

  const ids = [
    ...new Set([
      ...participantes.flatMap((p) => (p.vendedor_id ? [p.vendedor_id] : [])),
      ...items.data.map((i) => i.entregas_revendedor.vendedor_id),
    ]),
  ];
  const [costos, deudas] = await Promise.all([
    leerCostosDeEntregaItems(supabase, items.data.map((i) => i.id)),
    supabase.from("v_deuda_vendedor").select("vendedor_id, saldo_centavos, entregado_centavos").in("vendedor_id", ids),
  ]);
  if (costos.error || deudas.error) {
    console.error("leerCuentasFeria", costos.error ?? deudas.error);
    return null;
  }

  const porId = new Map(vendedores.data.map((v) => [v.id, v]));
  const deudaDe = new Map((deudas.data ?? []).map((d) => [d.vendedor_id, d]));
  return {
    items: items.data.map((i) => ({
      id: i.id,
      vendedorId: i.entregas_revendedor.vendedor_id,
      productoId: i.producto_id,
      cantidad: i.cantidad,
      cobradoCentavos: i.costo_ananja_unitario_centavos,
      costoAnanjaCentavos: costos.data.get(i.id)?.costo_lote_unitario_centavos ?? null,
      ventas: i.ventas_revendedor.map((v) => ({ cantidad: v.cantidad, cobradoCentavos: v.precio_costo_centavos })),
    })),
    personas: Object.fromEntries(
      ids.map((id) => {
        const encargadoId = porId.get(id)?.encargado_id;
        return [
          id,
          {
            nombre: porId.get(id)?.nombre ?? "Alguien",
            deudaCentavos: deudaDe.get(id)?.saldo_centavos ?? null,
            pago: (deudaDe.get(id)?.entregado_centavos ?? 0) > 0,
            encargado: encargadoId ? (porId.get(encargadoId)?.nombre ?? null) : null,
          },
        ];
      }),
    ),
  };
}
