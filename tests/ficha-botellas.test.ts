import { describe, expect, it } from "vitest";

import { tablaEnManoDePersona } from "@/lib/dominio/ficha-botellas";

const productos = [
  { id: "a", etiqueta: "250 ml" },
  { id: "b", etiqueta: "500 ml" },
];
const lotes = [
  { id: "L1", fecha: "2026-01-10" },
  { id: "L2", fecha: "2026-02-10" },
  { id: "L3", fecha: "2026-03-10" },
  { id: "L4", fecha: "2026-04-10" },
];
const mano = (loteId: string | null, productoId: string, enPoder: number) => ({ loteId, productoId, enPoder });
const stock = (a: number, b: number) =>
  new Map([
    ["a", a],
    ["b", b],
  ]);
const valor = new Map([
  ["a", 1000],
  ["b", 2000],
]);
const arma = (over: Partial<Parameters<typeof tablaEnManoDePersona>[0]>) =>
  tablaEnManoDePersona({ productos, stock: stock(3, 0), enManos: [], lotes, valor, ...over });

describe("tablaEnManoDePersona", () => {
  it("columnas por pedido del más nuevo al más viejo, con 'Anteriores' para el resto", () => {
    const t = arma({
      stock: stock(4, 1),
      enManos: [mano("L1", "a", 1), mano("L2", "a", 1), mano("L3", "a", 1), mano("L4", "a", 1), mano("L4", "b", 1)],
    });
    expect(t.columnas.map((c) => c.clave)).toEqual(["L4", "L3", "L2", "anteriores"]);
    expect(t.filas[0].porColumna).toEqual([1, 1, 1, 1]);
    expect(t.totalPorColumna).toEqual([2, 1, 1, 1]);
    expect(t.totalTiene).toBe(5);
    expect(t.totalValeCentavos).toBe(3000);
  });

  it("lo que el reparto no explica va a 'Sin pedido', y solo figuran los tamaños con botellas", () => {
    const t = arma({ enManos: [mano("L2", "a", 1), mano(null, "a", 1)] });
    expect(t.columnas.map((c) => c.tipo)).toEqual(["pedido", "sin-pedido"]);
    expect(t.filas.map((f) => f.productoId)).toEqual(["a"]);
    expect(t.filas[0].porColumna).toEqual([1, 2]);
  });

  it("si el reparto supera lo que tiene, no hay columnas por pedido", () => {
    const t = arma({ enManos: [mano("L2", "a", 5)] });
    expect(t.repartoInconsistente).toBe(true);
    expect(t.columnas).toEqual([]);
    expect(t.filas[0].tiene).toBe(3);
  });

  it("sin reparto leído muestra solo 'Tiene'; sin stock no inventa ceros", () => {
    expect(arma({ enManos: null }).columnas).toEqual([]);
    const t = arma({ stock: null });
    expect(t.totalTiene).toBeNull();
    expect(t.filas.map((f) => f.tiene)).toEqual([null, null]);
  });

  it("sin valor de un tamaño que tiene, el total de plata no se sabe", () => {
    const t = arma({ stock: stock(1, 1), valor: new Map([["a", 1000]]) });
    expect(t.filas.map((f) => f.valeCentavos)).toEqual([1000, null]);
    expect(t.totalValeCentavos).toBeNull();
  });
});
