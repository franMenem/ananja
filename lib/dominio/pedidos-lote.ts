/**
 * Espejo puro (sin Supabase) de la tarjeta de pedido de `/stock/lotes`
 *: una tarjeta por lote,
 * con el costo Ananja de cada presentación en el orden de sus ítems y UN
 * chip de estado ("Falta pagar $X" / "Pagado" / "Sin costos"). Reemplaza
 * la tabla comparativa vieja (con "% vs anterior" y "sugeridos").
 */

import type { Tables } from "@/lib/types";

/** Un ítem de `v_costo_lote.items` (JSON) — una presentación de un pedido. */
export type ItemLoteRow = {
  producto_id: string;
  producto_nombre: string;
  presentacion_ml: number;
  cantidad: number;
};

/** `v_costo_lote.items` es `json`, no un array tipado — mismo cast en
 * `/stock/lotes` y `/stock/lotes/[id]`. */
export function itemsDeLote(lote: Pick<Tables<"v_costo_lote">, "items">): ItemLoteRow[] {
  return Array.isArray(lote.items) ? (lote.items as unknown as ItemLoteRow[]) : [];
}

export interface ItemPedidoInput {
  productoId: string;
  presentacionMl: number;
  cantidad: number;
}

export interface PedidoInput {
  loteId: string;
  fecha: string;
  items: ItemPedidoInput[];
}

/** Costo Ananja + si tiene costos cargados, de un lote+producto (mismo
 * criterio que el detalle del lote: `tieneCostos` manda, no `!= null` —
 * una presentación sin costos igual trae `costo_ananja_centavos = 0` de
 * la vista). */
export interface DesgloseLoteProducto {
  costoAnanjaCentavos: number | null;
  /** 0054_costo_ananja_redondeado.sql: el calculado SIN redondear — para
   * mostrarlo en chico en la tarjeta cuando difiere de `costoAnanjaCentavos`
   * (que ya es el efectivo: redondeado si se cargó uno, si no el
   * calculado). `null`: mismo criterio que `costoAnanjaCentavos`, sin
   * costos cargados. */
  costoAnanjaCalculadoCentavos: number | null;
  tieneCostos: boolean;
}

export type EstadoPedido =
  | { tipo: "sin-costos"; label: string }
  | { tipo: "pagado"; label: string }
  | { tipo: "falta"; label: string };

/** Estado de un pedido, con el texto corto de la pastilla (el monto vive en su
 * propia columna). Sin costos cargados manda por sobre el saldo (un lote sin
 * costos siempre tiene `a_pagar = 0` en `v_saldo_lote`, que se leería como
 * "Pagado"). "Falta pagar" si el saldo en pesos es mayor que cero O si todavía
 * se debe aceite en dólares (decidido por el dueño 2026-12-22): "Pagado" solo
 * cuando no se debe nada. `usdPendienteCentavos` sale de
 * `usdPendienteCentavos()` (`lib/dominio/pedidos-tabla.ts`). */
export function estadoPedido(input: {
  tieneCostos: boolean;
  saldoCentavos: number;
  usdPendienteCentavos?: number;
}): EstadoPedido {
  if (!input.tieneCostos) {
    return { tipo: "sin-costos", label: "Sin costos" };
  }
  if (input.saldoCentavos > 0 || (input.usdPendienteCentavos ?? 0) > 0) {
    return { tipo: "falta", label: "Falta pagar" };
  }
  return { tipo: "pagado", label: "Pagado" };
}

export interface PedidoItemVM {
  /** Para volver a buscar el ítem crudo del lote (`v_costo_lote.items`) por
   * id en vez de por posición — dos lotes con la misma cantidad de ítems
   * pero en otro orden no deben desalinearse (`/stock/lotes`). */
  productoId: string;
  presentacionMl: number;
  cantidad: number;
  /** `null` cuando esa presentación todavía no tiene costos cargados. */
  costoAnanjaCentavos: number | null;
  /** Ver `DesgloseLoteProducto.costoAnanjaCalculadoCentavos`. */
  costoAnanjaCalculadoCentavos: number | null;
}

export interface PedidoCardVM {
  loteId: string;
  fecha: string;
  items: PedidoItemVM[];
  estado: EstadoPedido;
}

/**
 * Arma una tarjeta por pedido: el costo Ananja de cada ítem en el mismo
 * orden en el que vienen los ítems del lote, y el chip de estado a partir
 * de si ALGUNA presentación ya tiene costos y el saldo pendiente total del
 * lote (`v_saldo_lote`).
 */
export function construirPedidosCards(input: {
  lotes: PedidoInput[];
  desglosePorLoteProducto: Map<string, DesgloseLoteProducto>;
  saldoPorLote: Map<string, number>;
  /** USD de aceite que todavía se debe por pedido (ver `estadoPedido`). */
  usdPendientePorLote?: Map<string, number>;
}): PedidoCardVM[] {
  return input.lotes.map((lote) => {
    const items: PedidoItemVM[] = lote.items.map((item) => {
      const d = input.desglosePorLoteProducto.get(`${lote.loteId}:${item.productoId}`);
      return {
        productoId: item.productoId,
        presentacionMl: item.presentacionMl,
        cantidad: item.cantidad,
        costoAnanjaCentavos: d?.tieneCostos ? (d.costoAnanjaCentavos ?? null) : null,
        costoAnanjaCalculadoCentavos: d?.tieneCostos ? (d.costoAnanjaCalculadoCentavos ?? null) : null,
      };
    });
    const tieneCostos = items.some((i) => i.costoAnanjaCentavos !== null);
    return {
      loteId: lote.loteId,
      fecha: lote.fecha,
      items,
      estado: estadoPedido({
        tieneCostos,
        saldoCentavos: input.saldoPorLote.get(lote.loteId) ?? 0,
        usdPendienteCentavos: input.usdPendientePorLote?.get(lote.loteId) ?? 0,
      }),
    };
  });
}

// ============================================================
// Bloque "BOTELLAS" del detalle de un pedido (/stock/lotes/[id]).
// ============================================================

export interface FilaCobranzaLote {
  producidas: number;
  enDeposito: number;
  vendidas: number;
  perdidas: number;
  esperadoTotalCentavos: number;
  esperadoPorVendidasCentavos: number;
}

export interface CobranzaPedido {
  producidas: number;
  enDeposito: number;
  vendidas: number;
  perdidas: number;
  esperadoTotalCentavos: number;
  esperadoPorVendidasCentavos: number;
}

/** Suma las filas de `v_cobranza_lote` (una por presentación) de UN pedido
 * en los totales del bloque "Botellas" del detalle — el pedido responde
 * "cuánto costó" por presentación (bloque "Costo por botella") pero
 * "cuántas botellas" de un vistazo, sumadas entre todas sus presentaciones. */
export function sumarCobranzaLote(filas: FilaCobranzaLote[]): CobranzaPedido {
  return filas.reduce(
    (acc, f) => ({
      producidas: acc.producidas + f.producidas,
      enDeposito: acc.enDeposito + f.enDeposito,
      vendidas: acc.vendidas + f.vendidas,
      perdidas: acc.perdidas + f.perdidas,
      esperadoTotalCentavos: acc.esperadoTotalCentavos + f.esperadoTotalCentavos,
      esperadoPorVendidasCentavos: acc.esperadoPorVendidasCentavos + f.esperadoPorVendidasCentavos,
    }),
    {
      producidas: 0,
      enDeposito: 0,
      vendidas: 0,
      perdidas: 0,
      esperadoTotalCentavos: 0,
      esperadoPorVendidasCentavos: 0,
    },
  );
}

// ============================================================
// Pérdidas por motivo del `<details>` legado del detalle de un pedido.
// ============================================================

export interface FilaPerdidaLote {
  motivo: string | null;
  unidades: number | null;
  costo_total_centavos: number | null;
}

export interface PerdidaPorMotivo {
  motivo: string;
  unidades: number;
  costoCentavos: number;
}

/** Agrupa las filas de `v_perdidas_lote` (una por lote+producto+motivo) de
 * UN pedido en un total por motivo, sumado entre presentaciones. */
export function agruparPerdidasPorMotivo(filas: FilaPerdidaLote[]): PerdidaPorMotivo[] {
  const porMotivo = new Map<string, PerdidaPorMotivo>();
  for (const fila of filas) {
    if (!fila.motivo) continue;
    const actual = porMotivo.get(fila.motivo) ?? { motivo: fila.motivo, unidades: 0, costoCentavos: 0 };
    actual.unidades += fila.unidades ?? 0;
    actual.costoCentavos += fila.costo_total_centavos ?? 0;
    porMotivo.set(fila.motivo, actual);
  }
  return Array.from(porMotivo.values());
}

// ============================================================
// Comparación contra el pedido anterior (detalle de un pedido).
// ============================================================

export interface CostoHistorico {
  loteId: string | null;
  productoId: string | null;
  fecha: string | null;
  createdAt: string | null;
  costoUnitarioCentavos: number | null;
  tieneCostos: boolean | null;
}

export interface VariacionContraAnterior {
  /** Costo (original) y fecha del pedido anterior del MISMO tamaño; `null` si no hay anterior o no tiene costos. */
  anterior: { costoCentavos: number; fecha: string | null } | null;
  /** Hay pedido anterior de este tamaño, pero sin costos cargados. */
  anteriorSinCostos: boolean;
  /** Actual − anterior, en centavos; `null` si no se puede comparar. */
  diffCentavos: number | null;
  /** Variación en %, a 1 decimal; `null` si no se puede comparar. */
  pct: number | null;
}

/**
 * Cuánto cambió el costo de producción de una presentación contra el pedido
 * anterior de ESA MISMA presentación (no contra el pedido anterior de la
 * lista, que puede traer otro tamaño). Compara siempre costos ORIGINALES de
 * los dos lados — nunca contra el vigente de una actualización de costos —.
 * Devuelve siempre un objeto: sin anterior todo en `null`/`false`; con
 * anterior sin costos, `anteriorSinCostos`; si el pedido actual no tiene
 * costos no hay con qué comparar. No usa `compararCostoUnitario` (que
 * redondea a entero y devuelve `null` si no cambió).
 */
export function variacionContraAnterior(
  historial: CostoHistorico[],
  loteId: string,
  productoId: string,
): VariacionContraAnterior {
  const vacio: VariacionContraAnterior = { anterior: null, anteriorSinCostos: false, diffCentavos: null, pct: null };
  const delProducto = historial
    .filter((h) => h.productoId === productoId)
    .sort((a, b) => {
      const fa = `${a.fecha ?? ""}|${a.createdAt ?? ""}`;
      const fb = `${b.fecha ?? ""}|${b.createdAt ?? ""}`;
      return fa < fb ? -1 : fa > fb ? 1 : 0;
    });
  const idx = delProducto.findIndex((h) => h.loteId === loteId);
  if (idx <= 0 || !delProducto[idx].tieneCostos) return vacio;
  const anterior = delProducto[idx - 1];
  if (!anterior.tieneCostos) return { ...vacio, anteriorSinCostos: true };
  const costoAnterior = anterior.costoUnitarioCentavos ?? 0;
  const diff = (delProducto[idx].costoUnitarioCentavos ?? 0) - costoAnterior;
  return {
    anterior: { costoCentavos: costoAnterior, fecha: anterior.fecha },
    anteriorSinCostos: false,
    diffCentavos: diff,
    pct: costoAnterior > 0 ? Math.round((diff / costoAnterior) * 1000) / 10 : null,
  };
}
