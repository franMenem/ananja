/**
 * Aviso "Guardar igual" de una venta o una entrega cuando no alcanzan las
 * botellas. Se arma con los números de la base (`error.details`) y con el
 * intento que se mandó, no con lo que se ve después en la pantalla.
 */

import { fechaDeTabla, hoyISO } from "@/lib/fechas";
import { envase } from "@/lib/negocio";

export type AvisoStock = {
  mensaje: string;
  /** Solo en la venta que falta del depósito con un único renglón: el número
   * grande de la hoja. */
  disponible: number | null;
};

export type ContextoAvisoStock = {
  forma: "venta" | "entrega";
  /** Los renglones que se mandaron. */
  items: { producto_id: string; lote_id?: string; cantidad: number }[];
  productos: { id: string; nombre: string }[];
  lotes: { loteId: string; productoId: string; fecha: string }[];
};

function leer(details: string | null | undefined): Record<string, unknown> {
  try {
    const valor: unknown = JSON.parse(details ?? "");
    return typeof valor === "object" && valor !== null ? (valor as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const queda = (n: number) => (n === 1 ? "queda" : "quedan");
const sinNumeros = (mensaje: string): AvisoStock => ({ mensaje, disponible: null });

/** `null` si el error no es de stock. */
export function avisoStock(
  error: { message?: string; details?: string | null },
  { forma, items, productos, lotes }: ContextoAvisoStock,
): AvisoStock | null {
  const esDeUnPedido = error.message === "STOCK_LOTE_INSUFICIENTE";
  if (!esDeUnPedido && error.message !== "STOCK_INSUFICIENTE") return null;

  const detalle = leer(error.details);
  const disponible = typeof detalle.disponible === "number" ? detalle.disponible : null;
  const producto = productos.find((p) => p.id === detalle.producto_id || p.nombre === detalle.producto);
  const nombre =
    typeof detalle.producto === "string" ? detalle.producto : (producto?.nombre ?? "ese producto");
  const delProducto = items.filter((i) => i.producto_id === producto?.id);
  const botellas = envase(2);

  if (esDeUnPedido) {
    const cantidad = delProducto
      .filter((i) => typeof detalle.lote_id === "string" && i.lote_id === detalle.lote_id)
      .reduce((total, i) => total + i.cantidad, 0);
    const quedan = disponible === null ? null : Math.max(disponible, 0);
    if (quedan === null || cantidad <= quedan) {
      return sinNumeros(`No alcanzan las ${botellas} de ${nombre} en ese pedido.`);
    }
    const fecha = lotes.find((l) => l.loteId === detalle.lote_id && l.productoId === producto?.id)?.fecha;
    const pedido = fecha ? `Del pedido del ${fechaDeTabla(fecha, hoyISO())}` : "De ese pedido";
    const faltan = cantidad - quedan;
    return sinNumeros(
      `${pedido} ${queda(quedan)} ${quedan} de ${nombre} y estás sacando ${cantidad}: ${faltan === 1 ? "falta" : "faltan"} ${faltan}. ¿Querés guardarlo igual?`,
    );
  }

  // Con varios renglones del producto, `disponible` ya descuenta los de antes.
  if (disponible === null || delProducto.length !== 1) {
    return sinNumeros(`No alcanzan las ${botellas} de ${nombre} en el depósito.`);
  }
  const quedan = Math.max(disponible, 0);
  if (forma === "entrega") return sinNumeros(`${nombre}: ${queda(quedan)} ${quedan} en el depósito.`);
  const cantidad = delProducto[0].cantidad;
  return {
    mensaje: `${quedan === 1 ? "Queda" : "Quedan"} ${quedan} ${quedan === 1 ? "unidad" : "unidades"} de ${nombre} y estás vendiendo ${cantidad}. Si guardás igual, el depósito queda en ${disponible - cantidad}.`,
    disponible: quedan,
  };
}
