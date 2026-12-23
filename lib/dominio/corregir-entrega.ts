/**
 * Eliminar y corregir entregas y devoluciones (0096): qué se puede hacer
 * desde la ficha y por qué, el armado de lo que recibe
 * `corregir_entrega_revendedor` y el texto de cada error. Funciones puras.
 *
 * La base es la que decide; acá solo se evita ofrecer lo que seguro rechaza.
 * Lo que no se pudo leer no habilita nada.
 */

import { fechaDeTabla } from "@/lib/fechas";
import { traducirErrorRpc, ERRORES_RPC_COMUNES } from "@/lib/dominio/errores-rpc";
import { MENSAJE_NO_SABEMOS } from "@/lib/dominio/corte";

// --- Ventas atadas a los ítems ---------------------------------------------

export interface VentaDeItem {
  entrega_item_id?: string | null;
  cantidad: number;
  fecha: string;
  feria_id?: string | null;
}

export interface VendidoDeItem {
  vendidas: number;
  /** De esas, las que salieron del cierre de una feria. */
  enFeria: number;
  /** Fecha de la primera venta atada. */
  primeraFecha: string;
}

export function ventasPorItem(ventas: readonly VentaDeItem[]): Map<string, VendidoDeItem> {
  const mapa = new Map<string, VendidoDeItem>();
  for (const v of ventas) {
    if (!v.entrega_item_id) continue;
    const previo = mapa.get(v.entrega_item_id) ?? { vendidas: 0, enFeria: 0, primeraFecha: v.fecha };
    mapa.set(v.entrega_item_id, {
      vendidas: previo.vendidas + v.cantidad,
      enFeria: previo.enFeria + (v.feria_id ? v.cantidad : 0),
      primeraFecha: v.fecha < previo.primeraFecha ? v.fecha : previo.primeraFecha,
    });
  }
  return mapa;
}

// --- Qué se puede hacer desde la ficha --------------------------------------

export const NOTA_AUTOMATICA = "Se anotó sola con una venta. Se corrige borrando esa venta.";
export const NOTA_SIN_COMPROBAR = "No se pudo comprobar si se puede cambiar.";
export const NOTA_VENTAS_DE_FERIA =
  "Parte se vendió en el cierre de una feria: para eliminarla, reabrí su parte.";

export interface AccionesEntrega {
  corregir: boolean;
  eliminar: boolean;
  /** Frase del detalle de la fila; `null` si no hay nada que aclarar. */
  nota: string | null;
}

export function accionesDeEntrega(args: {
  tipo: "entrega" | "devolucion";
  automatica: boolean;
  /** Ventas de cada ítem de la entrega (`vendidas` 0 si no tiene); `null` si
   * no se pudieron leer las ventas o los ítems. */
  items: readonly { vendidas: number; enFeria: number }[] | null;
}): AccionesEntrega {
  const { tipo, automatica, items } = args;
  if (automatica) return { corregir: false, eliminar: false, nota: NOTA_AUTOMATICA };
  if (items === null || items.length === 0) return { corregir: false, eliminar: false, nota: NOTA_SIN_COMPROBAR };
  if (tipo === "devolucion") return { corregir: false, eliminar: true, nota: null };
  const vendidas = items.reduce((acc, i) => acc + i.vendidas, 0);
  if (vendidas === 0) return { corregir: true, eliminar: true, nota: null };
  const deFeria = items.some((i) => i.enFeria > 0);
  return {
    corregir: true,
    eliminar: false,
    nota: deFeria ? NOTA_VENTAS_DE_FERIA : `Ya se vendieron ${vendidas}: para eliminarla, borrá primero esas ventas.`,
  };
}

// --- Textos de la hoja de eliminar ------------------------------------------

/** "3 × Botella 500 ml, 2 × Botella 250 ml"; "5 botellas" si falta un nombre. */
export function textoBotellas(items: readonly { cantidad: number; nombre: string | null }[]): string {
  if (items.some((i) => !i.nombre)) {
    const total = items.reduce((acc, i) => acc + i.cantidad, 0);
    return `${total} ${total === 1 ? "botella" : "botellas"}`;
  }
  return items.map((i) => `${i.cantidad} × ${i.nombre}`).join(", ");
}

export function textoConfirmarEliminar(args: {
  tipo: "entrega" | "devolucion";
  botellas: string;
  fecha: string;
  hoy: string;
  nombre: string;
}): { titulo: string; texto: string } {
  if (args.tipo === "devolucion") {
    return {
      titulo: "¿Eliminar esta devolución?",
      texto: `Las botellas vuelven a figurar en poder de ${args.nombre}. No se puede deshacer.`,
    };
  }
  return {
    titulo: "¿Eliminar esta entrega?",
    texto: `${args.botellas} del ${fechaDeTabla(args.fecha, args.hoy)}. Las botellas vuelven al depósito. No se puede deshacer.`,
  };
}

/** "queda 1", "quedan 3". */
const quedanN = (n: number) => `${n === 1 ? "queda" : "quedan"} ${n}`;

// --- Errores -----------------------------------------------------------------

/** Lo que llega de supabase-js cuando una RPC falla. */
export interface ErrorRpcEntrega {
  message?: string | null;
  details?: unknown;
}

type Detalle = Record<string, unknown>;

/** `detail` de Postgres → objeto. Ausente o con otra forma → `{}`. */
export function leerDetalle(details: unknown): Detalle {
  let valor = details;
  if (typeof valor === "string") {
    try {
      valor = JSON.parse(valor);
    } catch {
      return {};
    }
  }
  return valor !== null && typeof valor === "object" && !Array.isArray(valor) ? (valor as Detalle) : {};
}

function numero(detalle: Detalle, clave: string): number | null {
  const crudo = detalle[clave];
  const n = typeof crudo === "number" ? crudo : typeof crudo === "string" && crudo.trim() !== "" ? Number(crudo) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function texto(detalle: Detalle, clave: string): string | null {
  const v = detalle[clave];
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

const DEVOLUCIONES_POR_ORIGEN: Record<string, string> = {
  feria: "Ella devolvió botellas de este pedido al cerrar una feria. Reabrí su parte en la feria.",
  manual: "Ella ya devolvió botellas de este pedido y sin esta entrega no cierra. Eliminá primero la devolución.",
  automatica:
    "Hay ventas de este mismo pedido que se cargaron con «agarra directo». Borrá primero esas ventas.",
};

const DEVOLUCIONES_SIN_ORIGEN =
  "Ella ya devolvió botellas de este pedido y la cuenta no cierra. Revisá primero sus devoluciones.";

const FIJOS: Record<string, string> = {
  ...ERRORES_RPC_COMUNES,
  ENTREGA_AUTOMATICA: NOTA_AUTOMATICA,
  DEVOLUCION_DE_FERIA: "La cargó el cierre de la feria. Para cambiarla, reabrí su parte.",
  FERIA_CERRADA: "La feria está cerrada. Reabrila primero.",
  PARTICIPACION_CERRADA: "Ya se cerró su parte de la feria. Reabrila primero.",
  ENTREGA_CON_VENTAS_DE_FERIA:
    "Parte de estas botellas se vendió en el cierre de una feria. Reabrí su parte en la feria.",
  SOLO_ENTREGAS: "Las devoluciones no se corrigen: eliminala y cargala de nuevo.",
  ENTREGA_CAMBIO: "La entrega cambió mientras la editabas. Volvé a abrirla.",
  ITEM_DESCONOCIDO: "La entrega cambió mientras la editabas. Volvé a abrirla.",
  ITEM_DUPLICADO: "Hay dos renglones del mismo tamaño y pedido.",
  ITEM_CON_VENTAS: "Ya se vendieron botellas de este renglón: solo se puede cambiar la cantidad.",
  LOTE_INVALIDO: "Ese pedido no sirve para ese tamaño. Elegí otro.",
  ENTREGA_INCONSISTENTE:
    "Los movimientos de stock de esta entrega no coinciden. No se puede corregir desde acá.",
  REVENDEDOR_INVALIDO: "Ya no está activa como revendedora: se puede bajar la cantidad, no sumar botellas.",
  COSTO_FALTANTE: "Ese pedido todavía no tiene los costos.",
  FECHA_INVALIDA: "Revisá la fecha.",
  FECHA_FUTURA: "La fecha no puede ser posterior a hoy.",
  SIN_ITEMS: "Tiene que quedar al menos un renglón con cantidad.",
};

export interface ContextoError {
  accion: "eliminar" | "corregir";
  tipo: "entrega" | "devolucion";
  /** "yyyy-mm-dd", para escribir la fecha de una venta. */
  hoy: string;
}

const SIN_CONEXION = /failed to fetch|fetch failed|networkerror|load failed/i;

export function textoErrorEntrega(error: ErrorRpcEntrega, contexto: ContextoError): string {
  const codigo = error.message ?? "";
  if (SIN_CONEXION.test(codigo)) return MENSAJE_NO_SABEMOS;
  const detalle = leerDetalle(error.details);
  const eliminar = contexto.accion === "eliminar";
  const generico = eliminar ? "No se pudo eliminar. Probá de nuevo." : "No se pudo guardar. Probá de nuevo.";

  switch (codigo) {
    case "ENTREGA_NO_ENCONTRADA":
      return `Esta ${contexto.tipo === "devolucion" ? "devolución" : "entrega"} ya no existe.`;
    case "ENTREGA_CON_VENTAS": {
      const n = numero(detalle, "cantidad");
      const vendido =
        n === null || n === 0 ? "se vendieron botellas" : n === 1 ? "se vendió 1 botella" : `se vendieron ${n} botellas`;
      return `De esta entrega ya ${vendido}. Borrá primero esas ventas o corregí la cantidad.`;
    }
    case "ENTREGA_CON_DEVOLUCIONES": {
      const origen = texto(detalle, "origen");
      return (origen && Object.hasOwn(DEVOLUCIONES_POR_ORIGEN, origen) && DEVOLUCIONES_POR_ORIGEN[origen]) || DEVOLUCIONES_SIN_ORIGEN;
    }
    case "DEPOSITO_SIN_BOTELLAS": {
      const n = numero(detalle, "disponible");
      // Sin pedido, lo disponible es del depósito entero.
      const quedan = n === null ? "" : ` (${quedanN(n)}${detalle.lote_id === null ? "" : " de ese pedido"})`;
      return `Esas botellas ya salieron del depósito${quedan}. No se puede eliminar la devolución.`;
    }
    case "STOCK_LOTE_INSUFICIENTE": {
      const n = numero(detalle, "disponible");
      return n === null
        ? "No quedan tantas botellas de ese pedido en el depósito."
        : `De ese pedido ${quedanN(n)} en el depósito.`;
    }
    case "STOCK_INSUFICIENTE": {
      const n = numero(detalle, "disponible");
      const producto = texto(detalle, "producto");
      if (n === null) return "No hay tantas botellas en el depósito.";
      return `En el depósito ${quedanN(n)}${producto ? ` de ${producto}` : ""}.`;
    }
    case "CANTIDAD_MENOR_A_VENDIDA": {
      const n = numero(detalle, "cantidad");
      return n === null
        ? "No puede quedar en menos de lo que ya vendió de esta entrega."
        : `Ya vendió ${n} de esta entrega: no puede quedar en menos.`;
    }
    case "CANTIDAD_MENOR_A_COMPROMETIDA": {
      const n = numero(detalle, "minimo");
      const fin = n === null ? "tan baja" : `en menos de ${n}`;
      return `Contando lo vendido y lo devuelto de ese pedido, esta entrega no puede quedar ${fin}.`;
    }
    case "FECHA_POSTERIOR_A_VENTA": {
      const fecha = texto(detalle, "fecha");
      return fecha && /^\d{4}-\d{2}-\d{2}/.test(fecha)
        ? `Hay una venta del ${fechaDeTabla(fecha.slice(0, 10), contexto.hoy)}: la entrega no puede ser posterior.`
        : "Hay ventas anteriores a esa fecha: la entrega no puede ser posterior.";
    }
    default:
      return traducirErrorRpc(Object.hasOwn(FIJOS, codigo) ? codigo : null, FIJOS, generico);
  }
}

// --- Corregir ----------------------------------------------------------------

export interface ItemACorregir {
  id: string;
  productoId: string;
  /** `null`: ítem viejo, sin pedido. */
  loteId: string | null;
  cantidad: number;
  /** Lo que le cobrás hoy por botella. */
  costoCentavos: number | null;
  vendidas: number;
}

export interface RenglonCorreccion {
  itemId: string;
  productoId: string;
  loteId: string | null;
  cantidad: number;
  quitado: boolean;
}

export interface LoteCorreccion {
  loteId: string;
  productoId: string;
  fecha: string;
  quedan: number;
  costoAnanjaCentavos: number | null;
}

/** Los pedidos tal como están ahora. Uno que ya no vino en la lectura no
 * desaparece: queda sin botellas, así la revisión lo marca. */
export function lotesReleidos(
  previos: readonly LoteCorreccion[],
  leidos: readonly LoteCorreccion[],
): LoteCorreccion[] {
  const vinieron = new Set(leidos.map((l) => par(l.productoId, l.loteId)));
  return [
    ...leidos.map((l) => ({
      loteId: l.loteId,
      productoId: l.productoId,
      fecha: l.fecha,
      quedan: l.quedan,
      costoAnanjaCentavos: l.costoAnanjaCentavos,
    })),
    ...previos.filter((l) => !vinieron.has(par(l.productoId, l.loteId))).map((l) => ({ ...l, quedan: 0 })),
  ];
}

export function renglonesIniciales(items: readonly ItemACorregir[]): RenglonCorreccion[] {
  return items.map((i) => ({
    itemId: i.id,
    productoId: i.productoId,
    loteId: i.loteId,
    cantidad: i.cantidad,
    quitado: false,
  }));
}

/** Cambió de tamaño o de pedido: toma el precio y el costo del pedido nuevo. */
export function cambiaPedido(renglon: RenglonCorreccion, original: ItemACorregir): boolean {
  return renglon.productoId !== original.productoId || renglon.loteId !== original.loteId;
}

const par = (productoId: string, loteId: string | null) => `${productoId}|${loteId ?? ""}`;

export interface RevisionCorreccion {
  /** Error de cada renglón, por id de ítem. */
  errores: Map<string, string>;
  /** Errores que no son de un renglón en particular. */
  errorFecha: string | null;
  errorGeneral: string | null;
  vuelven: number;
  salen: number;
  hayCambios: boolean;
  puedeGuardar: boolean;
}

/** La primera fecha que la base acepta al cambiarla (0096). */
export const FECHA_MINIMA_ENTREGA = "2020-01-01";

export function revisarCorreccion(args: {
  items: readonly ItemACorregir[];
  renglones: readonly RenglonCorreccion[];
  lotes: readonly LoteCorreccion[];
  fecha: string;
  fechaOriginal: string;
  /** Fecha de la primera venta atada a un ítem, o `null`. */
  primeraVenta: string | null;
  hoy: string;
}): RevisionCorreccion {
  const { items, renglones, lotes, fecha, fechaOriginal, primeraVenta, hoy } = args;
  const original = new Map(items.map((i) => [i.id, i]));
  const activos = renglones.filter((r) => !r.quitado);
  const errores = new Map<string, string>();

  const antes = new Map<string, number>();
  for (const i of items) antes.set(par(i.productoId, i.loteId), (antes.get(par(i.productoId, i.loteId)) ?? 0) + i.cantidad);
  const despues = new Map<string, number>();
  for (const r of activos) despues.set(par(r.productoId, r.loteId), (despues.get(par(r.productoId, r.loteId)) ?? 0) + r.cantidad);

  let vuelven = 0;
  let salen = 0;
  for (const clave of new Set([...antes.keys(), ...despues.keys()])) {
    const delta = (despues.get(clave) ?? 0) - (antes.get(clave) ?? 0);
    if (delta > 0) salen += delta;
    else vuelven -= delta;
  }

  const vistos = new Set<string>();
  for (const r of activos) {
    const o = original.get(r.itemId);
    if (!o) continue;
    const clave = par(r.productoId, r.loteId);
    const lote = lotes.find((l) => l.productoId === r.productoId && l.loteId === r.loteId);
    const delta = (despues.get(clave) ?? 0) - (antes.get(clave) ?? 0);
    let error: string | null = null;
    if (cambiaPedido(r, o) && r.loteId === null) error = "Elegí el pedido.";
    else if (cambiaPedido(r, o) && lote?.costoAnanjaCentavos == null) error = "Ese pedido todavía no tiene los costos.";
    else if (!Number.isInteger(r.cantidad) || r.cantidad < 1) error = "Poné cuántas botellas.";
    else if (r.cantidad < o.vendidas) error = `Ya vendió ${o.vendidas} de esta entrega: no puede quedar en menos.`;
    else if (vistos.has(clave)) error = "Hay dos renglones del mismo tamaño y pedido.";
    else if (delta > 0 && r.loteId !== null && lote && delta > lote.quedan)
      error = `De ese pedido ${quedanN(lote.quedan)} en el depósito.`;
    vistos.add(clave);
    if (error) errores.set(r.itemId, error);
  }

  const cambioFecha = fecha !== fechaOriginal;
  let errorFecha: string | null = null;
  if (!fecha) errorFecha = "Poné la fecha.";
  // Con la fecha sin cambiar no se valida: una entrega vieja se puede corregir.
  else if (cambioFecha && (fecha.length !== 10 || fecha < FECHA_MINIMA_ENTREGA)) errorFecha = FIJOS.FECHA_INVALIDA;
  else if (cambioFecha && fecha > hoy) errorFecha = "La fecha no puede ser posterior a hoy.";
  // La base solo lo mira al pasarla para más adelante.
  else if (fecha > fechaOriginal && primeraVenta !== null && fecha > primeraVenta)
    errorFecha = `Hay una venta del ${fechaDeTabla(primeraVenta, hoy)}: la entrega no puede ser posterior.`;

  const errorGeneral = activos.length === 0 ? "Tiene que quedar al menos un renglón." : null;

  const hayCambios =
    cambioFecha ||
    renglones.some((r) => {
      const o = original.get(r.itemId);
      return r.quitado || !o || cambiaPedido(r, o) || r.cantidad !== o.cantidad;
    });

  return {
    errores,
    errorFecha,
    errorGeneral,
    vuelven,
    salen,
    hayCambios,
    puedeGuardar: hayCambios && errores.size === 0 && errorFecha === null && errorGeneral === null,
  };
}

/** Frases del resumen de botellas. */
export function resumenDeposito(revision: Pick<RevisionCorreccion, "vuelven" | "salen">): string[] {
  const frases: string[] = [];
  if (revision.vuelven > 0) frases.push(`Vuelven al depósito ${revision.vuelven}`);
  if (revision.salen > 0) frases.push(`Salen del depósito ${revision.salen}`);
  return frases.length > 0 ? frases : ["Las botellas del depósito no cambian"];
}

/** Lo que recibe `corregir_entrega_revendedor`. */
export function armarPedidoCorreccion(args: {
  entregaId: string;
  fecha: string;
  fechaOriginal: string;
  items: readonly ItemACorregir[];
  renglones: readonly RenglonCorreccion[];
}) {
  return {
    p_entrega_id: args.entregaId,
    p_fecha: args.fecha,
    p_items: args.renglones
      .filter((r) => !r.quitado)
      .map((r) => ({ item_id: r.itemId, producto_id: r.productoId, lote_id: r.loteId, cantidad: r.cantidad })),
    p_antes: {
      fecha: args.fechaOriginal,
      items: args.items.map((i) => ({ item_id: i.id, producto_id: i.productoId, lote_id: i.loteId, cantidad: i.cantidad })),
    },
  };
}
