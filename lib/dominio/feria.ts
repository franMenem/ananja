/**
 * Feria de revendedoras — cálculos puros (sin Supabase ni React).
 *
 * El admin arma la feria y le carga a cada revendedora las botellas que se
 * lleva. Al final ella cierra su parte diciendo, por producto, cuántas
 * devuelve y cuántas se usaron para degustar; lo que falta se considera
 * vendido: `vendidas = llevadas - ya vendidas - devueltas - degustadas` (las
 * "ya vendidas" son ventas normales cargadas antes del cierre). La base hace el
 * mismo cálculo dentro de `feria_cerrar_participacion` (migración 0078);
 * esto es el espejo para mostrar el resumen ANTES de guardar.
 */

import { ERRORES_RPC_COMUNES, traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { listar } from "@/lib/dominio/feria-precio-eliminar";
import { formatCentavos } from "@/lib/money";

export type MedioFeria = "efectivo" | "mercado_pago" | "banco";

export type ProductoCierreFeria = {
  productoId: string;
  nombre: string;
  /** Botellas que se llevó a la feria (suma de sus entregas de feria). */
  entregadas: number;
  /** Botellas de la feria que ya vendió por el flujo normal antes del cierre
   * (ventas atribuidas por FIFO a sus entregas de feria). Default 0. */
  yaVendidas?: number;
  /** Precio de feria fijado por el admin; `null` si no tiene. */
  precioCentavos: number | null;
};

export type FilaCierreFeria = {
  productoId: string;
  nombre: string;
  entregadas: number;
  /** Ya vendidas antes del cierre (no se vuelven a vender). */
  yaVendidas: number;
  devueltas: number;
  degustadas: number;
  /** Vendidas NUEVAS de este cierre (sin las `yaVendidas`). */
  vendidas: number;
  /** Precio con el que se vende: el corregido por ella o el de la feria. */
  precioCentavos: number | null;
  subtotalCentavos: number;
};

export type CierreFeria = {
  filas: FilaCierreFeria[];
  totalCentavos: number;
  errores: string[];
};

function cantidadValida(n: number): boolean {
  return Number.isInteger(n) && n >= 0;
}

/**
 * Resumen del cierre de una participación. `devueltas`/`degustadas` son
 * `productoId -> cantidad` (faltante = 0). `precios` son los precios
 * corregidos por la revendedora (`productoId -> centavos`; `null`/ausente =
 * se usa el de la feria). No lanza: los problemas salen en `errores`, en
 * español, para mostrarlos tal cual.
 */
export function calcularCierreFeria(
  productos: ProductoCierreFeria[],
  devueltas: Record<string, number>,
  degustadas: Record<string, number>,
  precios: Record<string, number | null>,
): CierreFeria {
  const errores: string[] = [];
  const filas: FilaCierreFeria[] = [];
  let totalCentavos = 0;

  for (const p of productos) {
    const dev = devueltas[p.productoId] ?? 0;
    const deg = degustadas[p.productoId] ?? 0;

    if (!cantidadValida(dev) || !cantidadValida(deg)) {
      errores.push(`Revisá las cantidades de ${p.nombre}.`);
    }

    const ya = p.yaVendidas ?? 0;
    const vendidas = p.entregadas - ya - dev - deg;
    if (vendidas < 0) {
      errores.push(`Devolviste o degustaste más ${p.nombre} de las que te llevaste.`);
    }

    const corregido = precios[p.productoId];
    const precioCentavos = corregido != null ? corregido : p.precioCentavos;

    if (vendidas > 0 && (precioCentavos == null || precioCentavos <= 0)) {
      errores.push(`Falta el precio de ${p.nombre}.`);
    }

    const subtotalCentavos =
      vendidas > 0 && precioCentavos != null && precioCentavos > 0 ? vendidas * precioCentavos : 0;
    totalCentavos += subtotalCentavos;

    filas.push({
      productoId: p.productoId,
      nombre: p.nombre,
      entregadas: p.entregadas,
      yaVendidas: ya,
      devueltas: dev,
      degustadas: deg,
      vendidas,
      precioCentavos,
      subtotalCentavos,
    });
  }

  return { filas, totalCentavos, errores };
}

/**
 * Medio de pago que se le pone a las ventas: el de la plata si exactamente un
 * monto es mayor a cero; con dos o más (o ninguno), `null` (mismo criterio
 * que `feria_cerrar_participacion`).
 */
export function medioDeMontos(
  efectivoCentavos: number,
  mercadoPagoCentavos: number,
  bancoCentavos: number,
): MedioFeria | null {
  const con: MedioFeria[] = [];
  if (efectivoCentavos > 0) con.push("efectivo");
  if (mercadoPagoCentavos > 0) con.push("mercado_pago");
  if (bancoCentavos > 0) con.push("banco");
  return con.length === 1 ? con[0] : null;
}

/**
 * Cuánto se juntó de más o de menos respecto de lo vendido:
 * `cobrado - total`. Positivo = sobra plata, negativo = falta, 0 = cuadra.
 */
export function diferenciaPlata(totalCentavos: number, cobradoCentavos: number): number {
  return cobradoCentavos - totalCentavos;
}

/** Errores de las funciones de feria (0078), código -> mensaje. */
export const ERRORES_FERIA: Record<string, string> = {
  OPERACION_YA_GUARDADA:
    "El primer intento sí se había guardado, con lo que habías puesto antes. Abrí la feria para corregirlo.",
  ...ERRORES_RPC_COMUNES,
  FERIA_CERRADA: "Esta feria ya está cerrada.",
  FERIA_NO_ENCONTRADA: "No encontramos esa feria.",
  PARTICIPACION_CERRADA: "Ya cerraste tu participación en esta feria.",
  PARTICIPANTE_NO_ENCONTRADO: "Esa persona no participa de esta feria.",
  PARTICIPANTES_PENDIENTES: "Todavía hay participantes sin cerrar.",
  PARTICIPANTE_CON_MOVIMIENTOS:
    "Esa persona ya tiene botellas o ventas en esta feria, no se la puede sacar.",
  VENTA_DE_FERIA:
    "Esta venta es de una feria. Si hay que corregirla, pedile a un admin que reabra tu participación.",
  VENTA_CON_RENDICION: "Una de esas ventas ya generó una rendición. Corregí la rendición primero.",
  CANTIDAD_INVALIDA: "Estás devolviendo más de lo que se llevó.",
  PRECIO_NO_ASIGNADO: "Falta el precio de feria de un producto.",
  PRECIO_INVALIDO: "Revisá los precios: tienen que ser mayores a cero.",
  NOMBRE_INVALIDO: "Poné un nombre para la feria.",
  FECHA_INVALIDA: "Revisá la fecha.",
  FECHA_FUTURA: "La fecha no puede ser posterior a hoy.",
  FECHA_ANTERIOR_A_ENTREGA:
    "La fecha es anterior a la entrega de esas botellas. Revisá la fecha.",
  MONTO_INVALIDO: "Revisá la plata que juntaste: no puede ser negativa.",
  REVENDEDOR_INVALIDO: "Esta persona no puede participar de una feria.",
  STOCK_REVENDEDOR_INSUFICIENTE:
    "Esa persona no tiene tantas botellas en su poder. Revisá las cantidades.",
  STOCK_LOTE_INSUFICIENTE: "No hay stock suficiente para esa degustación.",
  STOCK_INSUFICIENTE: "No hay stock suficiente para esa degustación.",
  SIN_ITEMS: "Elegí al menos un producto y una cantidad.",
  LOTE_INVALIDO: "Ese pedido no tiene ese producto.",
  ITEM_DUPLICADO: "Hay un producto repetido. Juntá las cantidades.",
  FERIA_CAMBIO: "La feria cambió mientras la mirabas. Revisá cómo quedó y volvé a intentar.",
  PRODUCTO_INVALIDO: "Esa persona no llevó ese tamaño a la feria.",
};

/** Códigos de feria que además se muestran en las pantallas de venta propia
 * (`mensajeErrorVentaPropia`). Sin `CANTIDAD_INVALIDA` ni
 * `PRECIO_NO_ASIGNADO`: ahí ya significan otra cosa. */
export const ERRORES_FERIA_EN_VENTA_PROPIA: Record<string, string> = {
  FERIA_CERRADA: ERRORES_FERIA.FERIA_CERRADA,
  PARTICIPACION_CERRADA: ERRORES_FERIA.PARTICIPACION_CERRADA,
  PARTICIPANTES_PENDIENTES: ERRORES_FERIA.PARTICIPANTES_PENDIENTES,
  PARTICIPANTE_CON_MOVIMIENTOS: ERRORES_FERIA.PARTICIPANTE_CON_MOVIMIENTOS,
  VENTA_DE_FERIA: ERRORES_FERIA.VENTA_DE_FERIA,
};

/** Lo que viene en `error.details` (texto JSON) al rechazar una reapertura.
 * Ausente o ilegible = `{}`. */
function leerDetalle(detalle: string | null | undefined): Record<string, unknown> {
  try {
    const d: unknown = JSON.parse(detalle ?? "");
    return typeof d === "object" && d !== null ? (d as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const esCantidad = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

/** `DEPOSITO_SIN_BOTELLAS` (0100): reabrir sacaría botellas que ya salieron del
 * depósito o de un pedido (`lote_id`). Sin los dos números no se inventa ninguno. */
function mensajeDepositoSinBotellas(detalle: string | null | undefined): string {
  const { producto, lote_id, disponible, sale } = leerDetalle(detalle);
  const de = typeof producto === "string" && producto ? ` de ${producto}` : "";
  const enPedido = typeof lote_id === "string" && lote_id !== "";
  const arreglo = "Corregí o eliminá antes la salida que";

  if (!esCantidad(sale) || sale === 0 || !esCantidad(disponible)) {
    const lugar = enPedido ? "en ese pedido" : "en el depósito";
    return `No se puede reabrir: no alcanzan las botellas${de} ${lugar}. ${arreglo} las usó.`;
  }

  const botellas = sale === 1 ? "botella" : "botellas";
  const lugar = enPedido ? "de ese pedido" : "del depósito";
  const quedan = disponible === 1 ? "queda" : "quedan";
  return `No se puede reabrir: saca ${sale} ${botellas}${de} ${lugar} y ${quedan} ${disponible}. ${arreglo} ${sale === 1 ? "la" : "las"} usó.`;
}

/** `ENTREGA_CON_DEVOLUCIONES` al eliminar la feria: qué se puede hacer depende
 * de dónde salió la devolución. */
function mensajeConDevoluciones(detalle: string | null | undefined): string {
  const { persona, origen } = leerDetalle(detalle);
  const quien = typeof persona === "string" && persona ? persona : "Una participante";
  switch (origen) {
    case "manual":
      return `No se puede eliminar: ${quien} ya devolvió botellas de ese pedido. Eliminá primero esa devolución desde su ficha.`;
    case "feria":
      return `No se puede eliminar: ${quien} ya cerró otra feria con botellas de ese pedido y vendió después. Revisá en su ficha si hay una devolución a mano o una venta de ese pedido para corregir.`;
    case "automatica":
      return `No se puede eliminar: ${quien} tiene ventas de ese pedido con «agarra directo», y su parte no se puede deshacer.`;
    default:
      return `No se puede eliminar: ${quien} ya devolvió botellas de ese pedido.`;
  }
}

export function mensajeErrorFeria(codigo: string | null | undefined, detalle?: string | null): string {
  if (codigo === "DEPOSITO_SIN_BOTELLAS") return mensajeDepositoSinBotellas(detalle);
  if (codigo === "ENTREGA_CON_DEVOLUCIONES") return mensajeConDevoluciones(detalle);
  if (codigo === "ENTREGA_CON_VENTAS") {
    const { persona } = leerDetalle(detalle);
    const quien = typeof persona === "string" && persona ? persona : "una participante";
    return `No se puede eliminar: ${quien} tiene ventas viejas que usan estas botellas.`;
  }
  if (codigo === "PARTES_CERRADAS") {
    const { personas } = leerDetalle(detalle);
    const nombres = Array.isArray(personas) ? personas.filter((n): n is string => typeof n === "string") : [];
    if (nombres.length === 0) return "No se puede eliminar: alguien ya cerró su parte.";
    return `No se puede eliminar: ${listar(nombres)} ya ${nombres.length === 1 ? "cerró" : "cerraron"} su parte.`;
  }
  return traducirErrorRpc(codigo, ERRORES_FERIA, "No se pudo guardar. Probá de nuevo.");
}

/** Errores de la hoja "Cambiar lo que le cobrás" (`feria_cambiar_precio`). */
export function mensajeErrorPrecioFeria(codigo: string | null | undefined, detalle?: string | null): string {
  const d = leerDetalle(detalle);
  const nombre = (clave: string) => (typeof d[clave] === "string" && d[clave] ? (d[clave] as string) : null);

  switch (codigo) {
    case "PARTICIPACION_CERRADA":
      return "Ya cerró su parte. Reabrila para cambiar el precio.";
    case "VENTA_DE_OTRA_FERIA": {
      const feria = nombre("feria");
      return `No se puede cambiar: algunas de estas botellas se vendieron en el cierre de ${feria ? `«${feria}»` : "otra feria"}.`;
    }
    case "PLATA_YA_DEPOSITADA": {
      const quien = nombre("tenedor") ?? "quien le cobra";
      const pendiente = d.pendiente_centavos;
      const avisado =
        esCantidad(pendiente) && pendiente > 0 ? ` (tiene avisado un depósito de ${formatCentavos(pendiente)})` : "";
      return `No se puede cambiar: ${quien} ya le pasó a Ananja más de lo que quedaría${avisado}. Si falta cobrar la diferencia, cargá primero ese pago y volvé a intentar.`;
    }
    case "DIFERENCIA_YA_PAGADA": {
      const quien = nombre("encargado") ?? "su encargado";
      return `No se puede cambiar: a ${quien} ya se le pagó la diferencia por estas ventas y quedaría cobrado de más. Primero eliminá ese pago (gasto "Diferencias de encargados").`;
    }
    default:
      return mensajeErrorFeria(codigo, detalle);
  }
}
