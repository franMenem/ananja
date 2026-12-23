/**
 * Aviso "Guardar igual" de una venta o una entrega cuando no alcanzan las
 * botellas. Se arma con los números de la base (`error.details`) y con el
 * intento que se mandó, no con lo que se ve después en la pantalla.
 *
 * Si la base manda `faltantes` (0103) con más de una, el aviso es una lista
 * (`lineas`, la dibuja `components/ui/texto-aviso-stock.tsx`); `mensaje` trae
 * lo mismo en un renglón. Un stock negativo se dice tal cual, nunca "quedan 0".
 */

import { fechaDeTabla, hoyISO } from "@/lib/fechas";
import { envase } from "@/lib/negocio";

export type AvisoStock = {
  mensaje: string;
  /** Solo en la venta que falta del depósito con un único renglón: el número
   * grande de la hoja. */
  disponible: number | null;
  /** Varias faltas: una línea por cada una; la pregunta va aparte. */
  lineas?: string[];
};

export const PREGUNTA_GUARDAR_IGUAL = "¿Querés guardarlo igual?";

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
const numero = (valor: unknown) => (typeof valor === "number" ? valor : null);

type Falta = { tipo: "lote" | "total"; producto_id?: unknown; producto?: unknown; lote_id?: unknown; disponible?: unknown };

function fechaDelPedido(lotes: ContextoAvisoStock["lotes"], loteId: unknown, productoId: unknown): string | null {
  const fecha = lotes.find((l) => l.loteId === loteId && l.productoId === productoId)?.fecha;
  return fecha ? fechaDeTabla(fecha, hoyISO()) : null;
}

function lineaDeFalta(falta: Falta, { items, productos, lotes }: ContextoAvisoStock): string {
  const producto = productos.find((p) => p.id === falta.producto_id);
  const nombre = typeof falta.producto === "string" ? falta.producto : (producto?.nombre ?? "ese producto");
  const disponible = numero(falta.disponible);
  const delProducto = items.filter((i) => i.producto_id === falta.producto_id);
  const botellas = envase(2);

  if (falta.tipo === "total") {
    // Con varios renglones del tamaño, `disponible` ya descuenta los de antes.
    if (disponible === null || delProducto.length !== 1) return `${nombre}: no alcanzan en el depósito.`;
    const hay = disponible < 0 ? `hay ${disponible}` : `${queda(disponible)} ${disponible}`;
    return `${nombre}: ${hay} en el depósito.`;
  }

  const fecha = fechaDelPedido(lotes, falta.lote_id, falta.producto_id);
  const pedido = fecha ? `Del pedido del ${fecha}` : "De un pedido";
  const delPedido = delProducto.filter((i) => i.lote_id === falta.lote_id);
  const cierto = delPedido.length === 1 && delProducto.every((i) => i.lote_id);
  const cantidad = cierto ? delPedido[0].cantidad : null;
  if (disponible === null || cantidad === null || cantidad <= disponible) {
    return `${pedido} no alcanzan las ${botellas} de ${nombre}.`;
  }
  if (disponible < 0) return `${pedido} hay ${disponible} de ${nombre} y estás sacando ${cantidad}.`;
  const faltan = cantidad - disponible;
  return `${pedido} ${queda(disponible)} ${disponible} de ${nombre} y estás sacando ${cantidad}: ${faltan === 1 ? "falta" : "faltan"} ${faltan}.`;
}

/** La lista de todo lo que falta, o `null` si el detalle no trae más de una
 * falta (ahí valen los textos de una sola). */
export function listaDeFaltantes(details: string | null | undefined, contexto: ContextoAvisoStock): AvisoStock | null {
  const crudas = leer(details).faltantes;
  if (!Array.isArray(crudas)) return null;
  const faltas = crudas.filter(
    (f): f is Falta => typeof f === "object" && f !== null && ((f as Falta).tipo === "lote" || (f as Falta).tipo === "total"),
  );
  if (faltas.length < 2) return null;
  const lineas = faltas.map((f) => lineaDeFalta(f, contexto));
  return { mensaje: `${lineas.join(" ")} ${PREGUNTA_GUARDAR_IGUAL}`, disponible: null, lineas };
}

/** Degustación de feria: dice tamaño y pedido con el detalle de la base.
 * `null` si el error no es de stock. */
export function mensajeFaltaDegustacion(
  error: { message?: string; details?: string | null },
  { productos, lotes }: Pick<ContextoAvisoStock, "productos" | "lotes">,
): string | null {
  const esDeUnPedido = error.message === "STOCK_LOTE_INSUFICIENTE";
  if (!esDeUnPedido && error.message !== "STOCK_INSUFICIENTE") return null;
  const detalle = leer(error.details);
  const producto = productos.find((p) => p.id === detalle.producto_id);
  const nombre = typeof detalle.producto === "string" ? detalle.producto : producto?.nombre;
  const deQue = nombre ? ` de ${nombre}` : "";
  const fecha = fechaDelPedido(lotes, detalle.lote_id, detalle.producto_id);
  const donde = !esDeUnPedido ? "en el depósito" : fecha ? `en el pedido del ${fecha}` : "en ese pedido";
  return `No alcanzan las ${envase(2)}${deQue} ${donde} para la degustación.`;
}

/** `null` si el error no es de stock. */
export function avisoStock(
  error: { message?: string; details?: string | null },
  contexto: ContextoAvisoStock,
): AvisoStock | null {
  const { forma, items, productos, lotes } = contexto;
  const esDeUnPedido = error.message === "STOCK_LOTE_INSUFICIENTE";
  if (!esDeUnPedido && error.message !== "STOCK_INSUFICIENTE") return null;

  const lista = listaDeFaltantes(error.details, contexto);
  if (lista) return lista;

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
    if (disponible === null || cantidad <= Math.max(disponible, 0)) {
      return sinNumeros(`No alcanzan las ${botellas} de ${nombre} en ese pedido.`);
    }
    const fecha = fechaDelPedido(lotes, detalle.lote_id, producto?.id);
    const pedido = fecha ? `Del pedido del ${fecha}` : "De ese pedido";
    if (disponible < 0) {
      return sinNumeros(`${pedido} hay ${disponible} de ${nombre} y estás sacando ${cantidad}. ${PREGUNTA_GUARDAR_IGUAL}`);
    }
    const faltan = cantidad - disponible;
    return sinNumeros(
      `${pedido} ${queda(disponible)} ${disponible} de ${nombre} y estás sacando ${cantidad}: ${faltan === 1 ? "falta" : "faltan"} ${faltan}. ${PREGUNTA_GUARDAR_IGUAL}`,
    );
  }

  // Con varios renglones del producto, `disponible` ya descuenta los de antes.
  if (disponible === null || delProducto.length !== 1) {
    return sinNumeros(`No alcanzan las ${botellas} de ${nombre} en el depósito.`);
  }
  const hay = disponible < 0 ? `hay ${disponible}` : `${queda(disponible)} ${disponible}`;
  if (forma === "entrega") return sinNumeros(`${nombre}: ${hay} en el depósito.`);
  const cantidad = delProducto[0].cantidad;
  const unidades = disponible === 1 ? "unidad" : "unidades";
  const sujeto =
    disponible < 0
      ? `Hay ${disponible} de ${nombre} en el depósito`
      : `${disponible === 1 ? "Queda" : "Quedan"} ${disponible} ${unidades} de ${nombre}`;
  return {
    mensaje: `${sujeto} y estás vendiendo ${cantidad}. Si guardás igual, el depósito queda en ${disponible - cantidad}.`,
    disponible,
  };
}
