/**
 * Armado de las tablas de Ventas, Pagos informados, detalle de venta y ficha
 * de cliente. Funciones puras; los totales solo suman filas que se muestran.
 */

import type { FiltroEstadoPago, PagoRevendedorFila } from "@/lib/dominio/pagos-revendedor";
import type { MedioPago } from "@/lib/etiquetas/medio-pago";
import { rotuloGrupoFecha } from "@/lib/fechas";

/** Filas agrupadas por "Hoy" / mes, conservando el orden en que llegan. */
export function agruparPorFecha<T extends { fecha: string }>(filas: T[], hoy: string): [string, T[]][] {
  const grupos = new Map<string, T[]>();
  for (const fila of filas) {
    const rotulo = rotuloGrupoFecha(fila.fecha, hoy);
    const lista = grupos.get(rotulo) ?? [];
    lista.push(fila);
    grupos.set(rotulo, lista);
  }
  return [...grupos.entries()];
}

export function totalMontos(filas: { montoCentavos: number }[]): number {
  return filas.reduce((suma, f) => suma + f.montoCentavos, 0);
}

/** Fila "Total" de Pagos informados: los rechazados no se suman, salvo que sean
 * lo único que se está mirando. */
export function totalPagos(
  filas: Pick<PagoRevendedorFila, "montoCentavos" | "estado">[],
  filtro: FiltroEstadoPago,
): { etiqueta: string; centavos: number } {
  if (filtro === "rechazado") return { etiqueta: "Total rechazado", centavos: totalMontos(filas) };
  const centavos = totalMontos(filas.filter((f) => f.estado !== "rechazado"));
  return { etiqueta: filtro === "todos" ? "Total sin rechazados" : "Total", centavos };
}

export type FilaCobro = {
  clave: string;
  /** La venta que se cobró. */
  ventaId: string;
  /** `null`: se cobró al momento de la venta (no hay cobro para borrar). */
  cobroId: string | null;
  fecha: string;
  medioPago: MedioPago;
  montoCentavos: number;
  nota: string | null;
};

type VentaCobrada = { id: string; fecha: string; medio_pago: MedioPago; cobrado_centavos: number };
type CobroLeido = {
  id: string;
  comprobante_id?: string | null;
  monto_centavos: number;
  medio_pago: MedioPago;
  fecha: string;
  nota?: string | null;
};

/**
 * Los cobros posteriores más una fila "Al momento de la venta" por cada venta
 * que se cobró en el acto, así el total coincide con "Cobrado". Más nuevos
 * primero; los cobros conservan el orden en que llegan.
 */
export function filasDeCobros(ventas: VentaCobrada[], cobros: CobroLeido[]): FilaCobro[] {
  const posteriores = cobros.map((c): FilaCobro => ({
    clave: c.id,
    ventaId: c.comprobante_id ?? "",
    cobroId: c.id,
    fecha: c.fecha,
    medioPago: c.medio_pago,
    montoCentavos: c.monto_centavos,
    nota: c.nota ?? null,
  }));
  const alVender = ventas
    .filter((v) => v.cobrado_centavos > 0)
    .map((v): FilaCobro => ({
      clave: `venta-${v.id}`,
      ventaId: v.id,
      cobroId: null,
      fecha: v.fecha,
      medioPago: v.medio_pago,
      montoCentavos: v.cobrado_centavos,
      nota: null,
    }));
  return [...posteriores, ...alVender].sort((a, b) => b.fecha.localeCompare(a.fecha));
}
