import type { SupabaseClient } from "@supabase/supabase-js";

import { calcularEstadoDeuda, deudaSigueDebiendose, type EstadoDeuda } from "@/lib/dominio/deudas";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { leerTodasLasPaginas } from "@/lib/paginado";
import type { Database, Enums, Tables } from "@/lib/types";

export type Deuda = Tables<"deudas">;
export type PagoDeuda = Tables<"pagos_deuda">;
export type SaldoDeuda = Tables<"v_saldo_deuda">;
type MedioPago = Enums<"medio_pago">;
type Moneda = "USD" | "ARS";

// Las funciones puras (`calcularSaldoDeuda`, `describirPagoDeuda`,
// `calcularEstadoDeuda`) viven en `lib/dominio/deudas.ts`. Este archivo se
// queda con las lecturas y escrituras.

export type DeudaConSaldo = {
  id: string;
  descripcion: string;
  moneda: Moneda;
  montoCentavos: number;
  fecha: string;
  nota: string | null;
  saldadaEn: string | null;
  pagadoCentavos: number;
  restanteCentavos: number;
  estado: EstadoDeuda;
  pagos: PagoDeuda[];
  /** Pedido del que nace (deuda de aceite mantenida por `sincronizar_deuda_aceite_lote`); `null` si se cargó a mano. */
  loteId: string | null;
};

/**
 * Todas las deudas con su saldo (pagado/restante) y la lista de sus pagos,
 * más recientes primero (mismo orden que `listarDeudas`, `lib/precios.ts`:
 * `fecha` desc, `created_at` desc como desempate) — usado por
 * `/plata/deudas`. Dos consultas en paralelo (`v_saldo_deuda` para el saldo
 * agregado, `pagos_deuda` para el detalle por deuda) — mismo criterio que
 * `/comprobantes/[id]` con `v_saldo_comprobante` + `cobros`.
 */
export async function listarDeudasConSaldo(
  supabase: SupabaseClient<Database>,
): Promise<{ data: DeudaConSaldo[]; error: string | null }> {
  const [
    { data: saldos, error: saldosError },
    { data: pagos, error: pagosError },
    { data: lotes, error: lotesError },
  ] = await Promise.all([
    leerTodasLasPaginas((desde, hasta) =>
      supabase
        .from("v_saldo_deuda")
        .select("*")
        .order("fecha", { ascending: false })
        .order("created_at", { ascending: false })
        .order("deuda_id")
        .range(desde, hasta),
    ),
    leerTodasLasPaginas((desde, hasta) =>
      supabase
        .from("pagos_deuda")
        .select("*")
        .order("fecha", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id")
        .range(desde, hasta),
    ),
    leerTodasLasPaginas((desde, hasta) =>
      supabase.from("deudas").select("id, lote_id").not("lote_id", "is", null).order("id").range(desde, hasta),
    ),
  ]);

  if (saldosError || pagosError || lotesError) {
    console.error("listarDeudasConSaldo", { saldosError, pagosError, lotesError });
    return { data: [], error: "No se pudo cargar la lista de deudas." };
  }

  const loteDeDeuda = new Map((lotes ?? []).map((d) => [d.id, d.lote_id]));
  const pagosPorDeuda = new Map<string, PagoDeuda[]>();
  for (const pago of pagos ?? []) {
    const lista = pagosPorDeuda.get(pago.deuda_id) ?? [];
    lista.push(pago);
    pagosPorDeuda.set(pago.deuda_id, lista);
  }

  const data: DeudaConSaldo[] = (saldos ?? [])
    .filter((s): s is SaldoDeuda & { deuda_id: string } => s.deuda_id !== null)
    .map((s) => {
      const pagosDeuda = pagosPorDeuda.get(s.deuda_id) ?? [];
      const pagadoCentavos = s.pagado_centavos ?? 0;
      const saldadaEn = s.saldada_en;
      return {
        id: s.deuda_id,
        descripcion: s.descripcion ?? "",
        moneda: (s.moneda === "USD" ? "USD" : "ARS") as Moneda,
        montoCentavos: s.monto_centavos ?? 0,
        fecha: s.fecha ?? "",
        nota: s.nota,
        saldadaEn,
        pagadoCentavos,
        restanteCentavos: s.restante_centavos ?? 0,
        estado: calcularEstadoDeuda(saldadaEn, pagadoCentavos, s.restante_centavos ?? 0),
        pagos: pagosDeuda,
        loteId: loteDeDeuda.get(s.deuda_id) ?? null,
      };
    });

  return { data, error: null };
}

export type DeudaPendienteResumen = {
  id: string;
  descripcion: string;
  moneda: Moneda;
  restanteCentavos: number;
};

/**
 * Deudas pendientes (no saldadas) con su restante — usado por el bloque
 * "Ananja debe" de `/plata` (`app/(app)/plata/page.tsx`, vía
 * `lib/deuda-ananja.ts`) y antes por el bloque "Deudas" de `/caja`, que
 * solo necesita el total y el restante de cada una, no la lista completa
 * de sus pagos. Consulta liviana contra `v_saldo_deuda` en vez de
 * `listarDeudasConSaldo` (que también trae toda la tabla `pagos_deuda`).
 */
export async function listarDeudasPendientes(
  supabase: SupabaseClient<Database>,
): Promise<{ data: DeudaPendienteResumen[]; error: string | null }> {
  const { data, error } = await leerTodasLasPaginas((desde, hasta) =>
    supabase
      .from("v_saldo_deuda")
      .select("deuda_id, descripcion, moneda, restante_centavos, saldada_en")
      .order("fecha", { ascending: false })
      .order("deuda_id")
      .range(desde, hasta),
  );

  if (error) {
    console.error("listarDeudasPendientes", error);
    return { data: [], error: "No se pudo cargar la lista de deudas." };
  }

  const lista = (data ?? [])
    .filter((d): d is typeof d & { deuda_id: string } => d.deuda_id !== null)
    .filter((d) => deudaSigueDebiendose(d.saldada_en, d.restante_centavos ?? 0))
    .map((d) => ({
      id: d.deuda_id,
      descripcion: d.descripcion ?? "",
      moneda: (d.moneda === "USD" ? "USD" : "ARS") as Moneda,
      restanteCentavos: d.restante_centavos ?? 0,
    }));

  return { data: lista, error: null };
}

export type RegistrarPagoDeudaArgs = {
  deudaId: string;
  montoCentavos: number;
  medioPago: MedioPago;
  fecha: string;
  /** Pesos que salen de la caja — requerido para una deuda en USD, se
   * ignora para una deuda en ARS (el RPC fuerza monto_caja = monto). */
  montoCajaCentavos?: number;
  nota?: string;
};

/** Los argumentos de `registrar_pago_deuda`, ya armados. */
export function argsRegistrarPagoDeuda(args: RegistrarPagoDeudaArgs): ArgsUnaVez<"registrar_pago_deuda"> {
  return {
    p_deuda_id: args.deudaId,
    p_monto_centavos: args.montoCentavos,
    p_medio_pago: args.medioPago,
    p_fecha: args.fecha,
    p_monto_caja_centavos: args.montoCajaCentavos,
    p_nota: args.nota,
  };
}

/**
 * Registra un pago parcial o total sobre una deuda (`registrar_pago_deuda`,
 * `supabase/migrations/0027_pagos_deuda.sql`), una sola vez por `clave`. El
 * caller traduce `error.message` (`MONTO_INVALIDO`, `MONTO_CAJA_INVALIDO`,
 * `PAGO_EXCEDE_SALDO`, `DEUDA_NO_ENCONTRADA`, `DEUDA_YA_SALDADA`,
 * `NO_AUTORIZADO`).
 */
export async function registrarPagoDeuda(
  supabase: SupabaseClient<Database>,
  clave: string,
  envio: ArgsUnaVez<"registrar_pago_deuda">,
) {
  return guardarUnaVez(supabase, clave, "registrar_pago_deuda", envio);
}

/**
 * Elimina un pago de deuda (RPC `eliminar_pago_deuda`) — si la deuda
 * quedaba saldada por ese pago, vuelve a quedar pendiente/parcial.
 * `error.message` llega con `PAGO_NO_ENCONTRADO` | `NO_AUTORIZADO`.
 */
export async function eliminarPagoDeuda(
  supabase: SupabaseClient<Database>,
  pagoId: string,
) {
  return supabase.rpc("eliminar_pago_deuda", { p_pago_id: pagoId });
}
