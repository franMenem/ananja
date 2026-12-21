import { describe, expect, it } from "vitest";

import {
  CLASE_EGRESO_MANUAL_MOTIVO_VENTA,
  TIPOS_MOVIMIENTO_STOCK,
  armarCuadre,
  clasificarMovimiento,
  descripcionRango,
  filtrarMovimientos,
  hrefMovimientos,
  paramsDeNext,
  parsearFiltroMovimientos,
  prepararFilas,
  rangoPeriodo,
  serializarFiltroMovimientos,
  sumaDeFilas,
  type MovimientoCrudo,
} from "@/lib/dominio/cuadre-stock";
import { esMovimientoStockBorrable } from "@/lib/dominio/movimientos-stock";

const AUTO = new Set(["auto"]);
const base = { entrega_id: null, comprobante_id: null, motivo: null };

describe("clasificarMovimiento", () => {
  it("las 5 combinaciones reales de prod", () => {
    expect(clasificarMovimiento({ ...base, tipo: "ingreso" }, AUTO)).toEqual({ tipo: "entrada", deshecha: false });
    expect(clasificarMovimiento({ ...base, tipo: "ingreso", entrega_id: "e" }, AUTO)).toEqual({ tipo: "devolucion", deshecha: false });
    expect(clasificarMovimiento({ ...base, tipo: "egreso", motivo: "degustacion" }, AUTO).tipo).toBe("salida");
    expect(clasificarMovimiento({ ...base, tipo: "egreso", motivo: "venta", entrega_id: "e" }, AUTO).tipo).toBe("entrega");
    expect(clasificarMovimiento({ ...base, tipo: "egreso", motivo: "venta", entrega_id: "auto" }, AUTO).tipo).toBe("venta");
  });

  it("casos raros", () => {
    expect(clasificarMovimiento({ ...base, tipo: "egreso", entrega_id: "e", comprobante_id: "c" }, AUTO).tipo).toBe("venta");
    expect(clasificarMovimiento({ ...base, tipo: "ingreso", comprobante_id: "c" }, AUTO).tipo).toBe("entrada");
    expect(clasificarMovimiento({ ...base, tipo: "ingreso", entrega_id: "auto" }, AUTO)).toEqual({ tipo: "venta", deshecha: true });
    expect(clasificarMovimiento({ ...base, tipo: "egreso", motivo: "ajuste" }, AUTO).tipo).toBe("salida");
  });

  it("egreso manual con motivo 'venta' sin comprobante: va donde dice la constante (default Otras salidas)", () => {
    expect(CLASE_EGRESO_MANUAL_MOTIVO_VENTA).toBe("salida");
    expect(clasificarMovimiento({ ...base, tipo: "egreso", motivo: "venta" }, AUTO).tipo).toBe(CLASE_EGRESO_MANUAL_MOTIVO_VENTA);
  });

  it("es total: cada combinación cae en exactamente una de las 5 clases", () => {
    for (const tipo of ["ingreso", "egreso"])
      for (const entrega of [null, "e", "auto"])
        for (const comprobante of [null, "c"])
          for (const motivo of [null, "venta", "otro"]) {
            const c = clasificarMovimiento({ tipo, entrega_id: entrega, comprobante_id: comprobante, motivo }, AUTO);
            expect(TIPOS_MOVIMIENTO_STOCK).toContain(c.tipo);
            // la venta deshecha es siempre un ingreso
            if (c.deshecha) expect(tipo).toBe("ingreso");
          }
  });

  it("Salida coincide con esMovimientoStockBorrable (salvo el motivo, que no cambia la clase hoy)", () => {
    for (const tipo of ["ingreso", "egreso"])
      for (const entrega of [null, "e", "auto"])
        for (const comprobante of [null, "c"]) {
          const m = { tipo, entrega_id: entrega, comprobante_id: comprobante, motivo: null };
          const esSalida = clasificarMovimiento(m, AUTO).tipo === "salida";
          expect(esSalida).toBe(esMovimientoStockBorrable(m));
        }
  });
});

describe("rangoPeriodo", () => {
  it("mes: del 1 a hoy, también el día 1 y el 31", () => {
    expect(rangoPeriodo("mes", "2026-12-21")).toEqual({ desde: "2026-12-01", hasta: "2026-12-21", incluyeHoy: true });
    expect(rangoPeriodo("mes", "2026-12-01").desde).toBe("2026-12-01");
    expect(rangoPeriodo("mes", "2026-10-31")).toEqual({ desde: "2026-10-01", hasta: "2026-10-31", incluyeHoy: true });
  });
  it("pasado: mes anterior, cruza el año y respeta bisiestos", () => {
    expect(rangoPeriodo("pasado", "2026-12-21")).toEqual({ desde: "2026-11-01", hasta: "2026-11-30", incluyeHoy: false });
    expect(rangoPeriodo("pasado", "2026-01-05")).toEqual({ desde: "2025-12-01", hasta: "2025-12-31", incluyeHoy: false });
    expect(rangoPeriodo("pasado", "2028-03-10").hasta).toBe("2028-02-29");
    expect(rangoPeriodo("pasado", "2026-03-10").hasta).toBe("2026-02-28");
  });
  it("año y todo", () => {
    expect(rangoPeriodo("anio", "2026-12-21")).toEqual({ desde: "2026-01-01", hasta: "2026-12-21", incluyeHoy: true });
    expect(rangoPeriodo("todo", "2026-12-21")).toEqual({ desde: null, hasta: "2026-12-21", incluyeHoy: true });
  });
  it("descripción", () => {
    expect(descripcionRango(rangoPeriodo("mes", "2026-12-21"))).toBe("Del 1 al 21 de diciembre");
    expect(descripcionRango(rangoPeriodo("todo", "2026-12-21"))).toBe("Todo el historial");
    expect(descripcionRango(rangoPeriodo("anio", "2026-12-21"))).toBe("Del 1 de enero al 21 de diciembre");
  });
  it("huso: 02:30Z del 1/12 es noviembre en Argentina; 03:00Z es el 1/12", () => {
    const fila = (id: string, created_at: string): MovimientoCrudo => ({
      id, producto_id: "p", tipo: "ingreso", cantidad: 10, created_at,
      entrega_id: null, comprobante_id: null, lote_id: null, nota: null, motivo: null, vendedor_id: null,
    });
    const filas = prepararFilas([fila("a", "2026-12-01T02:30:00Z"), fila("b", "2026-12-01T03:00:00Z")], new Set());
    expect(filas.map((f) => f.fecha)).toEqual(["2026-11-30", "2026-12-01"]);
    const c = armarCuadre(filas, ["p"], rangoPeriodo("mes", "2026-12-21"));
    expect(c.filas[0].habia).toBe(10);
    expect(c.filas[0].entraron).toBe(10);
  });
});

// Fixture anónimo con los números reales de prod (por clase y tamaño).
function f(id: string, producto: string, tipo: string, cantidad: number, fecha: string, extra: Partial<MovimientoCrudo> = {}): MovimientoCrudo {
  return {
    id, producto_id: producto, tipo, cantidad, created_at: `${fecha}T15:00:00Z`,
    entrega_id: null, comprobante_id: null, lote_id: null, nota: null, motivo: null, vendedor_id: null, ...extra,
  };
}
const REALES: MovimientoCrudo[] = [
  f("1", "p250", "ingreso", 300, "2026-09-13"),
  f("2", "p250", "egreso", 200, "2026-10-05", { entrega_id: "e1" }),
  f("3", "p250", "egreso", 5, "2026-10-06", { entrega_id: "auto" }),
  f("4", "p250", "ingreso", 74, "2026-11-10", { entrega_id: "d1" }),
  f("5", "p250", "egreso", 1, "2026-11-12", { motivo: "degustacion" }),
  f("6", "p250", "egreso", 79, "2026-12-10", { entrega_id: "e2" }),
  f("7", "p500", "ingreso", 500, "2026-09-13"),
  f("8", "p500", "egreso", 386, "2026-10-05", { entrega_id: "e1" }),
  f("9", "p500", "ingreso", 93, "2026-11-10", { entrega_id: "d1" }),
  f("10", "p500", "egreso", 2, "2026-11-12", { motivo: "degustacion" }),
  f("11", "p500", "egreso", 155, "2026-12-10", { entrega_id: "e2" }),
];
const autos = new Set(["auto"]);

describe("armarCuadre con los datos reales", () => {
  const filas = prepararFilas(REALES, autos);
  it("Todo: había '—' y hay 89 y 50", () => {
    const c = armarCuadre(filas, ["p250", "p500"], rangoPeriodo("todo", "2026-12-21"));
    expect(c.filas.map((x) => x.habia)).toEqual([null, null]);
    expect(c.filas.map((x) => x.hay)).toEqual([89, 50]);
    expect(c.filas[0]).toMatchObject({ entraron: 300, entregas: 279, ventas: 5, devoluciones: 74, otras: 1 });
    expect(c.total.hay).toBe(139);
    expect(c.total.habia).toBeNull();
  });
  it("Este mes: había 168/205, entregas 79/155", () => {
    const c = armarCuadre(filas, ["p250", "p500"], rangoPeriodo("mes", "2026-12-21"));
    expect(c.filas.map((x) => x.habia)).toEqual([168, 205]);
    expect(c.filas.map((x) => x.entregas)).toEqual([79, 155]);
    expect(c.filas.map((x) => x.hay)).toEqual([89, 50]);
  });
  it("Mes pasado: hay al fin de noviembre", () => {
    const c = armarCuadre(filas, ["p250", "p500"], rangoPeriodo("pasado", "2026-12-21"));
    expect(c.filas.map((x) => x.hay)).toEqual([168, 205]);
    expect(c.filas.map((x) => x.habia)).toEqual([300 - 200 - 5, 500 - 386]);
  });
});

describe("invariante del cuadre (propiedad con semilla fija)", () => {
  function rng(seed: number) {
    let s = seed;
    return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  }
  it("había + entraron − entregas − ventas + devoluciones − otras = hay, y hay = stock si llega a hoy", () => {
    const r = rng(42);
    const fechas = ["2025-12-30", "2026-01-15", "2026-10-31", "2026-11-15", "2026-12-01", "2026-12-20", "2026-12-21"];
    for (let caso = 0; caso < 200; caso++) {
      const crudas: MovimientoCrudo[] = [];
      const n = Math.floor(r() * 30);
      for (let i = 0; i < n; i++) {
        const ingreso = r() < 0.5;
        const entrega = ["e", "auto", null][Math.floor(r() * 3)];
        const comprobante = !ingreso && r() < 0.2 ? "c" : null;
        crudas.push(
          f(`${caso}-${i}`, r() < 0.5 ? "a" : "b", ingreso ? "ingreso" : "egreso", 1 + Math.floor(r() * 50), fechas[Math.floor(r() * fechas.length)], {
            entrega_id: entrega,
            comprobante_id: comprobante,
            motivo: r() < 0.3 ? "venta" : null,
          }),
        );
      }
      const filas = prepararFilas(crudas, autos);
      const stock = new Map<string, number>();
      for (const m of crudas) stock.set(m.producto_id, (stock.get(m.producto_id) ?? 0) + (m.tipo === "ingreso" ? 1 : -1) * m.cantidad);
      for (const periodo of ["mes", "pasado", "anio", "todo"] as const) {
        const rango = rangoPeriodo(periodo, "2026-12-21");
        const c = armarCuadre(filas, ["a", "b"], rango);
        for (const x of [...c.filas, c.total]) {
          expect((x.habia ?? 0) + x.entraron - x.entregas - x.ventas + x.devoluciones - x.otras).toBe(x.hay);
        }
        if (rango.incluyeHoy) {
          expect(c.filas[0].hay).toBe(stock.get("a") ?? 0);
          expect(c.filas[1].hay).toBe(stock.get("b") ?? 0);
        }
      }
    }
  });
  it("la venta deshecha resta de Ventas pero no cambia el hay", () => {
    const filas = prepararFilas(
      [f("1", "a", "ingreso", 20, "2026-12-02"), f("2", "a", "egreso", 5, "2026-12-03", { entrega_id: "auto" }), f("3", "a", "ingreso", 2, "2026-12-04", { entrega_id: "auto" })],
      autos,
    );
    const c = armarCuadre(filas, ["a"], rangoPeriodo("mes", "2026-12-21"));
    expect(c.filas[0]).toMatchObject({ ventas: 3, devoluciones: 0, hay: 17 });
  });
});

describe("filtro, orden y paginación", () => {
  const filas = prepararFilas(REALES, autos);
  const rango = rangoPeriodo("todo", "2026-12-21");
  it("filtra por tamaño y tipo y la suma coincide con la celda", () => {
    const lista = filtrarMovimientos(filas, rango, { productoId: "p250", tipo: "entrega" });
    expect(sumaDeFilas(lista)).toBe(279);
    const total = filtrarMovimientos(filas, rango, { productoId: "", tipo: "entrega" });
    expect(sumaDeFilas(total)).toBe(279 + 541);
    expect(sumaDeFilas(filtrarMovimientos(filas, rango, { productoId: "p250", tipo: "venta" }))).toBe(5);
  });
  it("orden created_at desc, id desc con empates", () => {
    const mismos = prepararFilas(
      [f("a", "x", "ingreso", 1, "2026-12-01"), f("c", "x", "ingreso", 1, "2026-12-01"), f("b", "x", "ingreso", 1, "2026-12-01"), f("z", "x", "ingreso", 1, "2026-12-02")],
      autos,
    );
    expect(filtrarMovimientos(mismos, rango, { productoId: "", tipo: "" }).map((x) => x.id)).toEqual(["z", "c", "b", "a"]);
  });
  it("las primeras n no duplican ni pierden filas aunque entre una nueva", () => {
    const todas = filtrarMovimientos(filas, rango, { productoId: "", tipo: "" });
    const p1 = todas.slice(0, 5).map((x) => x.id);
    const p2 = todas.slice(0, 10).map((x) => x.id);
    expect(p2.slice(0, 5)).toEqual(p1);
    expect(new Set(p2).size).toBe(10);
  });
});

describe("parser de URL", () => {
  const p = (q: string) => parsearFiltroMovimientos(new URLSearchParams(q));
  it("valores inválidos caen a defaults", () => {
    expect(p("p=xyz&k=foo&t=no%20uuid&n=-5")).toEqual({ periodo: "mes", productoId: "", tipo: "", limite: 25 });
    expect(p("n=1e9").limite).toBe(25);
    expect(p("n=99999999").limite).toBe(25);
    expect(p("n=0").limite).toBe(25);
  });
  it("valores válidos", () => {
    expect(p("p=todo&k=entrega&t=abc-123&n=50")).toEqual({ periodo: "todo", productoId: "abc-123", tipo: "entrega", limite: 50 });
  });
  it("un parámetro repetido toma el primero", () => {
    expect(parsearFiltroMovimientos(paramsDeNext({ t: ["a", "b"], p: undefined })).productoId).toBe("a");
  });
  it("serializa solo lo que no es default y cambiar filtro borra n", () => {
    expect(serializarFiltroMovimientos(p(""))).toBe("");
    const base = p("p=anio&t=abc&k=venta&n=50");
    expect(serializarFiltroMovimientos(base)).toBe("p=anio&t=abc&k=venta&n=50");
    expect(hrefMovimientos({ periodo: "todo" }, base)).toBe("/stock/movimientos?p=todo&t=abc&k=venta");
    expect(hrefMovimientos({ limite: 75 }, base)).toBe("/stock/movimientos?p=anio&t=abc&k=venta&n=75");
    expect(hrefMovimientos({ productoId: "", tipo: "" }, p("p=anio&t=abc&k=venta"))).toBe("/stock/movimientos?p=anio");
    expect(hrefMovimientos({ periodo: "mes" }, p("p=anio"))).toBe("/stock/movimientos");
  });
});
