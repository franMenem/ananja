/**
 * Cuentas de las tablas de Plata — funciones puras. Solo suman filas que la
 * pantalla ya muestra.
 */

import type { DesglosePorLote } from "@/lib/dominio/plata-por-lote";

export interface TotalMoneda {
  moneda: "ARS" | "USD";
  montoCentavos: number;
  pagadoCentavos: number;
  restanteCentavos: number;
}

/** Una fila "Total" por moneda (pesos primero) de las deudas listadas. */
export function totalesPorMoneda(
  deudas: { moneda: "ARS" | "USD"; montoCentavos: number; pagadoCentavos: number; restanteCentavos: number }[],
): TotalMoneda[] {
  return (["ARS", "USD"] as const).flatMap((moneda) => {
    const propias = deudas.filter((d) => d.moneda === moneda);
    if (propias.length === 0) return [];
    return [
      propias.reduce<TotalMoneda>(
        (acc, d) => ({
          moneda,
          montoCentavos: acc.montoCentavos + d.montoCentavos,
          pagadoCentavos: acc.pagadoCentavos + d.pagadoCentavos,
          restanteCentavos: acc.restanteCentavos + d.restanteCentavos,
        }),
        { moneda, montoCentavos: 0, pagadoCentavos: 0, restanteCentavos: 0 },
      ),
    ];
  });
}

/** Total de "De qué pedido es": las líneas más "Otros movimientos" (es el
 * total con el que `armarDesglose` lo arma). */
export function totalDesglose({ lineas, otrosMovimientosCentavos }: DesglosePorLote): number {
  return lineas.reduce((acc, l) => acc + l.pendienteCentavos, otrosMovimientosCentavos);
}

/** Lo que hay en efectivo y no figura en manos de nadie. `null` si alguna de
 * las dos lecturas falló: con una sola no se puede calcular. */
export function efectivoSinDuenoCentavos(
  saldoEfectivoCentavos: number | null,
  totalEnManosCentavos: number | null,
): number | null {
  if (saldoEfectivoCentavos === null || totalEnManosCentavos === null) return null;
  return saldoEfectivoCentavos - totalEnManosCentavos;
}
