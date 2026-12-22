/**
 * Tabla "Lo que tiene en la mano" de la ficha de una revendedora: una fila
 * por tamaño y una columna por pedido. Función pura.
 *
 * "Tiene" es `v_stock_revendedor` (el mismo número que la lista y Botellas);
 * el reparto por pedido sale de `stockRevendedorasPorLote`. Lo que el reparto
 * no explica va a "Sin pedido"; si el reparto supera a "Tiene", no se muestran
 * las columnas por pedido.
 */

import { MAX_LOTES_ACTIVOS } from "@/lib/dominio/botellas-por-lote";
import type { EnManosFila } from "@/lib/dominio/lote-en-manos";

export type ColumnaEnMano =
  | { tipo: "pedido"; clave: string; fecha: string | null }
  | { tipo: "anteriores"; clave: "anteriores" }
  | { tipo: "sin-pedido"; clave: "sin-pedido" };

export type FilaEnMano = {
  productoId: string;
  etiqueta: string;
  /** Una por cada columna, en el mismo orden. */
  porColumna: number[];
  /** `null` si no se pudo leer el stock. */
  tiene: number | null;
  /** A costo Ananja; `null` si no se sabe. */
  valeCentavos: number | null;
};

export type TablaEnMano = {
  columnas: ColumnaEnMano[];
  filas: FilaEnMano[];
  totalPorColumna: number[];
  totalTiene: number | null;
  totalValeCentavos: number | null;
  /** El reparto por pedido da más que lo que tiene: no se muestran las columnas. */
  repartoInconsistente: boolean;
};

export function tablaEnManoDePersona({
  productos,
  stock,
  enManos,
  lotes,
  valor,
}: {
  productos: { id: string; etiqueta: string }[];
  /** En poder por producto; `null` si no se pudo leer. */
  stock: ReadonlyMap<string, number> | null;
  /** Reparto por lote de ESTA persona; `null` si no se pudo leer. */
  enManos: Pick<EnManosFila, "loteId" | "productoId" | "enPoder">[] | null;
  lotes: { id: string; fecha: string }[];
  /** Valor a costo Ananja por producto; `null` si no se pudo leer. */
  valor: ReadonlyMap<string, number> | null;
}): TablaEnMano {
  // Sin stock leído se listan todos los tamaños; si no, solo los que tiene.
  const conBotellas = productos.filter((p) => stock === null || (stock.get(p.id) ?? 0) !== 0);

  const repartoDe = (productoId: string) => (enManos ?? []).filter((f) => f.productoId === productoId);
  const resto = new Map<string, number>();
  let repartoInconsistente = false;
  if (stock !== null && enManos !== null) {
    for (const p of productos) {
      const repartido = repartoDe(p.id).reduce((acc, f) => acc + f.enPoder, 0);
      const falta = (stock.get(p.id) ?? 0) - repartido;
      if (falta < 0) repartoInconsistente = true;
      resto.set(p.id, falta);
    }
  }

  let columnas: ColumnaEnMano[] = [];
  const columnaDeLote = new Map<string, number>();
  if (stock !== null && enManos !== null && !repartoInconsistente) {
    const fechaDe = new Map(lotes.map((l) => [l.id, l.fecha]));
    const ids = new Set(conBotellas.map((p) => p.id));
    const relevantes = enManos.filter((f) => ids.has(f.productoId) && f.enPoder > 0);
    const pedidos = [...new Set(relevantes.flatMap((f) => (f.loteId === null ? [] : [f.loteId])))].sort((a, b) => {
      const fa = fechaDe.get(a) ?? "";
      const fb = fechaDe.get(b) ?? "";
      if (fa !== fb) return fa < fb ? 1 : -1;
      return a.localeCompare(b);
    });
    columnas = pedidos
      .slice(0, MAX_LOTES_ACTIVOS)
      .map((id): ColumnaEnMano => ({ tipo: "pedido", clave: id, fecha: fechaDe.get(id) ?? null }));
    columnas.forEach((c, i) => columnaDeLote.set(c.clave, i));
    if (pedidos.length > MAX_LOTES_ACTIVOS) columnas.push({ tipo: "anteriores", clave: "anteriores" });
    const haySinPedido =
      relevantes.some((f) => f.loteId === null) || conBotellas.some((p) => (resto.get(p.id) ?? 0) > 0);
    if (haySinPedido) columnas.push({ tipo: "sin-pedido", clave: "sin-pedido" });
  }

  const posicionDe = (loteId: string | null): number => {
    if (loteId === null) return columnas.findIndex((c) => c.tipo === "sin-pedido");
    return columnaDeLote.get(loteId) ?? columnas.findIndex((c) => c.tipo === "anteriores");
  };

  const filas = conBotellas.map((p): FilaEnMano => {
    const porColumna = columnas.map(() => 0);
    if (columnas.length > 0) {
      for (const f of repartoDe(p.id)) {
        const i = posicionDe(f.loteId);
        if (i >= 0) porColumna[i] += f.enPoder;
      }
      const sobra = resto.get(p.id) ?? 0;
      if (sobra > 0) porColumna[posicionDe(null)] += sobra;
    }
    const tiene = stock === null ? null : (stock.get(p.id) ?? 0);
    const vale = valor === null ? null : (valor.get(p.id) ?? (tiene === 0 ? 0 : null));
    return { productoId: p.id, etiqueta: p.etiqueta, porColumna, tiene, valeCentavos: vale };
  });

  const sumar = (valores: (number | null)[]): number | null =>
    valores.some((v) => v === null) ? null : valores.reduce<number>((acc, v) => acc + (v ?? 0), 0);

  return {
    columnas,
    filas,
    totalPorColumna: columnas.map((_, i) => filas.reduce((acc, f) => acc + f.porColumna[i], 0)),
    totalTiene: stock === null ? null : [...stock.values()].reduce((acc, n) => acc + n, 0),
    totalValeCentavos: valor === null ? null : sumar(filas.map((f) => f.valeCentavos)),
    repartoInconsistente,
  };
}
