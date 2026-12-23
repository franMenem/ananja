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
  const { disponible, lote_id: loteId, faltantes } = leer(error.details);
  if (typeof disponible !== "number") return SIN_STOCK_SIN_NUMEROS;

  if (error.message === "STOCK_INSUFICIENTE") {
    return `Este egreso deja el stock de ${intento.producto} en ${disponible - intento.cantidad} (stock actual: ${disponible}).`;
  }

  const varios = avisoVariosPedidos(faltantes, intento.lotes);
  if (varios !== null) return varios;

  const lote = intento.lotes.find((l) => l.loteId === loteId);
  if (!lote) return SIN_STOCK_SIN_NUMEROS;
  return `Del pedido del ${fechaDeTabla(lote.fecha, hoyISO())} ${cuantas(disponible)}. ¿Querés guardarlo igual?`;
}

/** "queda 1" / "quedan 3"; un pedido en negativo se dice tal cual ("hay -3"),
 * nunca "quedan 0". */
const cuantas = (disponible: number) =>
  disponible < 0 ? `hay ${disponible}` : `${disponible === 1 ? "queda" : "quedan"} ${disponible}`;

/** El texto cuando no alcanza en 2 o más pedidos (`details.faltantes`), o
 * `null` si no vienen o alguno no se puede nombrar. */
function avisoVariosPedidos(faltantes: unknown, lotes: { loteId: string; fecha: string }[]): string | null {
  if (!Array.isArray(faltantes) || faltantes.length < 2) return null;
  const partes: string[] = [];
  for (const falta of faltantes as ({ lote_id?: unknown; disponible?: unknown } | null)[]) {
    const lote = lotes.find((l) => l.loteId === falta?.lote_id);
    const disponible = falta?.disponible;
    if (!lote || typeof disponible !== "number") return null;
    partes.push(`del ${fechaDeTabla(lote.fecha, hoyISO())} ${cuantas(disponible)}`);
  }
  const ultima = partes.pop();
  return `No alcanza en ${faltantes.length} pedidos: ${partes.join(", ")} y ${ultima}. ¿Querés guardarlo igual?`;
}
