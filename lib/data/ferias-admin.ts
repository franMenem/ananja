/**
 * Lecturas de la feria para las pantallas de admin (`/ferias`). Complementa
 * `lib/data/ferias.ts`. Solo lecturas.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import type { FeriaRow, ParticipanteFeriaRow } from "@/lib/data/ferias";
import { totalesFeria } from "@/lib/dominio/feria-admin";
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
