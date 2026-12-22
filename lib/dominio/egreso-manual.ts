/**
 * Avisos de "Sacar botellas" (`registrar_egreso_manual` con
 * `p_permitir_negativo: false`): la base controla el stock con su candado y
 * manda los números en `error.details`. Funciones puras.
 */

import { fechaDeTabla, hoyISO } from "@/lib/fechas";

export const SIN_STOCK_SIN_NUMEROS = "No hay tantas botellas en el depósito.";

function leer(details: string | null | undefined): Record<string, unknown> {
  try {
    const valor: unknown = JSON.parse(details ?? "");
    return typeof valor === "object" && valor !== null ? (valor as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Texto del aviso "Guardar igual", o `null` si el error no es de stock.
 * Con `details` ausente o con otra forma, el aviso sale sin números.
 */
export function avisoStockEgreso(
  error: { message?: string; details?: string | null },
  intento: { producto: string; cantidad: number; lotes: { loteId: string; fecha: string }[] },
): string | null {
  if (error.message !== "STOCK_INSUFICIENTE" && error.message !== "STOCK_LOTE_INSUFICIENTE") return null;
  const { disponible, lote_id: loteId } = leer(error.details);
  if (typeof disponible !== "number") return SIN_STOCK_SIN_NUMEROS;

  if (error.message === "STOCK_INSUFICIENTE") {
    return `Este egreso deja el stock de ${intento.producto} en ${disponible - intento.cantidad} (stock actual: ${disponible}).`;
  }

  const lote = intento.lotes.find((l) => l.loteId === loteId);
  if (!lote) return SIN_STOCK_SIN_NUMEROS;
  const quedan = disponible === 1 ? "queda" : "quedan";
  return `Del pedido del ${fechaDeTabla(lote.fecha, hoyISO())} ${quedan} ${disponible}. ¿Querés guardarlo igual?`;
}
