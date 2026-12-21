import { describe, expect, it } from "vitest";

import type { PresentacionBotellas } from "@/lib/dominio/botellas";
import { armarTablaPorPedido, personasDeColumna, yaSalieron } from "@/lib/dominio/botellas-por-pedido";

/**
 * Tabla de /stock: tamaño × pedido. Lo central es el INVARIANTE: la suma de
 * las columnas de cada tamaño da siempre los totales de v_stock_actual
 * (depósito) y v_stock_revendedor (revendedoras), pase lo que pase con el
 * reparto por pedido.
 */

const pres = (productoId: string, ml: number, deposito: number, revendedoras: number, quedanPocas = false): PresentacionBotellas => ({
  productoId,
  nombre: `Botella ${ml} ml`,
  presentacionMl: ml,
  deposito,
  revendedoras,
  umbralMinimo: 10,
  quedanPocas,
});
const lote = (loteId: string, productoId: string, fecha: string, quedan: number, producido: number) => ({
  loteId,
  productoId,
  fecha,
  quedan,
  producido,
});
const mano = (vendedorId: string, loteId: string | null, productoId: string, enPoder: number) => ({
  vendedorId,
  loteId,
  productoId,
  enPoder,
});
const nombres = new Map([
  ["v1", "Ana"],
  ["v2", "Beto"],
  ["v3", "Cori"],
]);

function sumaColumnas(fila: { celdas: { deposito: number; revendedoras: number }[] }) {
  return {
    deposito: fila.celdas.reduce((a, c) => a + c.deposito, 0),
    revendedoras: fila.celdas.reduce((a, c) => a + c.revendedoras, 0),
  };
}

describe("armarTablaPorPedido", () => {
  it("columnas: los 3 pedidos más nuevos con botellas (nuevo primero) + Anteriores", () => {
    const t = armarTablaPorPedido({
      presentaciones: [pres("a", 500, 50, 10)],
      porLote: [
        lote("l1", "a", "2026-09-01", 5, 100),
        lote("l2", "a", "2026-10-01", 10, 100),
        lote("l3", "a", "2026-11-01", 15, 100),
        lote("l4", "a", "2026-12-02", 20, 100),
      ],
      enManos: [mano("v1", "l4", "a", 10)],
      nombres,
    });
    expect(t.columnas.map((c) => c.loteId)).toEqual(["l4", "l3", "l2", null]);
    expect(t.columnas[3].esAnteriores).toBe(true);
    const [fila] = t.filas;
    expect(fila.celdas.map((c) => c.deposito)).toEqual([20, 15, 10, 5]);
    expect(fila.celdas.map((c) => c.llegaron)).toEqual([100, 100, 100, null]);
    expect(fila.celdas.map((c) => c.revendedoras)).toEqual([10, 0, 0, 0]);
  });

  it("un pedido sin botellas en el depósito ni en revendedoras no tiene columna", () => {
    const t = armarTablaPorPedido({
      presentaciones: [pres("a", 500, 10, 0)],
      porLote: [lote("l1", "a", "2026-09-01", 0, 50), lote("l2", "a", "2026-10-01", 10, 50)],
      enManos: [],
      nombres,
    });
    expect(t.columnas.map((c) => c.loteId)).toEqual(["l2"]);
  });

  it("un pedido con botellas solo en manos de una revendedora sí tiene columna", () => {
    const t = armarTablaPorPedido({
      presentaciones: [pres("a", 500, 0, 7)],
      porLote: [lote("l1", "a", "2026-09-01", 0, 50)],
      enManos: [mano("v1", "l1", "a", 7)],
      nombres,
    });
    expect(t.columnas.map((c) => c.loteId)).toEqual(["l1"]);
    expect(t.filas[0].celdas[0]).toEqual({ llegaron: 50, deposito: 0, revendedoras: 7 });
  });

  it("un tamaño que ese pedido no tuvo queda con llegaron null", () => {
    const t = armarTablaPorPedido({
      presentaciones: [pres("a", 500, 10, 0), pres("b", 250, 5, 0)],
      porLote: [lote("l1", "a", "2026-10-01", 10, 50), lote("l1", "b", "2026-10-01", 5, 0)],
      enManos: [],
      nombres,
    });
    expect(t.filas[1].celdas[0].llegaron).toBeNull();
  });

  it("el depósito sin pedido (ajustes) y lo de pedidos viejos suman a Anteriores", () => {
    const t = armarTablaPorPedido({
      presentaciones: [pres("a", 500, 40, 0)],
      porLote: [lote("l1", "a", "2026-10-01", 30, 50)],
      enManos: [],
      nombres,
    });
    expect(t.columnas.map((c) => c.esAnteriores)).toEqual([false, true]);
    expect(t.filas[0].celdas.map((c) => c.deposito)).toEqual([30, 10]);
    expect(t.filas[0].hayDiferencia).toBe(false);
  });

  it("las entregas sin pedido (loteId null) van a Anteriores, con nombre de la persona", () => {
    const t = armarTablaPorPedido({
      presentaciones: [pres("a", 500, 10, 12)],
      porLote: [lote("l1", "a", "2026-10-01", 10, 50)],
      enManos: [mano("v1", null, "a", 5), mano("v2", "l1", "a", 7)],
      nombres,
    });
    const fila = t.filas[0];
    expect(fila.celdas.map((c) => c.revendedoras)).toEqual([7, 5]);
    expect(personasDeColumna(fila, 1)).toEqual([{ personaId: "v1", nombre: "Ana", cantidad: 5 }]);
    expect(personasDeColumna(fila, 0)).toEqual([{ personaId: "v2", nombre: "Beto", cantidad: 7 }]);
  });

  it("si v_stock_revendedor tiene más que el reparto por persona, la diferencia es 'Sin detalle' en Anteriores", () => {
    const t = armarTablaPorPedido({
      presentaciones: [pres("a", 500, 0, 12)],
      porLote: [lote("l1", "a", "2026-10-01", 0, 50)],
      enManos: [mano("v1", "l1", "a", 7)],
      nombres,
    });
    const fila = t.filas[0];
    expect(fila.celdas.map((c) => c.revendedoras)).toEqual([7, 5]);
    expect(fila.personas.map((p) => [p.nombre, p.total])).toEqual([
      ["Ana", 7],
      ["Sin detalle", 5],
    ]);
    expect(personasDeColumna(fila, 1)).toEqual([{ personaId: null, nombre: "Sin detalle", cantidad: 5 }]);
  });

  it("no mezcla tamaños y se ignora lo de productos fuera de la tabla", () => {
    const t = armarTablaPorPedido({
      presentaciones: [pres("a", 500, 10, 3)],
      porLote: [lote("l1", "a", "2026-10-01", 10, 50), lote("l9", "zzz", "2026-12-01", 99, 99)],
      enManos: [mano("v1", "l1", "a", 3), mano("v1", "l9", "zzz", 8)],
      nombres,
    });
    expect(t.columnas.map((c) => c.loteId)).toEqual(["l1"]);
    expect(t.filas[0].personas).toHaveLength(1);
  });

  it("INVARIANTE: por tamaño, las columnas suman exactamente v_stock_actual y v_stock_revendedor", () => {
    const presentaciones = [pres("a", 500, 95, 31), pres("b", 250, 8, 0, true), pres("c", 1000, 0, 4)];
    const t = armarTablaPorPedido({
      presentaciones,
      porLote: [
        lote("l1", "a", "2026-08-01", 5, 60),
        lote("l2", "a", "2026-09-01", 20, 60),
        lote("l3", "a", "2026-10-01", 30, 60),
        lote("l4", "a", "2026-11-01", 25, 60),
        lote("l5", "a", "2026-12-02", 10, 60),
        lote("l5", "b", "2026-12-02", 8, 20),
        lote("l1", "c", "2026-08-01", 0, 10),
      ],
      enManos: [
        mano("v1", "l5", "a", 9),
        mano("v2", "l4", "a", 12),
        mano("v3", "l1", "a", 6),
        mano("v1", null, "a", 4),
        mano("v1", "l1", "c", 3),
        mano("v2", null, "c", 1),
      ],
      nombres,
    });
    expect(t.filas).toHaveLength(3);
    for (const [i, f] of t.filas.entries()) {
      const s = sumaColumnas(f);
      expect(s.deposito).toBe(presentaciones[i].deposito);
      expect(s.revendedoras).toBe(presentaciones[i].revendedoras);
      expect(f.total).toBe(presentaciones[i].deposito + presentaciones[i].revendedoras);
      expect(f.hayDiferencia).toBe(false);
      // y por persona: cada una suma lo de sus columnas
      for (const p of f.personas) expect(p.porColumna.reduce((a, b) => a + b, 0)).toBe(p.total);
    }
    // totales de la tabla
    expect(t.totales.deposito).toBe(103);
    expect(t.totales.revendedoras).toBe(35);
    expect(t.totales.total).toBe(138);
    expect(t.totales.celdas.reduce((a, c) => a + c.deposito, 0)).toBe(103);
    expect(t.totales.celdas.reduce((a, c) => a + c.revendedoras, 0)).toBe(35);
  });

  it("si el reparto por pedido pasa del total, no cambia los totales: Anteriores se recorta y la fila lo marca", () => {
    const t = armarTablaPorPedido({
      presentaciones: [pres("a", 500, 10, 5)],
      porLote: [lote("l1", "a", "2026-10-01", 12, 50)],
      enManos: [mano("v1", "l1", "a", 8)],
      nombres,
    });
    const f = t.filas[0];
    expect(f.deposito).toBe(10);
    expect(f.revendedoras).toBe(5);
    expect(f.hayDiferencia).toBe(true);
  });

  it("sin nada: sin columnas y totales en 0", () => {
    const t = armarTablaPorPedido({ presentaciones: [pres("a", 500, 0, 0)], porLote: [], enManos: [], nombres });
    expect(t.columnas).toEqual([]);
    expect(t.totales).toEqual({ celdas: [], deposito: 0, revendedoras: 0, total: 0 });
  });

  it("yaSalieron = llegaron − depósito − revendedoras; null si no se sabe lo que llegó", () => {
    expect(yaSalieron({ llegaron: 60, deposito: 20, revendedoras: 10 })).toBe(30);
    expect(yaSalieron({ llegaron: null, deposito: 20, revendedoras: 10 })).toBeNull();
    expect(yaSalieron({ llegaron: 10, deposito: 20, revendedoras: 10 })).toBe(0);
  });
});
