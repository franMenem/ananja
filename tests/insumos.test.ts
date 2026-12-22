import { describe, expect, it, vi } from "vitest";
import { envasesConMovimientos } from "@/lib/data/insumos";
import {
  calcularBajoUmbral,
  calcularConsumoLote,
  calcularStockInsumo,
  estimarUnidadesProducibles,
  type ConsumoInsumo,
  type ItemLoteConsumo,
  type MovimientoInsumoInput,
  type RecetaInput,
} from "@/lib/dominio/calculos";
import {
  agruparEtiquetasPorLado,
  alcanceDeInsumo,
  costoPorLitroDePedido,
  elegirUltimasComprasPorInsumo,
  esInsumoVisible,
  historialConSaldo,
  nombreBaseEtiqueta,
  type MovimientoParaHistorial,
} from "@/lib/dominio/insumos";

/**
 * Espejo de v_stock_insumos y del descuento de insumos de crear_lote
 * (supabase/migrations/0017_insumos.sql).
 */

describe("calcularStockInsumo", () => {
  it("sin movimientos, stock es 0", () => {
    expect(calcularStockInsumo([])).toBe(0);
  });

  it("cantidades fraccionarias: 0,5 L + 0,25 L ingresados - 0,3 L consumidos", () => {
    const movimientos: MovimientoInsumoInput[] = [
      { tipo: "ingreso", cantidad: 0.5 },
      { tipo: "ingreso", cantidad: 0.25 },
      { tipo: "egreso", cantidad: 0.3 },
    ];
    // 0.5 + 0.25 - 0.3 = 0.45, con la tolerancia habitual de punto
    // flotante de JS (0.1 + 0.2 !== 0.3) — toBeCloseTo en vez de toBe.
    expect(calcularStockInsumo(movimientos)).toBeCloseTo(0.45, 10);
  });

  it("ingresos y egresos mezclados, caso de compra + consumo de lote", () => {
    const movimientos: MovimientoInsumoInput[] = [
      { tipo: "ingreso", cantidad: 100 }, // compra de 100 envases
      { tipo: "egreso", cantidad: 30 }, // consumo de un lote
      { tipo: "egreso", cantidad: 20 }, // consumo de otro lote
    ];
    expect(calcularStockInsumo(movimientos)).toBe(50);
  });
});

describe("calcularConsumoLote", () => {
  it("dos presentaciones a la vez, insumo compartido (aceite) e insumos exclusivos por presentación", () => {
    // Ejemplo: 100 × Botella 500 ml + 50 × Botella 250 ml.
    const items: ItemLoteConsumo[] = [
      { producto_id: "p500", cantidad: 100 },
      { producto_id: "p250", cantidad: 50 },
    ];
    const recetas: RecetaInput[] = [
      { producto_id: "p500", insumo_id: "aceite", cantidad: 0.5 },
      { producto_id: "p500", insumo_id: "envase500", cantidad: 1 },
      { producto_id: "p500", insumo_id: "etiq_g_frente", cantidad: 1 },
      { producto_id: "p500", insumo_id: "etiq_g_retro", cantidad: 1 },
      { producto_id: "p250", insumo_id: "aceite", cantidad: 0.25 },
      { producto_id: "p250", insumo_id: "envase250", cantidad: 1 },
      { producto_id: "p250", insumo_id: "etiq_c_frente", cantidad: 1 },
      { producto_id: "p250", insumo_id: "etiq_c_retro", cantidad: 1 },
    ];

    const resultado = calcularConsumoLote(items, recetas);
    const porInsumo = new Map(resultado.map((r) => [r.insumo_id, r.cantidad]));

    // Aceite: 100 × 0,5 + 50 × 0,25 = 50 + 12,5 = 62,5 L (suma de ambas
    // presentaciones en una sola fila, no dos).
    expect(porInsumo.get("aceite")).toBeCloseTo(62.5, 10);
    expect(porInsumo.get("envase500")).toBe(100);
    expect(porInsumo.get("envase250")).toBe(50);
    expect(porInsumo.get("etiq_g_frente")).toBe(100);
    expect(porInsumo.get("etiq_c_frente")).toBe(50);
    expect(resultado).toHaveLength(7); // aceite + 2 envases + 4 etiquetas
  });

  it("producto sin ninguna receta no aporta filas", () => {
    const items: ItemLoteConsumo[] = [{ producto_id: "sin_receta", cantidad: 10 }];
    const recetas: RecetaInput[] = [
      { producto_id: "otro_producto", insumo_id: "algo", cantidad: 1 },
    ];
    expect(calcularConsumoLote(items, recetas)).toEqual([]);
  });

  it("sin items, no hay consumo", () => {
    const recetas: RecetaInput[] = [
      { producto_id: "p500", insumo_id: "aceite", cantidad: 0.5 },
    ];
    expect(calcularConsumoLote([], recetas)).toEqual([]);
  });

  it("dos productos que comparten un insumo (caso hipotético, no las recetas reales) suman en una sola fila", () => {
    const items: ItemLoteConsumo[] = [
      { producto_id: "a", cantidad: 10 },
      { producto_id: "b", cantidad: 5 },
    ];
    const recetas: RecetaInput[] = [
      { producto_id: "a", insumo_id: "compartido", cantidad: 2 },
      { producto_id: "b", insumo_id: "compartido", cantidad: 3 },
    ];
    const resultado: ConsumoInsumo[] = calcularConsumoLote(items, recetas);
    expect(resultado).toEqual([{ insumo_id: "compartido", cantidad: 35 }]); // 10×2 + 5×3
  });
});

describe("calcularBajoUmbral (caso fraccionario de insumos)", () => {
  it("stock decimal por debajo/igual/por encima del umbral — el caso general ya está cubierto por tests/stock.test.ts", () => {
    expect(calcularBajoUmbral(4.5, 5)).toBe(true);
    expect(calcularBajoUmbral(5, 5)).toBe(false);
  });
});

describe("estimarUnidadesProducibles", () => {
  it("un solo insumo: stock ÷ consumo por unidad, redondeado hacia abajo", () => {
    const recetas: RecetaInput[] = [{ producto_id: "p500", insumo_id: "aceite", cantidad: 0.5 }];
    const stock = new Map([["aceite", 100]]); // 100 L / 0.5 L por botella = 200
    expect(estimarUnidadesProducibles("p500", recetas, stock)).toBe(200);
  });

  it("varios insumos: manda el más escaso", () => {
    const recetas: RecetaInput[] = [
      { producto_id: "p500", insumo_id: "aceite", cantidad: 0.5 }, // alcanza para 200
      { producto_id: "p500", insumo_id: "etiqueta", cantidad: 1 }, // alcanza para 40
    ];
    const stock = new Map([
      ["aceite", 100],
      ["etiqueta", 40],
    ]);
    expect(estimarUnidadesProducibles("p500", recetas, stock)).toBe(40);
  });

  it("producto sin ninguna receta: null (nada con qué estimar)", () => {
    expect(estimarUnidadesProducibles("sin-receta", [], new Map())).toBeNull();
  });

  it("insumo sin stock en el Map: se trata como 0, nunca negativo", () => {
    const recetas: RecetaInput[] = [{ producto_id: "p500", insumo_id: "aceite", cantidad: 0.5 }];
    expect(estimarUnidadesProducibles("p500", recetas, new Map())).toBe(0);
  });

  it("recetas de OTRO producto no afectan el cálculo", () => {
    const recetas: RecetaInput[] = [
      { producto_id: "p500", insumo_id: "aceite", cantidad: 0.5 },
      { producto_id: "p250", insumo_id: "aceite", cantidad: 0.25 },
    ];
    const stock = new Map([["aceite", 100]]);
    expect(estimarUnidadesProducibles("p500", recetas, stock)).toBe(200);
    expect(estimarUnidadesProducibles("p250", recetas, stock)).toBe(400);
  });
});

describe("elegirUltimasComprasPorInsumo (build \"insumos en cero\")", () => {
  it("sin filas: objeto vacío", () => {
    expect(elegirUltimasComprasPorInsumo([])).toEqual({});
  });

  it("una sola compra: precio = monto / cantidad de esa compra", () => {
    const resultado = elegirUltimasComprasPorInsumo([
      { insumo_id: "frente", cantidad: 100, gastos: { fecha: "2026-09-01", monto_centavos: 10_000 } },
    ]);
    expect(resultado.frente).toEqual({ cantidad: 100, precioUnitarioCentavos: 100, fecha: "2026-09-01" });
  });

  it("dos compras del mismo insumo: se queda con la de fecha de gasto más reciente, no la última en llegar", () => {
    const resultado = elegirUltimasComprasPorInsumo([
      { insumo_id: "frente", cantidad: 100, gastos: { fecha: "2026-09-02", monto_centavos: 12_000 } },
      { insumo_id: "frente", cantidad: 100, gastos: { fecha: "2026-08-01", monto_centavos: 8_000 } },
    ]);
    expect(resultado.frente).toEqual({ cantidad: 100, precioUnitarioCentavos: 120, fecha: "2026-09-02" });
  });

  it("insumos distintos no se mezclan", () => {
    const resultado = elegirUltimasComprasPorInsumo([
      { insumo_id: "frente", cantidad: 100, gastos: { fecha: "2026-09-01", monto_centavos: 10_000 } },
      { insumo_id: "retro", cantidad: 50, gastos: { fecha: "2026-09-05", monto_centavos: 6_000 } },
    ]);
    expect(resultado.frente).toEqual({ cantidad: 100, precioUnitarioCentavos: 100, fecha: "2026-09-01" });
    expect(resultado.retro).toEqual({ cantidad: 50, precioUnitarioCentavos: 120, fecha: "2026-09-05" });
  });

  it("una fila sin gasto (no debería llegar, el !inner del query las filtra) o con cantidad 0 se ignora, sin explotar", () => {
    const resultado = elegirUltimasComprasPorInsumo([
      { insumo_id: "frente", cantidad: 100, gastos: null },
      { insumo_id: "retro", cantidad: 0, gastos: { fecha: "2026-09-01", monto_centavos: 5_000 } },
    ]);
    expect(resultado).toEqual({});
  });

  it("el precio redondea al centavo más cercano", () => {
    const resultado = elegirUltimasComprasPorInsumo([
      { insumo_id: "frente", cantidad: 3, gastos: { fecha: "2026-09-01", monto_centavos: 1_000 } },
    ]);
    // 1000 / 3 = 333.33... -> 333
    expect(resultado.frente.precioUnitarioCentavos).toBe(333);
  });
});

/**
 * Build "costos del pedido simple" (2026-09-15): un solo campo de precio
 * para frente + reverso de la misma presentación (`supabase/migrations/0017_insumos.sql`
 * § seed: "Etiqueta chica frente"/"Etiqueta chica retro").
 */
describe("nombreBaseEtiqueta", () => {
  it("saca 'frente'/'retro' del final del nombre", () => {
    expect(nombreBaseEtiqueta("Etiqueta chica frente")).toBe("Etiqueta chica");
    expect(nombreBaseEtiqueta("Etiqueta chica retro")).toBe("Etiqueta chica");
    expect(nombreBaseEtiqueta("Etiqueta grande frente")).toBe("Etiqueta grande");
    expect(nombreBaseEtiqueta("Etiqueta grande retro")).toBe("Etiqueta grande");
  });

  it("también reconoce 'reverso'/'anverso'/'dorso', sin importar mayúsculas", () => {
    expect(nombreBaseEtiqueta("Etiqueta 500 Reverso")).toBe("Etiqueta 500");
    expect(nombreBaseEtiqueta("Etiqueta 500 ANVERSO")).toBe("Etiqueta 500");
    expect(nombreBaseEtiqueta("Etiqueta 500 dorso")).toBe("Etiqueta 500");
  });

  it("un nombre sin lado se devuelve tal cual", () => {
    expect(nombreBaseEtiqueta("Etiqueta única")).toBe("Etiqueta única");
  });
});

describe("agruparEtiquetasPorLado", () => {
  it("junta frente + reverso de la misma presentación en un solo grupo", () => {
    const grupos = agruparEtiquetasPorLado([
      { insumoId: "chica-frente", nombre: "Etiqueta chica frente" },
      { insumoId: "chica-retro", nombre: "Etiqueta chica retro" },
      { insumoId: "grande-frente", nombre: "Etiqueta grande frente" },
      { insumoId: "grande-retro", nombre: "Etiqueta grande retro" },
    ]);
    expect(grupos).toEqual([
      { clave: "etiqueta chica", nombre: "Etiqueta chica", insumoIds: ["chica-frente", "chica-retro"] },
      {
        clave: "etiqueta grande",
        nombre: "Etiqueta grande",
        insumoIds: ["grande-frente", "grande-retro"],
      },
    ]);
  });

  it("un insumo sin lado queda en su propio grupo de un solo miembro", () => {
    const grupos = agruparEtiquetasPorLado([{ insumoId: "unica", nombre: "Etiqueta única" }]);
    expect(grupos).toEqual([{ clave: "etiqueta única", nombre: "Etiqueta única", insumoIds: ["unica"] }]);
  });

  it("sin etiquetas: sin grupos", () => {
    expect(agruparEtiquetasPorLado([])).toEqual([]);
  });
});

describe("alcanceDeInsumo", () => {
  const productos = [
    { id: "p500", presentacion_ml: 500 },
    { id: "p250", presentacion_ml: 250 },
  ];
  const recetas = [
    { producto_id: "p250", insumo_id: "aceite", cantidad: 0.25 },
    { producto_id: "p500", insumo_id: "aceite", cantidad: 0.5 },
    { producto_id: "p250", insumo_id: "etq-chica", cantidad: 1 },
  ];

  it("aceite con dos recetas: una fila por tamaño, de mayor a menor", () => {
    expect(alcanceDeInsumo({ insumoId: "aceite", stock: 1000.9, recetas, productos })).toEqual([
      { presentacionMl: 500, unidades: 2001 },
      { presentacionMl: 250, unidades: 4003 },
    ]);
  });
  it("etiqueta con una receta", () => {
    expect(alcanceDeInsumo({ insumoId: "etq-chica", stock: 640, recetas, productos })).toEqual([
      { presentacionMl: 250, unidades: 640 },
    ]);
  });
  it("sin receta: lista vacía", () => {
    expect(alcanceDeInsumo({ insumoId: "envase", stock: 10, recetas, productos })).toEqual([]);
  });
  it("stock 0: alcanza para 0 de cada tamaño", () => {
    expect(alcanceDeInsumo({ insumoId: "aceite", stock: 0, recetas, productos })).toEqual([
      { presentacionMl: 500, unidades: 0 },
      { presentacionMl: 250, unidades: 0 },
    ]);
  });
  it("el punto flotante no baja el resultado (0,3 / 0,1 y 0,7 / 0,1)", () => {
    const r = (cantidad: number) => [{ producto_id: "p250", insumo_id: "x", cantidad }];
    expect(alcanceDeInsumo({ insumoId: "x", stock: 0.3, recetas: r(0.1), productos })[0].unidades).toBe(3);
    expect(alcanceDeInsumo({ insumoId: "x", stock: 0.7, recetas: r(0.1), productos })[0].unidades).toBe(7);
  });
});

describe("historialConSaldo", () => {
  const mov = (o: Partial<MovimientoParaHistorial> & Pick<MovimientoParaHistorial, "id" | "tipo" | "cantidad" | "created_at">): MovimientoParaHistorial => ({
    gasto_id: null,
    lote_id: null,
    nota: null,
    ...o,
  });
  // Cinco movimientos de ejemplo del aceite: dos usos por pedido (uno por tamaño) con el mismo created_at.
  const aceite = [
    mov({ id: "a", tipo: "ingreso", cantidad: 1250.9, created_at: "2026-09-02T20:00:00Z" }),
    mov({ id: "b", tipo: "egreso", cantidad: 20, lote_id: "L1", created_at: "2026-09-03T15:00:00Z" }),
    mov({ id: "c", tipo: "egreso", cantidad: 80, lote_id: "L1", created_at: "2026-09-03T15:00:00Z" }),
    mov({ id: "d", tipo: "egreso", cantidad: 40, lote_id: "L2", created_at: "2026-09-08T15:00:00Z" }),
    mov({ id: "e", tipo: "egreso", cantidad: 110, lote_id: "L2", created_at: "2026-09-08T15:00:00Z" }),
  ];

  it("agrupa los usos del mismo pedido y calcula el saldo en enteros", () => {
    const { renglones, saldoFinal, saldoCierra } = historialConSaldo(aceite);
    expect(renglones.map((r) => [r.tipo, r.cantidad, r.saldoDespues])).toEqual([
      ["uso_pedido", 150, 1000.9],
      ["uso_pedido", 100, 1150.9],
      ["ajuste", 1250.9, 1250.9],
    ]);
    expect(saldoFinal).toBe(1000.9);
    expect(saldoCierra(1000.9)).toBe(true);
    expect(saldoCierra(1000)).toBe(false);
  });
  it("sin agrupar, cada movimiento muestra su saldo: 1.250,9 / 1.230,9 / 1.150,9 / 1.110,9 / 1.000,9", () => {
    // Cada uso con created_at distinto no se agrupa.
    const separados = aceite.map((m, i) => ({ ...m, created_at: `2026-09-1${i + 2}T15:00:00Z` }));
    const { renglones } = historialConSaldo(separados);
    expect(renglones.map((r) => r.saldoDespues).reverse()).toEqual([1250.9, 1230.9, 1150.9, 1110.9, 1000.9]);
  });
  it("agrupa por (pedido, created_at): el mismo pedido cargado en otro momento queda en otra fila", () => {
    const { renglones } = historialConSaldo([
      mov({ id: "1", tipo: "egreso", cantidad: 1, lote_id: "L1", created_at: "2026-09-03T15:00:00Z" }),
      mov({ id: "2", tipo: "egreso", cantidad: 2, lote_id: "L1", created_at: "2026-09-04T15:00:00Z" }),
    ]);
    expect(renglones).toHaveLength(2);
  });
  it("un ingreso con pedido es 'Devuelto de pedido', no entra al grupo de uso y suma al saldo", () => {
    const { renglones, saldoFinal } = historialConSaldo([
      mov({ id: "1", tipo: "ingreso", cantidad: 10, created_at: "2026-09-01T10:00:00Z" }),
      mov({ id: "2", tipo: "egreso", cantidad: 4, lote_id: "L1", created_at: "2026-09-02T10:00:00Z" }),
      mov({ id: "3", tipo: "ingreso", cantidad: 1, lote_id: "L1", created_at: "2026-09-02T10:00:00Z" }),
    ]);
    expect(renglones.map((r) => r.tipo)).toEqual(["devuelto_pedido", "uso_pedido", "ajuste"]);
    expect(saldoFinal).toBe(7);
  });
  it("un uso cargado antes que la compra deja saldo negativo con aviso, sin ocultar nada", () => {
    const { renglones } = historialConSaldo([
      mov({ id: "1", tipo: "egreso", cantidad: 5, lote_id: "L1", created_at: "2026-09-01T10:00:00Z" }),
      mov({ id: "2", tipo: "ingreso", cantidad: 20, gasto_id: "g", created_at: "2026-09-02T10:00:00Z" }),
    ]);
    const viejo = renglones[1];
    expect(viejo.saldoDespues).toBe(-5);
    expect(viejo.saldoNegativo).toBe(true);
    expect(renglones[0].saldoDespues).toBe(15);
    expect(renglones[0].saldoNegativo).toBe(false);
  });
  it("empate de created_at: desempata por id (estable)", () => {
    const a = historialConSaldo([
      mov({ id: "2", tipo: "ingreso", cantidad: 1, created_at: "2026-09-01T10:00:00Z" }),
      mov({ id: "1", tipo: "ingreso", cantidad: 2, created_at: "2026-09-01T10:00:00Z" }),
    ]);
    expect(a.renglones.map((r) => r.saldoDespues)).toEqual([3, 2]);
  });
  it("sin movimientos: saldo 0 y cierra con stock 0", () => {
    const r = historialConSaldo([]);
    expect(r.renglones).toEqual([]);
    expect(r.saldoCierra(0)).toBe(true);
  });
});

describe("última compra con cantidad", () => {
  it("elige la de fecha de gasto más reciente y trae su cantidad; un ajuste no cuenta (no llega: sin gasto)", () => {
    const r = elegirUltimasComprasPorInsumo([
      { insumo_id: "etq", cantidad: 800, gastos: { fecha: "2026-05-06", monto_centavos: 80_000 } },
      { insumo_id: "etq", cantidad: 500, gastos: { fecha: "2025-12-12", monto_centavos: 60_000 } },
    ]);
    expect(r.etq.cantidad).toBe(800);
    expect(r.etq.fecha).toBe("2026-05-06");
    expect(r.aceite).toBeUndefined();
  });
});

describe("costoPorLitroDePedido", () => {
  it("USD 3,50 x dólar $1.400 = $4.900 el litro (490000 centavos)", () => {
    expect(costoPorLitroDePedido({ precio_litro_aceite_usd_centavos: 350, dolar_centavos: 140000 })).toEqual({
      usdCentavos: 350,
      dolarCentavos: 140000,
      litroCentavos: 490000,
    });
  });
  it("sin alguno de los datos: null", () => {
    expect(costoPorLitroDePedido({ precio_litro_aceite_usd_centavos: null, dolar_centavos: 140000 })).toBeNull();
    expect(costoPorLitroDePedido({ precio_litro_aceite_usd_centavos: 350, dolar_centavos: null })).toBeNull();
  });
});

describe("esInsumoVisible", () => {
  it("lo que no es envase se ve siempre", () => {
    expect(esInsumoVisible({ tipo: "materia_prima", stock: 0, tieneMovimientos: false })).toBe(true);
    expect(esInsumoVisible({ tipo: "etiqueta", stock: 0, tieneMovimientos: false })).toBe(true);
  });
  it("un envase sin stock ni movimientos se oculta", () => {
    expect(esInsumoVisible({ tipo: "envase", stock: 0, tieneMovimientos: false })).toBe(false);
  });
  it("un envase con stock (también negativo), con movimientos o con stock desconocido se ve", () => {
    expect(esInsumoVisible({ tipo: "envase", stock: 3, tieneMovimientos: false })).toBe(true);
    expect(esInsumoVisible({ tipo: "envase", stock: -1, tieneMovimientos: false })).toBe(true);
    expect(esInsumoVisible({ tipo: "envase", stock: 0, tieneMovimientos: true })).toBe(true);
    expect(esInsumoVisible({ tipo: "envase", stock: null, tieneMovimientos: false })).toBe(true);
  });
});

describe("envasesConMovimientos", () => {
  const cliente = (porId: Record<string, { count: number | null; error: unknown }>) =>
    ({
      from: () => ({ select: () => ({ eq: (_col: string, id: string) => Promise.resolve(porId[id]) }) }),
    }) as unknown as Parameters<typeof envasesConMovimientos>[0];

  it("devuelve los que tienen movimientos y, si el conteo falla, los cuenta igual", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const resultado = await envasesConMovimientos(
      cliente({
        sin: { count: 0, error: null },
        con: { count: 2, error: null },
        falla: { count: null, error: { message: "x" } },
      }),
      ["sin", "con", "falla"],
    );
    expect([...resultado].sort()).toEqual(["con", "falla"]);
    vi.restoreAllMocks();
  });
});
