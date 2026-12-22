import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { cargarBotellasAdeudadas, datosParaTablaPorLote, leerDatosBotellas } from "@/lib/data/botellas-adeudadas";
import { tablaPorLote, type VentaConLoteYFecha } from "@/lib/dominio/botellas-por-lote";
import type { EnManosFila } from "@/lib/dominio/lote-en-manos";
import type { Database } from "@/lib/types";

const HOY = "2026-12-18";
const personas = [
  { id: "ana", nombre: "Ana" },
  { id: "bruno", nombre: "Bruno" },
];
const lotes = [
  { id: "L1", fecha: "2026-09-01" },
  { id: "L2", fecha: "2026-10-01" },
  { id: "L3", fecha: "2026-11-01" },
  { id: "L4", fecha: "2026-12-01" },
];
const mano = (vendedorId: string, loteId: string | null, enPoder: number): EnManosFila => ({
  vendedorId,
  loteId,
  productoId: "p500",
  enPoder,
});
const vta = (vendedorId: string, loteId: string | null, cantidad: number, fecha: string): VentaConLoteYFecha => ({
  vendedorId,
  loteId,
  cantidad,
  fecha,
});

describe("tablaPorLote", () => {
  it("muestra los 3 lotes más nuevos y manda el 4.º a Anteriores", () => {
    const t = tablaPorLote(
      personas,
      [mano("ana", "L1", 1), mano("ana", "L2", 2), mano("ana", "L3", 3), mano("ana", "L4", 4)],
      [],
      lotes,
      HOY,
    );
    expect(t.lotes.map((l) => l.id)).toEqual(["L4", "L3", "L2"]);
    const ana = t.filas[0];
    expect(ana.celdas.map((c) => c.quedan)).toEqual([4, 3, 2]);
    expect(ana.anteriores.quedan).toBe(1);
    expect(ana.total.quedan).toBe(10);
  });

  it("separa este mes de todo y manda las ventas sin lote a Anteriores", () => {
    const t = tablaPorLote(
      personas,
      [mano("ana", "L4", 1)],
      [vta("ana", "L4", 3, "2026-12-02"), vta("ana", "L4", 2, "2026-11-30"), vta("ana", null, 5, "2026-12-10")],
      lotes,
      HOY,
    );
    const ana = t.filas[0];
    expect(ana.celdas[0]).toEqual({ vendidasMes: 3, vendidasTodo: 5, quedan: 1 });
    expect(ana.anteriores).toEqual({ vendidasMes: 5, vendidasTodo: 5, quedan: 0 });
    expect(ana.total).toEqual({ vendidasMes: 8, vendidasTodo: 10, quedan: 1 });
  });

  it("un lote sin stock vendido este mes sigue activo; vendido otro mes vuelve a Anteriores", () => {
    const t = tablaPorLote(
      personas,
      [mano("ana", "L4", 2)],
      [vta("ana", "L3", 4, "2026-12-05"), vta("ana", "L2", 6, "2026-11-05")],
      lotes,
      HOY,
    );
    expect(t.lotes.map((l) => l.id)).toEqual(["L4", "L3"]);
    expect(t.filas[0].anteriores.vendidasTodo).toBe(6);
  });

  it("con empate de fecha ordena por id y sin lotes activos solo hay Anteriores", () => {
    const empate = tablaPorLote(
      personas,
      [mano("ana", "b", 1), mano("ana", "a", 1)],
      [],
      [
        { id: "a", fecha: "2026-10-01" },
        { id: "b", fecha: "2026-10-01" },
      ],
      HOY,
    );
    expect(empate.lotes.map((l) => l.id)).toEqual(["a", "b"]);

    const sin = tablaPorLote(personas, [], [vta("ana", "L1", 2, "2026-10-02")], lotes, HOY);
    expect(sin.lotes).toEqual([]);
    expect(sin.filas[0].anteriores.vendidasTodo).toBe(2);
    expect(sin.totales.total.vendidasTodo).toBe(2);
  });

  it("deja afuera las filas en cero y a quienes no están en la lista, y suma los totales", () => {
    const t = tablaPorLote(
      personas,
      [mano("ana", "L4", 2), mano("otra", "L1", 50)],
      [vta("bruno", "L4", 3, "2026-12-01"), vta("otra", "L4", 9, "2026-12-01")],
      lotes,
      HOY,
    );
    expect(t.filas.map((f) => f.personaId)).toEqual(["ana", "bruno"]);
    expect(t.lotes.map((l) => l.id)).toEqual(["L4"]);
    expect(t.totales.celdas[0]).toEqual({ vendidasMes: 3, vendidasTodo: 3, quedan: 2 });
    expect(t.totales.total).toEqual({ vendidasMes: 3, vendidasTodo: 3, quedan: 2 });

    const vacia = tablaPorLote([{ id: "carla", nombre: "Carla" }], [], [], lotes, HOY);
    expect(vacia.filas).toEqual([]);
  });

  it("un lote sin fecha conocida se ordena como el más viejo", () => {
    const t = tablaPorLote(personas, [mano("ana", "X", 1), mano("ana", "L1", 1)], [], lotes, HOY);
    expect(t.lotes).toEqual([
      { id: "L1", fecha: "2026-09-01" },
      { id: "X", fecha: null },
    ]);
  });
});

type Fila = Record<string, unknown>;

/** Supabase de mentira con `eq` / `in` / `order` / `range` y la función de costos. */
function fakeSupabase(tablas: Record<string, Fila[]>) {
  const from = (tabla: string) => {
    let filas = [...(tablas[tabla] ?? [])];
    let desde = 0;
    let hasta = Infinity;
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (col: string, v: unknown) => ((filas = filas.filter((f) => f[col] === v)), b),
      in: (col: string, vs: unknown[]) => ((filas = filas.filter((f) => vs.includes(f[col]))), b),
      order: () => b,
      range: (d: number, h: number) => ((desde = d), (hasta = h), b),
      then: (res: (v: unknown) => unknown) =>
        Promise.resolve({ data: filas.slice(desde, hasta + 1), error: null }).then(res),
    };
    return b;
  };
  const rpc = () => ({
    in: async () => ({ data: [], error: null }),
  });
  return { from, rpc } as unknown as SupabaseClient<Database>;
}

const TABLAS: Record<string, Fila[]> = {
  productos: [{ id: "p500", nombre: "Botella 500 ml", presentacion_ml: 500, activo: true, orden: 1 }],
  vendedores: [
    { id: "ana", nombre: "Ana", rol: "revendedor" },
    { id: "coord", nombre: "Coord", rol: "coordinador" },
  ],
  lotes_produccion: lotes,
  entregas_revendedor: [
    { id: "e1", vendedor_id: "ana", tipo: "entrega", fecha: "2026-11-02", created_at: "2026-11-02T10:00:00Z" },
    { id: "e2", vendedor_id: "ana", tipo: "entrega", fecha: "2026-12-02", created_at: "2026-12-02T10:00:00Z" },
    { id: "e3", vendedor_id: "coord", tipo: "entrega", fecha: "2026-12-03", created_at: "2026-12-03T10:00:00Z" },
  ],
  entrega_items: [
    { id: "i1", entrega_id: "e1", producto_id: "p500", lote_id: "L3", cantidad: 10, costo_ananja_unitario_centavos: 800000, precio_sugerido_centavos: 1000000 },
    { id: "i2", entrega_id: "e2", producto_id: "p500", lote_id: "L4", cantidad: 10, costo_ananja_unitario_centavos: 850000, precio_sugerido_centavos: 1000000 },
    { id: "i3", entrega_id: "e3", producto_id: "p500", lote_id: "L4", cantidad: 5, costo_ananja_unitario_centavos: 850000, precio_sugerido_centavos: 1000000 },
  ],
  ventas_revendedor: [
    { id: "v1", vendedor_id: "ana", producto_id: "p500", cantidad: 4, precio_costo_centavos: 800000, lote_id: "L3", entrega_item_id: "i1", fecha: "2026-11-10", created_at: "2026-11-10T10:00:00Z" },
    { id: "v2", vendedor_id: "ana", producto_id: "p500", cantidad: 2, precio_costo_centavos: 800000, lote_id: null, entrega_item_id: "i1", fecha: "2026-12-05", created_at: "2026-12-05T10:00:00Z" },
    { id: "v3", vendedor_id: "coord", producto_id: "p500", cantidad: 1, precio_costo_centavos: 850000, lote_id: "L4", entrega_item_id: "i3", fecha: "2026-12-06", created_at: "2026-12-06T10:00:00Z" },
  ],
  rendiciones: [{ id: "r1", vendedor_id: "ana", tenedor_id: null, monto_centavos: 1000000, via: "directo_cuenta", created_at: "2026-12-07T10:00:00Z" }],
  depositos_cuenta: [],
  v_plata_en_manos: [],
  v_rendiciones_ananja: [],
};

describe("cargarBotellasAdeudadas con lectura compartida", () => {
  it("da el mismo resultado que leyendo sola", async () => {
    const supabase = fakeSupabase(TABLAS);
    const sola = await cargarBotellasAdeudadas(supabase, { tipo: "todo" });
    const compartida = await leerDatosBotellas(supabase, { tipo: "todo" });
    expect(await cargarBotellasAdeudadas(supabase, { tipo: "todo" }, compartida)).toEqual(sola);
    expect(await cargarBotellasAdeudadas(supabase, { tipo: "todo" }, Promise.resolve(compartida))).toEqual(sola);
    expect(sola.total).toBeGreaterThan(0);
  });

  it("una lectura de otro alcance no sirve", async () => {
    const supabase = fakeSupabase(TABLAS);
    const compartida = await leerDatosBotellas(supabase, { tipo: "todo" });
    await expect(
      cargarBotellasAdeudadas(supabase, { tipo: "revendedora", vendedorId: "ana" }, compartida),
    ).rejects.toThrow();
  });

  it("una lectura del mismo alcance sirve, y pide 'automatica' en las entregas", async () => {
    const supabase = fakeSupabase(TABLAS);
    const pedidas: string[] = [];
    const from = supabase.from.bind(supabase) as unknown as (t: string) => { select: (c: string) => unknown };
    const espia = {
      ...supabase,
      from: (tabla: string) => {
        const b = from(tabla);
        if (tabla === "entregas_revendedor") b.select = (columnas: string) => (pedidas.push(columnas), b);
        return b;
      },
    } as unknown as SupabaseClient<Database>;
    const alcance = { tipo: "revendedora", vendedorId: "ana" } as const;
    const compartida = await leerDatosBotellas(espia, alcance);
    expect(await cargarBotellasAdeudadas(supabase, alcance, compartida)).toEqual(
      await cargarBotellasAdeudadas(supabase, alcance),
    );
    expect(pedidas.join()).toContain("automatica");
  });

  it("datosParaTablaPorLote resuelve el lote de la venta (lote_id ?? ítem) y arma la tabla", async () => {
    const supabase = fakeSupabase(TABLAS);
    const d = datosParaTablaPorLote(await leerDatosBotellas(supabase, { tipo: "todo" }));
    expect(d.ventas.find((v) => v.cantidad === 2)?.loteId).toBe("L3");
    const t = tablaPorLote(
      [
        { id: "ana", nombre: "Ana" },
        { id: "coord", nombre: "Coord" },
      ],
      d.enManos,
      d.ventas,
      d.lotes,
      HOY,
    );
    expect(t.lotes.map((l) => l.id)).toEqual(["L4", "L3"]);
    const ana = t.filas.find((f) => f.personaId === "ana")!;
    expect(ana.celdas[1]).toEqual({ vendidasMes: 2, vendidasTodo: 6, quedan: 4 });
    expect(ana.celdas[0]).toEqual({ vendidasMes: 0, vendidasTodo: 0, quedan: 10 });
  });
});
