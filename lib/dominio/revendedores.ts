import { pagoEstado, type PagoHistorial, type RendicionHistorial } from "@/lib/dominio/pagos-revendedor";
import { parsearViaRendicion } from "@/lib/dominio/plata";
import type { VentaFifo } from "@/lib/dominio/revendedor-stock";
import type { Tables } from "@/lib/types";

/**
 * Funciones puras de Revendedores — las lecturas/escrituras (RPC de venta,
 * carga, pago, etc.) viven en `lib/revendedores.ts`.
 */

export type PagoRevendedor = Tables<"pagos_revendedor">;
export type VentaRevendedor = Tables<"ventas_revendedor">;

/** Ventas con la forma que espera `stockPorEntrega`
 * (`lib/dominio/revendedor-stock.ts`). */
export function ventasComoFifo(ventas: VentaRevendedor[]): VentaFifo[] {
  return ventas.map((v) => ({
    productoId: v.producto_id,
    cantidad: v.cantidad,
    entregaItemId: v.entrega_item_id,
  }));
}

/** `pagos_revendedor` → forma de `lib/dominio/pagos-revendedor.ts`. */
export function pagoComoHistorial(p: PagoRevendedor): PagoHistorial {
  return {
    id: p.id,
    montoCentavos: p.monto_centavos,
    medioPago: p.medio_pago,
    fecha: p.fecha,
    createdAt: p.created_at,
    estado: pagoEstado(p.estado),
    motivoRechazo: p.motivo_rechazo,
    rendicionId: p.rendicion_id,
    destinatarioId: p.destinatario_id,
  };
}

/** `rendiciones` → forma de `lib/dominio/pagos-revendedor.ts` (con a dónde fue la plata). */
export function rendicionComoHistorial(r: {
  id: string;
  monto_centavos: number;
  medio_pago: PagoHistorial["medioPago"];
  fecha: string;
  created_at: string;
  via: string;
  tenedor_id: string | null;
}): RendicionHistorial {
  return {
    id: r.id,
    montoCentavos: r.monto_centavos,
    medioPago: r.medio_pago,
    fecha: r.fecha,
    createdAt: r.created_at,
    via: parsearViaRendicion(r.via),
    tenedorId: r.tenedor_id,
  };
}
