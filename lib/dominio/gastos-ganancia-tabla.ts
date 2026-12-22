/**
 * Cuentas de las tablas de `/gastos` y `/ganancia`. Puras, sin Supabase. La
 * regla de ganancia ({@link reglaGanancia}) la usan el número de arriba, cada
 * fila de "Por mes" y su Total: así no pueden contradecirse.
 */

import {
  resumirMargenAnanja,
  type FilaMargenPeriodo,
  type GastoOperativo,
  type ResumenMargenVendedor,
} from "@/lib/dominio/margen";

/** `null` = no se puede saber (hay ventas y ninguna tiene costo). */
export interface GananciaCalculada {
  margenCentavos: number | null;
  gananciaCentavos: number | null;
}

/**
 * La regla de ganancia de un conjunto de ventas y gastos:
 * - sin ventas: margen 0 y se gana 0 menos los gastos;
 * - hay ventas y ninguna tiene costo: desconocido;
 * - con costo (aunque sea en parte): margen menos gastos.
 */
export function reglaGanancia({
  algunCostoCargado,
  unidadesSinCosto,
  margenCentavos,
  gastosCentavos,
}: {
  algunCostoCargado: boolean;
  unidadesSinCosto: number;
  margenCentavos: number;
  gastosCentavos: number;
}): GananciaCalculada {
  // En `v_margen_ventas` la cantidad siempre es mayor que 0: si hay una venta
  // sin costo, `unidadesSinCosto` la cuenta.
  const hayVentas = algunCostoCargado || unidadesSinCosto > 0;
  if (hayVentas && !algunCostoCargado) return { margenCentavos: null, gananciaCentavos: null };
  const margen = hayVentas ? margenCentavos : 0;
  return { margenCentavos: margen, gananciaCentavos: margen - gastosCentavos };
}

export interface TotalMeses extends GananciaCalculada {
  gastosCentavos: number;
  unidadesSinCosto: number;
  algunCostoEstimado: boolean;
}

/**
 * Total de los meses ("yyyy-mm") que muestra la tabla: la misma regla sobre
 * TODAS sus ventas y gastos (no se suman las celdas, así un mes desconocido no
 * deja el Total desconocido y sus gastos igual se restan).
 */
export function totalDeMeses(
  filas: FilaMargenPeriodo[],
  gastosOperativos: GastoOperativo[],
  meses: readonly string[],
): TotalMeses {
  const incluidos = new Set(meses);
  const resumen = resumirMargenAnanja(filas.filter((f) => incluidos.has(f.fecha.slice(0, 7))));
  const gastosCentavos = gastosOperativos
    .filter((g) => incluidos.has(g.fecha.slice(0, 7)))
    .reduce((suma, g) => suma + g.montoCentavos, 0);
  return {
    ...reglaGanancia({
      algunCostoCargado: resumen.algunCostoCargado,
      unidadesSinCosto: resumen.unidadesSinCosto,
      margenCentavos: resumen.margenAnanjaCentavos,
      gastosCentavos,
    }),
    gastosCentavos,
    unidadesSinCosto: resumen.unidadesSinCosto,
    algunCostoEstimado: resumen.algunCostoEstimado,
  };
}

export interface FilaVendedor {
  vendedorId: string;
  /** `null`: ese período no tiene nada de este vendedor. */
  mes: ResumenMargenVendedor | null;
  anio: ResumenMargenVendedor | null;
}

/** Una fila por vendedor con su mes y su año. Orden: el del año (mayor a
 * menor, como llega); al final, quien solo aparezca en el mes. */
export function unirVendedores(esteMes: ResumenMargenVendedor[], esteAnio: ResumenMargenVendedor[]): FilaVendedor[] {
  const delMes = new Map(esteMes.map((v) => [v.vendedorId, v]));
  const delAnio = new Set(esteAnio.map((v) => v.vendedorId));
  return [
    ...esteAnio.map((v) => ({ vendedorId: v.vendedorId, mes: delMes.get(v.vendedorId) ?? null, anio: v })),
    ...esteMes.filter((v) => !delAnio.has(v.vendedorId)).map((v) => ({ vendedorId: v.vendedorId, mes: v, anio: null })),
  ];
}

/** Total de los gastos que se muestran. */
export function totalGastos(gastos: readonly { monto_centavos: number }[]): number {
  return gastos.reduce((suma, g) => suma + g.monto_centavos, 0);
}
