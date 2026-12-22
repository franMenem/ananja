import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sesion-actual", () => ({
  sesionActual: async () => ({ userId: "u", vendedor: { id: "yo", nombre: "Yo" } }),
}));

import { cargarGananciaInicio, cargarInicio } from "@/lib/data/inicio";
import { totalLeDeben } from "@/lib/dominio/inicio";
import type { Database } from "@/lib/types";

/**
 * Hoy ya no lee de nuevo `v_deuda_vendedor` / `v_deuda_cliente`: usa las filas
 * que trae `cargarFuentesTareas`. La cifra "Te deben" tiene que salir igual
 * que antes (la que calcula `/plata` con `totalLeDeben` sobre las mismas
 * vistas). Datos inventados.
 */

type Fila = Record<string, unknown>;

const DEUDA_VENDEDOR: Fila[] = [
  { vendedor_id: "ana", nombre: "Ana", saldo_centavos: 120_000, entregado_centavos: 200_000 },
  { vendedor_id: "bruno", nombre: "Bruno", saldo_centavos: 0, entregado_centavos: 50_000 },
  { vendedor_id: "carla", nombre: "Carla", saldo_centavos: 45_000, entregado_centavos: 90_000 },
];
const DEUDA_CLIENTE: Fila[] = [
  { cliente_id: "c1", deuda_centavos: 30_000 },
  { cliente_id: "c2", deuda_centavos: 0 },
];

/** `conError`: tablas que fallan siempre. */
function fakeSupabase(tablas: Record<string, Fila[]>, conError: string[] = []) {
  const lecturas: Record<string, number> = {};
  const from = (tabla: string) => {
    lecturas[tabla] = (lecturas[tabla] ?? 0) + 1;
    const falla = conError.includes(tabla) ? { message: "boom" } : null;
    const filas = falla ? null : (tablas[tabla] ?? []);
    const b: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "then") {
            return (res: (v: unknown) => unknown) => Promise.resolve({ data: filas, error: falla }).then(res);
          }
          if (prop === "maybeSingle" || prop === "single") {
            return () => Promise.resolve({ data: filas?.[0] ?? null, error: falla });
          }
          return () => b;
        },
      },
    );
    return b;
  };
  return { supabase: { from } as unknown as SupabaseClient<Database>, lecturas };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cargarInicio — 'Te deben' reusa las lecturas de Tareas", () => {
  const esperado = totalLeDeben(
    DEUDA_VENDEDOR as { vendedor_id: string; nombre: string; saldo_centavos: number }[],
    DEUDA_CLIENTE as { deuda_centavos: number }[],
  );

  it("da la misma cifra que /plata y lee cada vista de deuda una sola vez", async () => {
    const { supabase, lecturas } = fakeSupabase({ v_deuda_vendedor: DEUDA_VENDEDOR, v_deuda_cliente: DEUDA_CLIENTE });
    const datos = await cargarInicio(supabase);
    expect(esperado).toBe(165_000 + 30_000);
    expect(datos.leDebenCentavos).toBe(esperado);
    expect(datos.errorTareas).toBe(false);
    expect(lecturas["v_deuda_vendedor"]).toBe(1);
    expect(lecturas["v_deuda_cliente"]).toBe(1);
  });

  it("si fallan las fuentes de Tareas, igual da la misma cifra (las lee aparte)", async () => {
    const { supabase, lecturas } = fakeSupabase(
      { v_deuda_vendedor: DEUDA_VENDEDOR, v_deuda_cliente: DEUDA_CLIENTE },
      ["v_stock_actual"],
    );
    const datos = await cargarInicio(supabase);
    expect(datos.errorTareas).toBe(true);
    expect(datos.leDebenCentavos).toBe(esperado);
    // una lectura de cada una dentro de las fuentes (que fallaron) y otra de respaldo
    expect(lecturas["v_deuda_vendedor"]).toBe(2);
    expect(lecturas["v_deuda_cliente"]).toBe(2);
  });
});

describe("cargarInicio / cargarGananciaInicio — la lectura lenta sale del camino crítico", () => {
  it("cargarInicio no lee v_margen_ventas", async () => {
    const { supabase, lecturas } = fakeSupabase({});
    await cargarInicio(supabase);
    expect(lecturas["v_margen_ventas"]).toBeUndefined();
  });

  it("cargarGananciaInicio lee cada una UNA vez y calcula con la función de /ganancia", async () => {
    const { supabase, lecturas } = fakeSupabase({ v_margen_ventas: [], gastos: [] });
    const g = await cargarGananciaInicio(supabase);
    expect(lecturas["v_margen_ventas"]).toBe(1);
    expect(lecturas["gastos"]).toBe(1);
    expect(g).not.toBeNull();
    expect(g?.centavos).toBe(0);
    expect(g?.algunCostoCargado).toBe(false);
  });

  it("si falla cualquiera de las dos lecturas devuelve null (se muestra '—')", async () => {
    for (const tabla of ["v_margen_ventas", "gastos"]) {
      const { supabase } = fakeSupabase({}, [tabla]);
      expect(await cargarGananciaInicio(supabase)).toBeNull();
    }
  });
});

const STOCK: Fila[] = [
  { producto_id: "a", nombre: "A", presentacion_ml: 250, stock: 40, umbral_minimo: 10, bajo_umbral: false },
  { producto_id: "b", nombre: "B", presentacion_ml: 500, stock: 3, umbral_minimo: 8, bajo_umbral: true },
];
const BASE: Record<string, Fila[]> = {
  v_stock_actual: STOCK,
  v_stock_revendedor: [
    { producto_id: "a", en_poder: 7 },
    { producto_id: "a", en_poder: 1 },
    { producto_id: "b", en_poder: 2 },
  ],
  v_stock_insumos: [
    { insumo_id: "o", nombre: "Aceite de prueba", tipo: "materia_prima", unidad: "litro", stock: 30, umbral_minimo: 0, bajo_umbral: false },
    { insumo_id: "v", nombre: "Frasco vacío", tipo: "envase", unidad: "unidad", stock: 0, umbral_minimo: 5, bajo_umbral: true },
  ],
  recetas: [{ producto_id: "a", insumo_id: "o", cantidad: 0.25, insumos: { tipo: "materia_prima" } }],
  v_tanque_aceite: [],
  v_cuenta_ananja: [{ total_centavos: 90_000 }],
};

describe("cargarInicio — stock, insumos y aceite", () => {
  it("números de /stock, sin envases en los insumos, y v_stock_actual una sola vez", async () => {
    const { supabase, lecturas } = fakeSupabase(BASE);
    const datos = await cargarInicio(supabase);
    expect(datos.errorTareas).toBe(false);
    expect(datos.stock).toMatchObject({ deposito: 43, revendedoras: 10, total: 53 });
    expect(datos.stock?.filas.map((f) => [f.deposito, f.revendedoras, f.quedanPocas])).toEqual([
      [40, 8, false],
      [3, 2, true],
    ]);
    expect(datos.insumosBajos).toEqual([]);
    expect(datos.aceite).toEqual({ litros: 30, alcance: [{ presentacionMl: 250, unidades: 120 }] });
    expect(datos.cuentaTotalCentavos).toBe(90_000);
    expect(lecturas["v_stock_actual"]).toBe(1);
  });

  it("si fallan las tareas (no el stock), el stock se ve igual y se consulta una vez", async () => {
    const { supabase, lecturas } = fakeSupabase(BASE, ["v_saldo_lote"]);
    const datos = await cargarInicio(supabase);
    expect(datos.errorTareas).toBe(true);
    expect(datos.stock).toMatchObject({ deposito: 43, revendedoras: 10, total: 53 });
    expect(datos.insumosBajos).toBeNull();
    expect(datos.aceite).toBeNull();
    expect(datos.enManosCentavos).toBeNull();
    expect(lecturas["v_stock_actual"]).toBe(1);
  });

  it.each([
    ["v_stock_actual", (d: Awaited<ReturnType<typeof cargarInicio>>) => expect(d.stock).toBeNull()],
    ["v_stock_revendedor", (d) => expect(d.stock).toMatchObject({ deposito: 43, revendedoras: null, total: null })],
    ["recetas", (d) => expect(d.aceite).toBeNull()],
    ["v_tanque_aceite", (d) => expect(d.aceite).toBeNull()],
    ["v_stock_insumos", (d) => expect([d.insumosBajos, d.aceite]).toEqual([null, null])],
    ["v_cuenta_ananja", (d) => expect(d.cuentaTotalCentavos).toBeNull()],
    ["v_plata_en_manos", (d) => expect(d.enManosCentavos).toBeNull()],
    ["v_deuda_vendedor", (d) => expect(d.leDebenCentavos).toBeNull()],
    ["v_deuda_cliente", (d) => expect(d.leDebenCentavos).toBeNull()],
  ] as [string, (d: Awaited<ReturnType<typeof cargarInicio>>) => void][])(
    "si falla %s, ese dato es null (no 0)",
    async (tabla, comprobar) => {
      const { supabase } = fakeSupabase(BASE, [tabla]);
      comprobar(await cargarInicio(supabase));
    },
  );
});

describe("cargarInicio — cuenta destino del efectivo", () => {
  it("usa la cuenta marcada", async () => {
    const { supabase } = fakeSupabase({ cajas: [{ medio_pago: "banco" }] });
    expect((await cargarInicio(supabase)).medioDeposito).toBe("banco");
  });

  it("sin ninguna marcada cae en Mercado Pago", async () => {
    const { supabase } = fakeSupabase({});
    expect((await cargarInicio(supabase)).medioDeposito).toBe("mercado_pago");
  });

  it("si la lectura falla es null: no se preselecciona nada", async () => {
    const { supabase } = fakeSupabase({}, ["cajas"]);
    expect((await cargarInicio(supabase)).medioDeposito).toBeNull();
  });
});
