/**
 * Cuadre de botellas de `/stock/movimientos`: "¿por qué tengo las botellas
 * que tengo?". Funciones puras (sin base, sin React): clasificar cada fila de
 * `movimientos_stock` en 5 tipos, cortar períodos en hora de Argentina,
 * armar el cuadre por tamaño y filtrar/paginar la lista.
 *
 * Invariante: las 5 clases son una PARTICIÓN de las filas (cada fila cae en
 * exactamente una), así que `había + entraron − entregas − ventas netas +
 * devoluciones − otras salidas = hay` y, si el período llega a hoy, "hay" es
 * `v_stock_actual.stock`.
 */

import { etiquetaMotivo } from "@/lib/dominio/movimientos-stock";
import { fechaArgentinaDeTimestamp } from "@/lib/fechas";

export type TipoMovimientoStock = "entrada" | "entrega" | "venta" | "devolucion" | "salida";

export const TIPOS_MOVIMIENTO_STOCK: readonly TipoMovimientoStock[] = [
  "entrada",
  "entrega",
  "venta",
  "devolucion",
  "salida",
];

const ETIQUETA_TIPO: Record<TipoMovimientoStock, string> = {
  entrada: "Entrada",
  entrega: "Entrega",
  venta: "Venta",
  devolucion: "Devolución",
  salida: "Salida",
};

/** Rótulo corto del tipo (pastilla y chip de filtro). */
export function etiquetaTipo(t: TipoMovimientoStock): string {
  return ETIQUETA_TIPO[t];
}

/**
 * Decisión de Fran (2026-12-21): las salidas manuales viejas con motivo
 * "Venta" (sin comprobante) quedan en "Otras salidas". Desde esa fecha el
 * formulario de egreso manual ya no ofrece ese motivo: si se vendió, se carga
 * como venta con quién la vendió y a cuánto.
 */
export const CLASE_EGRESO_MANUAL_MOTIVO_VENTA: TipoMovimientoStock = "salida";

/** Lo mínimo de una fila de `movimientos_stock` para clasificarla. */
export interface MovimientoParaClasificar {
  tipo: string;
  entrega_id: string | null;
  comprobante_id: string | null;
  motivo?: string | null;
}

export interface ClaseMovimiento {
  tipo: TipoMovimientoStock;
  /** `true` solo en la "venta deshecha": un ingreso que es Venta (suma +). */
  deshecha: boolean;
}

/**
 * Clasifica una fila (orden de precedencia, gana la primera que se cumple):
 * 1 ingreso sin entrega → Entrada; 2 ingreso con entrega automática → Venta
 * deshecha; 3 ingreso con entrega → Devolución; 4 egreso con comprobante →
 * Venta; 5 egreso con entrega automática ("agarra directo") → Venta; 6
 * egreso con entrega → Entrega; 7 cualquier otro egreso → Salida (o la clase
 * de {@link CLASE_EGRESO_MANUAL_MOTIVO_VENTA} si tiene motivo "venta").
 * Siempre devuelve una de las 5: total.
 */
export function clasificarMovimiento(
  m: MovimientoParaClasificar,
  entregasAutomaticas: ReadonlySet<string>,
): ClaseMovimiento {
  const automatica = m.entrega_id !== null && entregasAutomaticas.has(m.entrega_id);
  if (m.tipo === "ingreso") {
    if (m.entrega_id === null) return { tipo: "entrada", deshecha: false };
    if (automatica) return { tipo: "venta", deshecha: true };
    return { tipo: "devolucion", deshecha: false };
  }
  if (m.comprobante_id !== null) return { tipo: "venta", deshecha: false };
  if (m.entrega_id !== null) return { tipo: automatica ? "venta" : "entrega", deshecha: false };
  if (m.motivo === "venta") return { tipo: CLASE_EGRESO_MANUAL_MOTIVO_VENTA, deshecha: false };
  return { tipo: "salida", deshecha: false };
}

/** ¿Suma al depósito? (ingreso). */
export function esTipoQueEntra(m: { tipo: string }): boolean {
  return m.tipo === "ingreso";
}

/** +1 si el movimiento suma al depósito, −1 si resta. */
export function signoDe(m: { tipo: string }): 1 | -1 {
  return esTipoQueEntra(m) ? 1 : -1;
}

// ---------------------------------------------------------------------------
// Períodos (hora de Argentina; todo con strings "yyyy-mm-dd", nunca Date local)
// ---------------------------------------------------------------------------

export type PeriodoStock = "mes" | "pasado" | "anio" | "todo";

export const PERIODOS_STOCK: readonly { value: PeriodoStock; label: string }[] = [
  { value: "mes", label: "Este mes" },
  { value: "pasado", label: "Mes pasado" },
  { value: "anio", label: "Este año" },
  { value: "todo", label: "Todo" },
];

export interface RangoPeriodo {
  /** Primer día incluido; `null` = desde siempre. */
  desde: string | null;
  /** Último día incluido. */
  hasta: string;
  /** ¿El período llega a hoy? (entonces "Hay hoy" = `v_stock_actual`). */
  incluyeHoy: boolean;
}

const dos = (n: number) => String(n).padStart(2, "0");

/** Rango de un período a partir de "hoy" ("yyyy-mm-dd" de Argentina). */
export function rangoPeriodo(periodo: PeriodoStock, hoy: string): RangoPeriodo {
  const [y, m] = hoy.split("-").map(Number);
  switch (periodo) {
    case "mes":
      return { desde: `${y}-${dos(m)}-01`, hasta: hoy, incluyeHoy: true };
    case "pasado": {
      // `m` es base 1 acá; Date.UTC usa base 0, así que `Date.UTC(y, m - 1, 0)`
      // es el último día del mes anterior. Cruza el año en enero.
      const ultimo = new Date(Date.UTC(y, m - 1, 0));
      const ay = ultimo.getUTCFullYear();
      const am = ultimo.getUTCMonth() + 1;
      return {
        desde: `${ay}-${dos(am)}-01`,
        hasta: `${ay}-${dos(am)}-${dos(ultimo.getUTCDate())}`,
        incluyeHoy: false,
      };
    }
    case "anio":
      return { desde: `${y}-01-01`, hasta: hoy, incluyeHoy: true };
    case "todo":
      return { desde: null, hasta: hoy, incluyeHoy: true };
  }
}

const MESES_MINUSCULA = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** Línea gris bajo los chips: "Del 1 al 21 de diciembre", "Todo el historial". */
export function descripcionRango(rango: RangoPeriodo): string {
  if (rango.desde === null) return "Todo el historial";
  const [y1, m1, d1] = rango.desde.split("-").map(Number);
  const [y2, m2, d2] = rango.hasta.split("-").map(Number);
  if (y1 === y2 && m1 === m2) return `Del ${d1} al ${d2} de ${MESES_MINUSCULA[m2 - 1]}`;
  return `Del ${d1} de ${MESES_MINUSCULA[m1 - 1]} al ${d2} de ${MESES_MINUSCULA[m2 - 1]}`;
}

/** "1/12" de un "yyyy-mm-dd" (rótulos de columnas). */
function diaMes(fecha: string): string {
  const [, m, d] = fecha.split("-").map(Number);
  return `${d}/${m}`;
}

/** Rótulos de las columnas "Había" y "Hay" según el período. */
export function rotulosCuadre(rango: RangoPeriodo): { habia: string; hay: string } {
  return {
    habia: rango.desde === null ? "Había" : `Había el ${diaMes(rango.desde)}`,
    hay: rango.incluyeHoy ? "Hay hoy" : `Hay el ${diaMes(rango.hasta)}`,
  };
}

// ---------------------------------------------------------------------------
// Filas y cuadre
// ---------------------------------------------------------------------------

/** Fila de `movimientos_stock` ya clasificada y con su día argentino. */
export interface FilaMovimiento {
  id: string;
  productoId: string;
  /** "ingreso" | "egreso" tal cual está en la base. */
  tipoBase: string;
  cantidad: number;
  createdAt: string;
  /** Día de carga en Argentina ("yyyy-mm-dd"). */
  fecha: string;
  clase: TipoMovimientoStock;
  deshecha: boolean;
  entregaId: string | null;
  comprobanteId: string | null;
  loteId: string | null;
  nota: string | null;
  motivo: string | null;
  vendedorId: string | null;
}

export type MovimientoCrudo = {
  id: string;
  producto_id: string;
  tipo: string;
  cantidad: number;
  created_at: string;
  entrega_id: string | null;
  comprobante_id: string | null;
  lote_id: string | null;
  nota: string | null;
  motivo: string | null;
  vendedor_id: string | null;
};

/** Clasifica y fecha las filas leídas de la base. */
export function prepararFilas(
  crudas: readonly MovimientoCrudo[],
  entregasAutomaticas: ReadonlySet<string>,
): FilaMovimiento[] {
  return crudas.map((m) => {
    const c = clasificarMovimiento(m, entregasAutomaticas);
    return {
      id: m.id,
      productoId: m.producto_id,
      tipoBase: m.tipo,
      cantidad: m.cantidad,
      createdAt: m.created_at,
      fecha: fechaArgentinaDeTimestamp(m.created_at),
      clase: c.tipo,
      deshecha: c.deshecha,
      entregaId: m.entrega_id,
      comprobanteId: m.comprobante_id,
      loteId: m.lote_id,
      nota: m.nota,
      motivo: m.motivo,
      vendedorId: m.vendedor_id,
    };
  });
}

export interface NumerosCuadre {
  /** `null` con "Todo" (se muestra "—"). */
  habia: number | null;
  entraron: number;
  entregas: number;
  /** Egresos de venta menos ventas deshechas. */
  ventas: number;
  devoluciones: number;
  otras: number;
  hay: number;
}

export interface FilaCuadre extends NumerosCuadre {
  productoId: string;
}

export interface Cuadre {
  filas: FilaCuadre[];
  total: NumerosCuadre;
}

const sinNumeros = (): NumerosCuadre => ({
  habia: 0,
  entraron: 0,
  entregas: 0,
  ventas: 0,
  devoluciones: 0,
  otras: 0,
  hay: 0,
});

/** Cantidad con la que una fila aporta a la celda de su clase (la venta deshecha resta). */
export function aporteACelda(f: Pick<FilaMovimiento, "cantidad" | "deshecha">): number {
  return f.deshecha ? -f.cantidad : f.cantidad;
}

/**
 * Cuadre por tamaño y total. `productoIds` define las filas (las
 * presentaciones de `v_stock_actual`, en ese orden); las filas de otros
 * productos no cuentan.
 */
export function armarCuadre(
  filas: readonly FilaMovimiento[],
  productoIds: readonly string[],
  rango: RangoPeriodo,
): Cuadre {
  const porProducto = new Map<string, NumerosCuadre>(
    productoIds.map((id) => [id, { ...sinNumeros(), habia: rango.desde === null ? null : 0 }]),
  );
  for (const f of filas) {
    const n = porProducto.get(f.productoId);
    if (!n) continue;
    if (f.fecha > rango.hasta) continue;
    if (rango.desde !== null && f.fecha < rango.desde) {
      n.habia = (n.habia ?? 0) + signoDe({ tipo: f.tipoBase }) * f.cantidad;
      continue;
    }
    switch (f.clase) {
      case "entrada":
        n.entraron += f.cantidad;
        break;
      case "entrega":
        n.entregas += f.cantidad;
        break;
      case "venta":
        n.ventas += aporteACelda(f);
        break;
      case "devolucion":
        n.devoluciones += f.cantidad;
        break;
      case "salida":
        n.otras += f.cantidad;
        break;
    }
  }
  const total: NumerosCuadre = { ...sinNumeros(), habia: rango.desde === null ? null : 0 };
  const resultado: FilaCuadre[] = [];
  for (const id of productoIds) {
    const n = porProducto.get(id)!;
    n.hay = (n.habia ?? 0) + n.entraron - n.entregas - n.ventas + n.devoluciones - n.otras;
    resultado.push({ productoId: id, ...n });
    if (n.habia !== null) total.habia = (total.habia ?? 0) + n.habia;
    total.entraron += n.entraron;
    total.entregas += n.entregas;
    total.ventas += n.ventas;
    total.devoluciones += n.devoluciones;
    total.otras += n.otras;
    total.hay += n.hay;
  }
  return { filas: resultado, total };
}

// ---------------------------------------------------------------------------
// Filtro, orden y paginación
// ---------------------------------------------------------------------------

export interface FiltroMovimientos {
  periodo: PeriodoStock;
  /** Id de producto; "" = todos los tamaños. */
  productoId: string;
  /** Tipo; "" = todos. */
  tipo: TipoMovimientoStock | "";
  /** Cuántas filas mostrar. */
  limite: number;
}

export const LIMITE_POR_DEFECTO = 25;
export const LIMITE_MAXIMO = 5000;

export const FILTRO_MOVIMIENTOS_POR_DEFECTO: FiltroMovimientos = {
  periodo: "mes",
  productoId: "",
  tipo: "",
  limite: LIMITE_POR_DEFECTO,
};

type ParamsLeibles = { get(nombre: string): string | null };

const ID_PRODUCTO = /^[0-9a-zA-Z-]{1,64}$/;

/** Parser tolerante: cualquier valor inválido cae al default, nunca rompe. */
export function parsearFiltroMovimientos(params: ParamsLeibles | null | undefined): FiltroMovimientos {
  const p = params?.get("p") ?? "";
  const t = params?.get("t") ?? "";
  const k = params?.get("k") ?? "";
  const nTexto = params?.get("n") ?? "";
  const n = /^\d{1,5}$/.test(nTexto) ? Number(nTexto) : LIMITE_POR_DEFECTO;
  return {
    periodo: PERIODOS_STOCK.some((x) => x.value === p) ? (p as PeriodoStock) : "mes",
    productoId: ID_PRODUCTO.test(t) ? t : "",
    tipo: (TIPOS_MOVIMIENTO_STOCK as readonly string[]).includes(k) ? (k as TipoMovimientoStock) : "",
    limite: n >= 1 && n <= LIMITE_MAXIMO ? n : LIMITE_POR_DEFECTO,
  };
}

/** Parámetros de la URL de Next (`string | string[] | undefined`) → lector: toma el primero si se repite. */
export function paramsDeNext(
  raw: Record<string, string | string[] | undefined>,
): ParamsLeibles {
  return {
    get(nombre) {
      const v = raw[nombre];
      return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
    },
  };
}

/** Query string (sin "?"): solo lo que no es default. */
export function serializarFiltroMovimientos(f: FiltroMovimientos): string {
  const q = new URLSearchParams();
  if (f.periodo !== "mes") q.set("p", f.periodo);
  if (f.productoId) q.set("t", f.productoId);
  if (f.tipo) q.set("k", f.tipo);
  if (f.limite !== LIMITE_POR_DEFECTO) q.set("n", String(f.limite));
  return q.toString();
}

/** URL de la pantalla con un filtro (cambiar período/tamaño/tipo borra `n`; solo "Ver más" lo cambia). */
export function hrefMovimientos(f: Partial<FiltroMovimientos>, base: FiltroMovimientos): string {
  const q = serializarFiltroMovimientos({ ...base, limite: LIMITE_POR_DEFECTO, ...f });
  return q ? `/stock/movimientos?${q}` : "/stock/movimientos";
}

/** Filas del período (por día argentino) y del tamaño/tipo elegidos, ordenadas de más nueva a más vieja. */
export function filtrarMovimientos(
  filas: readonly FilaMovimiento[],
  rango: RangoPeriodo,
  filtro: Pick<FiltroMovimientos, "productoId" | "tipo">,
): FilaMovimiento[] {
  return filas
    .filter(
      (f) =>
        (rango.desde === null || f.fecha >= rango.desde) &&
        f.fecha <= rango.hasta &&
        (filtro.productoId === "" || f.productoId === filtro.productoId) &&
        (filtro.tipo === "" || f.clase === filtro.tipo),
    )
    .sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
    });
}

/** Cuánto suman las filas, como lo cuenta la celda del cuadre (venta deshecha resta). */
export function sumaDeFilas(filas: readonly FilaMovimiento[]): number {
  return filas.reduce((acc, f) => acc + aporteACelda(f), 0);
}

/** Motivo legible de una salida ("Degustación"), o `null`. */
export function motivoDeSalida(f: Pick<FilaMovimiento, "motivo">): string | null {
  return etiquetaMotivo(f.motivo);
}
