/**
 * Reglas de las pantallas en tabla de la revendedora (`/mi/ventas`,
 * `/mi/ganancia`, `/mi/pagar`). `null` = no se pudo leer: nunca vale 0.
 * Funciones puras, sin Supabase.
 */

import { calcularDeudaConPendientes, type PagoMonto } from "@/lib/dominio/pagos-revendedor";

/** Aclaración que acompaña a un total que dejó afuera ventas sin precio. */
export function textoSinPrecio(cantidad: number): string {
  return `${cantidad} sin precio cargado`;
}

/**
 * Qué se puede decir en "Lo que debés": "Al día" solo si se leyeron la deuda y
 * los pagos; "por confirmar" solo si se leyeron los pagos.
 */
export function estadoLoQueDebes(
  debeCentavos: number | null,
  pendienteCentavos: number | null,
): { alDia: boolean; porConfirmarCentavos: number | null } {
  return {
    alDia: debeCentavos !== null && pendienteCentavos !== null && debeCentavos <= 0 && pendienteCentavos <= 0,
    porConfirmarCentavos: pendienteCentavos !== null && pendienteCentavos > 0 ? pendienteCentavos : null,
  };
}

/**
 * Lo que necesita "Pagar a…": la deuda, lo informado sin confirmar y con cuánto
 * precargar el monto (0 = vacío, también cuando falta alguna de las lecturas).
 */
export function datosDelPago(
  saldoCentavos: number | null,
  pagos: PagoMonto[] | null,
): { debeCentavos: number | null; pendienteCentavos: number | null; sugeridoCentavos: number } {
  const resumen = calcularDeudaConPendientes(saldoCentavos ?? 0, pagos ?? []);
  return {
    debeCentavos: saldoCentavos,
    pendienteCentavos: pagos === null ? null : resumen.pendienteCentavos,
    sugeridoCentavos: saldoCentavos === null || pagos === null ? 0 : resumen.aPagarSugeridoCentavos,
  };
}
