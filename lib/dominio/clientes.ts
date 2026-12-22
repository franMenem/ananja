/**
 * Funciones puras del dominio Clientes — sin I/O, ver
 * `lib/data/clientes.ts` para las lecturas. Usado por
 * `app/(app)/clientes/page.tsx` para armar las filas del listado.
 */

import { formatDiaMesAbrev } from "@/lib/fechas";

/** Fecha para una celda de tabla: "1 oct"; con el año solo si no es el de `hoy`. */
export function fechaDeTabla(fecha: string, hoy: string): string {
  const anio = fecha.slice(0, 4);
  return anio === hoy.slice(0, 4) ? formatDiaMesAbrev(fecha) : `${formatDiaMesAbrev(fecha)} ${anio}`;
}

export type ClienteParaFila = {
  id: string;
  nombre: string;
  telefono: string | null;
};

export type ComprobanteParaStatsCliente = {
  cliente_id: string | null;
  monto_centavos: number;
  fecha: string;
};

export type DeudaParaCliente = {
  cliente_id: string | null;
  deuda_centavos: number | null;
};

export type ClienteConStats = {
  id: string;
  nombre: string;
  telefono: string | null;
  /** `null`: no se pudieron leer las compras (no es lo mismo que 0). */
  totalCentavos: number | null;
  /** Cuántos comprobantes tiene; `null` si no se pudieron leer. */
  cantidadCompras: number | null;
  /** `null` si no compró nunca o si no se pudieron leer las compras. */
  ultimaCompra: string | null;
  /** `null`: no se pudo leer la deuda. */
  deudaCentavos: number | null;
};

/**
 * Arma las filas de `/clientes`: total comprado histórico y fecha de
 * última compra (agregando `comprobantes` por `cliente_id`) + deuda
 * (`v_deuda_cliente`, sin N+1). Orden: deudores primero (deuda
 * descendente), después alfabético como desempate estable (US Ventas a
 * crédito, decisión 4 del spec).
 *
 * `comprobantes` o `deudas` en `null` quiere decir que esa lectura falló:
 * sus campos quedan en `null` en vez de 0.
 */
export function armarFilasClientes(
  clientes: ClienteParaFila[],
  comprobantes: ComprobanteParaStatsCliente[] | null,
  deudas: DeudaParaCliente[] | null,
): ClienteConStats[] {
  const stats = new Map<string, { total: number; cantidad: number; ultima: string | null }>();
  for (const c of comprobantes ?? []) {
    if (!c.cliente_id) continue;
    const prev = stats.get(c.cliente_id) ?? { total: 0, cantidad: 0, ultima: null };
    prev.total += c.monto_centavos;
    prev.cantidad += 1;
    if (!prev.ultima || c.fecha > prev.ultima) prev.ultima = c.fecha;
    stats.set(c.cliente_id, prev);
  }

  const deudaPorCliente = new Map<string, number>(
    (deudas ?? []).map((d) => [d.cliente_id ?? "", d.deuda_centavos ?? 0]),
  );

  return clientes
    .map((cliente) => {
      const s = stats.get(cliente.id);
      return {
        id: cliente.id,
        nombre: cliente.nombre,
        telefono: cliente.telefono,
        totalCentavos: comprobantes ? (s?.total ?? 0) : null,
        cantidadCompras: comprobantes ? (s?.cantidad ?? 0) : null,
        ultimaCompra: s?.ultima ?? null,
        deudaCentavos: deudas ? (deudaPorCliente.get(cliente.id) ?? 0) : null,
      };
    })
    .sort((a, b) => {
      const deudaA = a.deudaCentavos ?? 0;
      const deudaB = b.deudaCentavos ?? 0;
      if (deudaA !== deudaB) return deudaB - deudaA;
      return a.nombre.localeCompare(b.nombre);
    });
}

/**
 * Fila "Total" de `/clientes`. Una columna desconocida en alguna fila da
 * total `null`. El saldo a favor de un cliente no resta de la deuda.
 */
export function totalesClientes(filas: ClienteConStats[]): {
  compras: number | null;
  totalCentavos: number | null;
  deudaCentavos: number | null;
} {
  const sumar = (valor: (f: ClienteConStats) => number | null): number | null =>
    filas.reduce<number | null>((suma, f) => {
      const v = valor(f);
      return suma === null || v === null ? null : suma + v;
    }, 0);
  return {
    compras: sumar((f) => f.cantidadCompras),
    totalCentavos: sumar((f) => f.totalCentavos),
    deudaCentavos: sumar((f) => (f.deudaCentavos === null ? null : Math.max(f.deudaCentavos, 0))),
  };
}
