/**
 * Tabla "Botellas vendidas por lote" de /revendedores: una fila por persona
 * y, por columna, cuántas botellas vendió (este mes / en total) y cuántas
 * de ese lote todavía tiene. Función pura; los datos los arma
 * `datosParaTablaPorLote` (lib/data/botellas-adeudadas.ts) y la pantalla
 * (components/personas/tabla-botellas-por-lote.tsx) solo muestra.
 *
 * Se suman todas las presentaciones (botellas y bidones) como unidades del
 * lote. Las entregas sin lote y las ventas sin lote (`loteId` null) van a
 * "Anteriores" junto con los lotes que no son de los más nuevos.
 */

import type { EnManosFila } from "@/lib/dominio/lote-en-manos";

/** Cuántos lotes tienen columna propia; el resto va a "Anteriores". */
export const MAX_LOTES_ACTIVOS = 3;

/** Una venta ya resuelta a su lote (`venta.lote_id ?? item.lote_id ?? null`). */
export interface VentaConLoteYFecha {
  vendedorId: string;
  loteId: string | null;
  cantidad: number;
  /** "yyyy-mm-dd" */
  fecha: string;
}

export interface Celda {
  vendidasMes: number;
  vendidasTodo: number;
  /** Botellas de ese lote que la persona todavía tiene. */
  quedan: number;
}

export interface LoteColumna {
  id: string;
  /** `null` si el lote no tiene fecha conocida. */
  fecha: string | null;
}

export interface FilaTablaPorLote {
  personaId: string;
  nombre: string;
  /** Una por cada lote de `lotes`, en el mismo orden. */
  celdas: Celda[];
  anteriores: Celda;
  total: Celda;
}

export interface TablaPorLote {
  /** Lotes activos, del más nuevo al más viejo (hasta `MAX_LOTES_ACTIVOS`). */
  lotes: LoteColumna[];
  filas: FilaTablaPorLote[];
  totales: Omit<FilaTablaPorLote, "personaId" | "nombre">;
}

const celdaVacia = (): Celda => ({ vendidasMes: 0, vendidasTodo: 0, quedan: 0 });

function sumarEn(destino: Celda, otra: Celda): void {
  destino.vendidasMes += otra.vendidasMes;
  destino.vendidasTodo += otra.vendidasTodo;
  destino.quedan += otra.quedan;
}

/**
 * @param personas  las personas que muestra la lista, en su orden; solo ellas
 *                  cuentan (filas, totales y lotes activos).
 * @param hoy       "yyyy-mm-dd" de hoy en Argentina; "este mes" = su "yyyy-mm".
 */
export function tablaPorLote(
  personas: { id: string; nombre: string }[],
  enManos: EnManosFila[],
  ventas: VentaConLoteYFecha[],
  fechasLotes: { id: string; fecha: string }[],
  hoy: string,
): TablaPorLote {
  const mes = hoy.slice(0, 7);
  const ids = new Set(personas.map((p) => p.id));
  const fechaDe = new Map(fechasLotes.map((l) => [l.id, l.fecha]));

  const ventasDeLasPersonas = ventas.filter((v) => ids.has(v.vendedorId));
  const enManosDeLasPersonas = enManos.filter((f) => ids.has(f.vendedorId) && f.enPoder > 0);

  // Lotes activos: alguien tiene botellas de ese lote, o se vendió de él este mes.
  const candidatos = new Set<string>();
  for (const f of enManosDeLasPersonas) if (f.loteId !== null) candidatos.add(f.loteId);
  for (const v of ventasDeLasPersonas) {
    if (v.loteId !== null && v.cantidad > 0 && v.fecha.slice(0, 7) === mes) candidatos.add(v.loteId);
  }
  const activos = Array.from(candidatos)
    .sort((a, b) => {
      const fa = fechaDe.get(a) ?? "";
      const fb = fechaDe.get(b) ?? "";
      if (fa !== fb) return fa < fb ? 1 : -1;
      return a < b ? -1 : a > b ? 1 : 0;
    })
    .slice(0, MAX_LOTES_ACTIVOS);
  const columnaDe = new Map(activos.map((id, i) => [id, i]));

  const celdasPorPersona = new Map<string, { celdas: Celda[]; anteriores: Celda }>(
    personas.map((p) => [p.id, { celdas: activos.map(celdaVacia), anteriores: celdaVacia() }]),
  );
  const celdaDe = (personaId: string, loteId: string | null): Celda => {
    const fila = celdasPorPersona.get(personaId)!;
    const col = loteId === null ? undefined : columnaDe.get(loteId);
    return col === undefined ? fila.anteriores : fila.celdas[col];
  };

  for (const v of ventasDeLasPersonas) {
    const celda = celdaDe(v.vendedorId, v.loteId);
    celda.vendidasTodo += v.cantidad;
    if (v.fecha.slice(0, 7) === mes) celda.vendidasMes += v.cantidad;
  }
  for (const f of enManosDeLasPersonas) celdaDe(f.vendedorId, f.loteId).quedan += f.enPoder;

  const filas: FilaTablaPorLote[] = [];
  for (const p of personas) {
    const { celdas, anteriores } = celdasPorPersona.get(p.id)!;
    const total = celdaVacia();
    for (const c of [...celdas, anteriores]) sumarEn(total, c);
    if (total.vendidasTodo === 0 && total.quedan === 0) continue;
    filas.push({ personaId: p.id, nombre: p.nombre, celdas, anteriores, total });
  }

  const totales = {
    celdas: activos.map(celdaVacia),
    anteriores: celdaVacia(),
    total: celdaVacia(),
  };
  for (const f of filas) {
    f.celdas.forEach((c, i) => sumarEn(totales.celdas[i], c));
    sumarEn(totales.anteriores, f.anteriores);
    sumarEn(totales.total, f.total);
  }

  return {
    lotes: activos.map((id) => ({ id, fecha: fechaDe.get(id) ?? null })),
    filas,
    totales,
  };
}
