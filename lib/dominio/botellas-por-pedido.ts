/**
 * Tabla de /stock ("Botellas"): una fila por tamaño y una columna por pedido
 * (los 3 más nuevos con botellas, más "Anteriores"). Función pura: la pantalla
 * (components/stock/tabla-botellas-por-pedido.tsx) solo muestra lo que arma
 * `armarTablaPorPedido`, y los datos los trae `lib/data/botellas-por-pedido.ts`.
 *
 * Fuentes (ninguna se inventa):
 *  - Depósito por pedido y tamaño: `v_stock_por_lote.quedan`.
 *  - Llegaron por pedido y tamaño: `v_stock_por_lote.producido` (la cantidad
 *    del pedido, `lote_items.cantidad`).
 *  - En revendedoras por persona × pedido × tamaño: `stockRevendedorasPorLote`
 *    (FIFO por entrega, espejo de `stock_revendedor_por_entrega`).
 *
 * INVARIANTE: los totales por tamaño son los de `v_stock_actual` (depósito) y
 * `v_stock_revendedor` (revendedoras), los mismos que ya muestran el resto de
 * las pantallas; nunca se recalculan. Lo que el reparto por pedido no explica
 * (botellas sin pedido, ajustes, entregas viejas sin pedido) va a la columna
 * "Anteriores", así la suma de las columnas siempre da el total. Si el reparto
 * por pedido pasara del total (datos inconsistentes), "Anteriores" se recorta
 * a 0 y la fila queda marcada con `hayDiferencia`.
 */

import { MAX_LOTES_ACTIVOS } from "@/lib/dominio/botellas-por-lote";
import type { PresentacionBotellas } from "@/lib/dominio/botellas";
import type { EnManosFila } from "@/lib/dominio/lote-en-manos";

/** Una fila de `v_stock_por_lote`. */
export interface FilaPorLote {
  loteId: string;
  productoId: string;
  /** "yyyy-mm-dd" */
  fecha: string;
  quedan: number;
  /** Cuántas llegaron en ese pedido. */
  producido: number;
}

export interface ColumnaPedido {
  /** Id del pedido; `null` en "Anteriores". */
  loteId: string | null;
  /** `null` en "Anteriores" o si el pedido no tiene fecha conocida. */
  fecha: string | null;
  esAnteriores: boolean;
}

export interface CeldaPedido {
  /** Cuántas de este tamaño llegaron en este pedido; `null` si no se sabe (Anteriores) o no tuvo este tamaño. */
  llegaron: number | null;
  /** Las que quedan en el depósito. */
  deposito: number;
  /** Las que tienen las revendedoras. */
  revendedoras: number;
}

export interface PersonaEnTabla {
  /** `null` en la fila "Sin detalle" (botellas que tienen las revendedoras pero no se pueden atribuir a una persona). */
  personaId: string | null;
  nombre: string;
  /** Una por columna, en el mismo orden que `columnas`. */
  porColumna: number[];
  total: number;
}

export interface FilaPorPedido {
  productoId: string;
  nombre: string;
  presentacionMl: number;
  umbralMinimo: number;
  quedanPocas: boolean;
  /** `v_stock_actual.stock` */
  deposito: number;
  /** `v_stock_revendedor.en_poder` */
  revendedoras: number;
  total: number;
  /** Una por columna. */
  celdas: CeldaPedido[];
  /** Quién tiene de este tamaño, de la que más tiene a la que menos. */
  personas: PersonaEnTabla[];
  /** El reparto por pedido no cierra contra los totales (se recortó "Anteriores"). */
  hayDiferencia: boolean;
}

export interface TablaPorPedido {
  /** Pedidos activos, del más nuevo al más viejo, y al final "Anteriores" si hay algo. */
  columnas: ColumnaPedido[];
  filas: FilaPorPedido[];
  /** Totales por columna (suma de las filas). */
  totales: { celdas: CeldaPedido[]; deposito: number; revendedoras: number; total: number };
}

export interface EntradaTablaPorPedido {
  presentaciones: PresentacionBotellas[];
  porLote: FilaPorLote[];
  enManos: EnManosFila[];
  /** Nombre de cada revendedora por id. */
  nombres: Map<string, string>;
}

export interface EntradaCeldasPorPedido {
  presentaciones: Pick<PresentacionBotellas, "productoId">[];
  porLote: FilaPorLote[];
  enManos: EnManosFila[];
}

/**
 * Llegaron / depósito / en revendedoras de CADA pedido y tamaño (sin el corte
 * de 3 pedidos de /stock). Es el cálculo de una celda de la tabla de /stock:
 * `armarTablaPorPedido` lo usa para sus columnas, y `/stock/lotes` (lista y
 * detalle) lo usa para "Quedan", así los números coinciden con Botellas.
 * Un pedido o tamaño sin fila en `v_stock_por_lote` y sin botellas en manos
 * no aparece en el mapa.
 */
export function celdasPorPedido(entrada: EntradaCeldasPorPedido): Map<string, Map<string, CeldaPedido>> {
  const productos = new Set(entrada.presentaciones.map((p) => p.productoId));
  const resultado = new Map<string, Map<string, CeldaPedido>>();
  const celdaDe = (loteId: string, productoId: string): CeldaPedido => {
    let delLote = resultado.get(loteId);
    if (!delLote) {
      delLote = new Map();
      resultado.set(loteId, delLote);
    }
    let celda = delLote.get(productoId);
    if (!celda) {
      celda = { llegaron: null, deposito: 0, revendedoras: 0 };
      delLote.set(productoId, celda);
    }
    return celda;
  };
  for (const f of entrada.porLote) {
    if (!productos.has(f.productoId)) continue;
    const celda = celdaDe(f.loteId, f.productoId);
    celda.llegaron = f.producido > 0 ? f.producido : null;
    celda.deposito = Math.max(f.quedan, 0);
  }
  for (const f of entrada.enManos) {
    if (f.loteId === null || !productos.has(f.productoId) || f.enPoder <= 0) continue;
    celdaDe(f.loteId, f.productoId).revendedoras += f.enPoder;
  }
  return resultado;
}

function compararPersonas(a: PersonaEnTabla, b: PersonaEnTabla): number {
  if (a.personaId === null) return 1;
  if (b.personaId === null) return -1;
  return b.total - a.total || a.nombre.localeCompare(b.nombre, "es");
}

export function armarTablaPorPedido(entrada: EntradaTablaPorPedido): TablaPorPedido {
  const { presentaciones, porLote, enManos, nombres } = entrada;
  const productos = new Set(presentaciones.map((p) => p.productoId));

  const fechaDe = new Map<string, string>();
  const candidatos = new Set<string>();
  for (const f of porLote) {
    if (!productos.has(f.productoId)) continue;
    fechaDe.set(f.loteId, f.fecha);
    if (f.quedan > 0) candidatos.add(f.loteId);
  }
  const enManosValidas = enManos.filter((f) => productos.has(f.productoId) && f.enPoder > 0);
  for (const f of enManosValidas) if (f.loteId !== null) candidatos.add(f.loteId);

  const activos = Array.from(candidatos)
    .sort((a, b) => {
      const fa = fechaDe.get(a) ?? "";
      const fb = fechaDe.get(b) ?? "";
      if (fa !== fb) return fa < fb ? 1 : -1;
      return a < b ? -1 : a > b ? 1 : 0;
    })
    .slice(0, MAX_LOTES_ACTIVOS);
  const columnaDe = new Map(activos.map((id, i) => [id, i]));
  const iAnt = activos.length;
  const celdasDe = celdasPorPedido({ presentaciones, porLote, enManos });

  const filas: FilaPorPedido[] = presentaciones.map((p) => {
    const celdas: CeldaPedido[] = Array.from({ length: iAnt + 1 }, () => ({
      llegaron: null,
      deposito: 0,
      revendedoras: 0,
    }));

    // Depósito y "llegaron" de cada pedido activo.
    activos.forEach((loteId, i) => {
      const c = celdasDe.get(loteId)?.get(p.productoId);
      celdas[i].llegaron = c?.llegaron ?? null;
      celdas[i].deposito = c?.deposito ?? 0;
    });

    // En revendedoras: por persona y columna.
    const porPersona = new Map<string, number[]>();
    for (const f of enManosValidas) {
      if (f.productoId !== p.productoId) continue;
      const col = f.loteId === null ? iAnt : (columnaDe.get(f.loteId) ?? iAnt);
      const fila = porPersona.get(f.vendedorId) ?? Array.from({ length: iAnt + 1 }, () => 0);
      fila[col] += f.enPoder;
      porPersona.set(f.vendedorId, fila);
    }
    const personas: PersonaEnTabla[] = Array.from(porPersona, ([personaId, porColumna]) => ({
      personaId,
      nombre: nombres.get(personaId) ?? "Revendedora",
      porColumna,
      total: porColumna.reduce((a, b) => a + b, 0),
    }));
    activos.forEach((loteId, i) => {
      celdas[i].revendedoras = celdasDe.get(loteId)?.get(p.productoId)?.revendedoras ?? 0;
    });
    const fifoTotal = personas.reduce((a, x) => a + x.total, 0);

    // Todo lo que las columnas de pedido no explican va a "Anteriores".
    const sumaDeposito = celdas.slice(0, iAnt).reduce((a, c) => a + c.deposito, 0);
    const sumaRev = celdas.slice(0, iAnt).reduce((a, c) => a + c.revendedoras, 0);
    const restoDeposito = p.deposito - sumaDeposito;
    const restoRev = p.revendedoras - sumaRev;
    celdas[iAnt].deposito = Math.max(restoDeposito, 0);
    celdas[iAnt].revendedoras = Math.max(restoRev, 0);

    const fifoAnt = personas.reduce((a, x) => a + x.porColumna[iAnt], 0);
    if (restoRev > fifoAnt) {
      const porColumna = Array.from({ length: iAnt + 1 }, () => 0);
      porColumna[iAnt] = restoRev - fifoAnt;
      personas.push({ personaId: null, nombre: "Sin detalle", porColumna, total: restoRev - fifoAnt });
    }
    personas.sort(compararPersonas);

    return {
      productoId: p.productoId,
      nombre: p.nombre,
      presentacionMl: p.presentacionMl,
      umbralMinimo: p.umbralMinimo,
      quedanPocas: p.quedanPocas,
      deposito: p.deposito,
      revendedoras: p.revendedoras,
      total: p.deposito + p.revendedoras,
      celdas,
      personas,
      hayDiferencia: restoDeposito < 0 || restoRev < 0 || fifoTotal > p.revendedoras,
    };
  });

  const hayAnteriores = filas.some(
    (f) => f.celdas[iAnt].deposito > 0 || f.celdas[iAnt].revendedoras > 0 || f.personas.some((x) => x.porColumna[iAnt] > 0),
  );
  const nColumnas = hayAnteriores ? iAnt + 1 : iAnt;
  const columnas: ColumnaPedido[] = [
    ...activos.map((id): ColumnaPedido => ({ loteId: id, fecha: fechaDe.get(id) ?? null, esAnteriores: false })),
    ...(hayAnteriores ? [{ loteId: null, fecha: null, esAnteriores: true }] : []),
  ];
  for (const f of filas) {
    f.celdas = f.celdas.slice(0, nColumnas);
    for (const x of f.personas) x.porColumna = x.porColumna.slice(0, nColumnas);
  }

  const totales = {
    celdas: columnas.map((_, i): CeldaPedido => {
      const llegaron = filas.map((f) => f.celdas[i].llegaron).filter((n): n is number => n !== null);
      return {
        llegaron: llegaron.length > 0 ? llegaron.reduce((a, b) => a + b, 0) : null,
        deposito: filas.reduce((a, f) => a + f.celdas[i].deposito, 0),
        revendedoras: filas.reduce((a, f) => a + f.celdas[i].revendedoras, 0),
      };
    }),
    deposito: filas.reduce((a, f) => a + f.deposito, 0),
    revendedoras: filas.reduce((a, f) => a + f.revendedoras, 0),
    total: filas.reduce((a, f) => a + f.total, 0),
  };

  return { columnas, filas, totales };
}

/** Quiénes tienen de este tamaño en la columna `col` (de la que más a la que menos). */
export function personasDeColumna(fila: FilaPorPedido, col: number): { personaId: string | null; nombre: string; cantidad: number }[] {
  return fila.personas
    .filter((x) => (x.porColumna[col] ?? 0) > 0)
    .sort((a, b) => b.porColumna[col] - a.porColumna[col] || compararPersonas(a, b))
    .map((x) => ({ personaId: x.personaId, nombre: x.nombre, cantidad: x.porColumna[col] }));
}

/** Cuántas ya salieron de un pedido: llegaron − depósito − revendedoras (vendidas u otras salidas). `null` si no se sabe lo que llegó. */
export function yaSalieron(celda: CeldaPedido): number | null {
  if (celda.llegaron === null) return null;
  return Math.max(celda.llegaron - celda.deposito - celda.revendedoras, 0);
}
