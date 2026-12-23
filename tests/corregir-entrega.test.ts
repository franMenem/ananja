import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ERRORES_RPC_COMUNES } from "@/lib/dominio/errores-rpc";

import {
  accionesDeEntrega,
  armarPedidoCorreccion,
  lotesReleidos,
  renglonesIniciales,
  resumenDeposito,
  revisarCorreccion,
  textoBotellas,
  textoErrorEntrega,
  ventasPorItem,
  type ItemACorregir,
  type LoteCorreccion,
} from "@/lib/dominio/corregir-entrega";
import { armarEntregasBorradas } from "@/lib/dominio/entregas-borradas";
import { entregasComoMovimientos } from "@/lib/dominio/movimientos-revendedor";

const contexto = { accion: "corregir", tipo: "entrega", hoy: "2026-10-20" } as const;

describe("ventasPorItem", () => {
  it("suma por ítem, separa las de feria y se queda con la primera fecha", () => {
    const mapa = ventasPorItem([
      { entrega_item_id: "a", cantidad: 2, fecha: "2026-10-05" },
      { entrega_item_id: "a", cantidad: 1, fecha: "2026-10-02", feria_id: "f" },
      { entrega_item_id: null, cantidad: 9, fecha: "2026-01-01" },
    ]);
    expect([...mapa]).toEqual([["a", { vendidas: 3, enFeria: 1, primeraFecha: "2026-10-02" }]]);
  });
  it("las ventas quedan en los ítems del movimiento; sin ventas leídas no se sabe", () => {
    const entregas = [{ id: "e", fecha: "2026-10-01", created_at: "x", tipo: "entrega" }];
    const items = [
      { id: "a", entrega_id: "e", producto_id: "p", cantidad: 6, lote_id: null, costo_ananja_unitario_centavos: null, costo_lote_unitario_centavos: null },
    ];
    expect(entregasComoMovimientos(entregas, items, new Map(), new Map())[0].items[0].vendidas).toBe(0);
    expect(entregasComoMovimientos(entregas, items)[0].items[0].vendidas).toBeUndefined();
  });
});

describe("accionesDeEntrega", () => {
  it("sin ítems no habilita nada", () => {
    for (const items of [null, []]) {
      expect(accionesDeEntrega({ tipo: "entrega", automatica: false, items })).toMatchObject({ corregir: false, eliminar: false });
    }
  });
});

describe("textoBotellas", () => {
  it("lista, o total si falta un nombre", () => {
    expect(textoBotellas([{ cantidad: 3, nombre: "Botella 500 ml" }])).toBe("3 × Botella 500 ml");
    expect(textoBotellas([{ cantidad: 1, nombre: null }])).toBe("1 botella");
  });
});

describe("textoErrorEntrega", () => {
  const texto = (message: string, details?: unknown) => textoErrorEntrega({ message, details }, contexto);

  it("usa el detail cuando vino", () => {
    expect(texto("ENTREGA_CON_VENTAS", '{"cantidad":2,"producto":"Botella 500 ml","producto_id":"p"}')).toContain(
      "se vendieron 2 botellas",
    );
    expect(texto("CANTIDAD_MENOR_A_VENDIDA", '{"item_id":"i","cantidad":2}')).toContain("Ya vendió 2");
    expect(texto("DEPOSITO_SIN_BOTELLAS", '{"disponible":1,"lote_id":null}')).toContain("(queda 1).");
    expect(texto("ENTREGA_CON_DEVOLUCIONES", '{"origen":"manual"}')).toContain("Eliminá primero la devolución.");
    expect(texto("ENTREGA_CON_DEVOLUCIONES", '{"origen":"feria"}')).toContain("al cerrar una feria");
    expect(texto("ENTREGA_CON_DEVOLUCIONES", '{"origen":"automatica"}')).toContain("agarra directo");
    expect(texto("DEPOSITO_SIN_BOTELLAS", '{"disponible":1}')).toContain("(queda 1 de ese pedido)");
    expect(texto("STOCK_LOTE_INSUFICIENTE", '{"disponible":4}')).toBe("De ese pedido quedan 4 en el depósito.");
    expect(texto("STOCK_INSUFICIENTE", '{"disponible":2,"producto":"Botella 500 ml"}')).toBe(
      "En el depósito quedan 2 de Botella 500 ml.",
    );
    expect(texto("CANTIDAD_MENOR_A_COMPROMETIDA", '{"minimo":5}')).toContain("en menos de 5");
    expect(texto("FECHA_POSTERIOR_A_VENTA", '{"fecha":"2026-10-02"}')).toContain("venta del 2 oct");
  });

  const CODIGOS = [
    "NO_AUTORIZADO", "ENTREGA_NO_ENCONTRADA", "ENTREGA_AUTOMATICA", "DEVOLUCION_DE_FERIA", "FERIA_CERRADA",
    "PARTICIPACION_CERRADA", "ENTREGA_CON_VENTAS_DE_FERIA", "ENTREGA_CON_VENTAS", "ENTREGA_CON_DEVOLUCIONES",
    "DEPOSITO_SIN_BOTELLAS", "SOLO_ENTREGAS", "ENTREGA_CAMBIO", "ITEM_DESCONOCIDO", "ITEM_DUPLICADO",
    "ITEM_CON_VENTAS", "LOTE_INVALIDO", "ENTREGA_INCONSISTENTE", "REVENDEDOR_INVALIDO", "COSTO_FALTANTE",
    "STOCK_LOTE_INSUFICIENTE", "STOCK_INSUFICIENTE", "CANTIDAD_MENOR_A_VENDIDA", "CANTIDAD_MENOR_A_COMPROMETIDA",
    "FECHA_POSTERIOR_A_VENTA", "FECHA_INVALIDA", "FECHA_FUTURA", "SIN_ITEMS",
  ];
  it("son los mismos que levanta la migración, ni uno más ni uno menos", () => {
    const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), "utf8");
    const sql = leer("supabase/migrations/0096_entregas_eliminar_corregir.sql");
    const deLaBase = [
      ...sql.matchAll(/raise exception '([A-Z_]+)'/g),
      // Los dos que se eligen en una variable antes del `raise`.
      ...sql.matchAll(/(?:then|else) '(ITEM_CON_VENTAS|CANTIDAD_MENOR_A_VENDIDA)'/g),
    ].map((m) => m[1]);
    const ts = leer("lib/dominio/corregir-entrega.ts");
    const fijos = ts.slice(ts.indexOf("const FIJOS"), ts.indexOf("export interface ContextoError"));
    const deLaPantalla = [
      ...Object.keys(ERRORES_RPC_COMUNES),
      ...[...fijos.matchAll(/^  ([A-Z_]+):/gm)].map((m) => m[1]),
      ...[...ts.matchAll(/case "([A-Z_]+)"/g)].map((m) => m[1]),
    ];
    const unicos = (lista: string[]) => [...new Set(lista)].sort();
    expect(unicos(deLaBase)).toEqual(unicos(CODIGOS));
    expect(unicos(deLaPantalla)).toEqual(unicos(CODIGOS));
  });

  it.each(CODIGOS)("%s con detail ausente o con otra forma da un texto sano", (codigo) => {
    for (const details of [undefined, null, "", "no es json", "[1]", "3", '{"cantidad":"x","fecha":7,"origen":"toString"}', {}]) {
      const t = texto(codigo, details);
      expect(t).not.toMatch(/undefined|null|NaN|\[object|function/);
      expect(t).not.toBe("No se pudo guardar. Probá de nuevo.");
    }
  });

  it("código desconocido y sin conexión", () => {
    expect(texto("OTRA_COSA")).toBe("No se pudo guardar. Probá de nuevo.");
    expect(textoErrorEntrega({ message: "toString" }, { ...contexto, accion: "eliminar" })).toBe("No se pudo eliminar. Probá de nuevo.");
    expect(texto("TypeError: Failed to fetch")).toContain("No sabemos si se hizo.");
  });
});

const item = (over: Partial<ItemACorregir> = {}): ItemACorregir => ({
  id: "a", productoId: "p", loteId: "L1", cantidad: 6, costoCentavos: 100, vendidas: 0, ...over,
});
const lotes: LoteCorreccion[] = [
  { loteId: "L1", productoId: "p", fecha: "2026-09-01", quedan: 2, costoAnanjaCentavos: 100 },
  { loteId: "L2", productoId: "p", fecha: "2026-09-05", quedan: 9, costoAnanjaCentavos: null },
];
const revisar = (items: ItemACorregir[], cambios: Record<string, unknown>[] = [], extra: Partial<Parameters<typeof revisarCorreccion>[0]> = {}) =>
  revisarCorreccion({
    items,
    renglones: renglonesIniciales(items).map((r, i) => ({ ...r, ...cambios[i] })),
    lotes,
    fecha: "2026-10-01",
    fechaOriginal: "2026-10-01",
    primeraVenta: null,
    hoy: "2026-10-20",
    ...extra,
  });

describe("revisarCorreccion", () => {
  it("sin cambios no deja guardar", () => {
    expect(revisar([item()])).toMatchObject({ hayCambios: false, puedeGuardar: false });
  });
  it("subir y bajar", () => {
    expect(revisar([item()], [{ cantidad: 8 }])).toMatchObject({ salen: 2, vuelven: 0, puedeGuardar: true });
    expect(revisar([item()], [{ cantidad: 9 }]).errores.get("a")).toBe("De ese pedido quedan 2 en el depósito.");
    const baja = revisar([item()], [{ cantidad: 1 }]);
    expect(baja).toMatchObject({ vuelven: 5, puedeGuardar: true });
    expect(resumenDeposito(baja)).toEqual(["Vuelven al depósito 5"]);
  });
  it("no baja de lo vendido; pedido sin costos; sin pedido elegido", () => {
    expect(revisar([item({ vendidas: 4 })], [{ cantidad: 3 }]).puedeGuardar).toBe(false);
    expect(revisar([item()], [{ loteId: "L2" }]).errores.get("a")).toBe("Ese pedido todavía no tiene los costos.");
    expect(revisar([item()], [{ loteId: null }]).errores.get("a")).toBe("Elegí el pedido.");
  });
  it("dos renglones iguales y ninguno", () => {
    const dos = [item(), item({ id: "b", loteId: "L2" })];
    expect(revisar(dos, [{}, { loteId: "L1" }]).puedeGuardar).toBe(false);
    expect(revisar(dos, [{ quitado: true }, { quitado: true }]).errorGeneral).toBe("Tiene que quedar al menos un renglón.");
  });
  it("fecha posterior a la primera venta", () => {
    const r = revisar([item()], [], { fecha: "2026-10-05", primeraVenta: "2026-10-03" });
    expect(r.errorFecha).toBe("Hay una venta del 3 oct: la entrega no puede ser posterior.");
    // Adelantarla se permite, aunque siga después de la venta.
    expect(revisar([item()], [], { fecha: "2026-09-20", primeraVenta: "2026-09-10" }).errorFecha).toBeNull();
  });
  it("antes de 2020 no, salvo que la fecha no cambie", () => {
    for (const fecha of ["2019-12-31", "0202-05-01", "20226-10-01"]) {
      expect(revisar([item()], [], { fecha }).errorFecha).toBe("Revisá la fecha.");
    }
    expect(revisar([item()], [], { fecha: "2020-01-01" }).errorFecha).toBeNull();
    const vieja = revisar([item()], [{ cantidad: 7 }], { fecha: "2019-05-05", fechaOriginal: "2019-05-05" });
    expect(vieja).toMatchObject({ errorFecha: null, puedeGuardar: true });
  });
  it("arma el pedido con lo que queda y lo que vio", () => {
    const items = [item(), item({ id: "b", loteId: null })];
    const renglones = renglonesIniciales(items);
    renglones[0].quitado = true;
    expect(armarPedidoCorreccion({ entregaId: "e", fecha: "2026-10-02", fechaOriginal: "2026-10-01", items, renglones })).toEqual({
      p_entrega_id: "e",
      p_fecha: "2026-10-02",
      p_items: [{ item_id: "b", producto_id: "p", lote_id: null, cantidad: 6 }],
      p_antes: {
        fecha: "2026-10-01",
        items: [
          { item_id: "a", producto_id: "p", lote_id: "L1", cantidad: 6 },
          { item_id: "b", producto_id: "p", lote_id: null, cantidad: 6 },
        ],
      },
    });
  });
});

describe("armarEntregasBorradas", () => {
  const nombres = {
    nombrePorProducto: new Map([["p", "Botella 500 ml"]]),
    nombrePorVendedor: new Map([["a", "Admin 1"]]),
    hoy: "2026-10-20",
  };
  const foto = {
    id: "f", accion: "eliminada", tipo: "entrega", fecha: "2026-10-01", fecha_despues: null,
    items: [{ producto_id: "p", cantidad: 3 }], items_despues: null, borrada_por: "a", borrada_at: "2026-10-02T15:00:00Z",
  };
  it("eliminada y corregida", () => {
    const [e, c] = armarEntregasBorradas(
      [foto, { ...foto, id: "g", accion: "corregida", items_despues: [{ producto_id: "p", cantidad: 2 }], fecha_despues: "2026-10-03" }],
      nombres,
    );
    expect(e.titulo).toBe("1 oct · Entrega · 3 × Botella 500 ml");
    expect(e.detalle).toMatch(/^Eliminada por Admin 1 el /);
    expect(c.detalle).toContain("3 → 2 botellas, fecha 1 oct → 3 oct");
  });
  it("un cambio de precio dice cuánto se le cobraba y cuánto ahora", () => {
    const item = { item_id: "i", producto_id: "p", lote_id: "L", cantidad: 3, costo_ananja_unitario_centavos: 540000 };
    const [v] = armarEntregasBorradas(
      [{ ...foto, accion: "corregida", items: [item], items_despues: [{ ...item, costo_ananja_unitario_centavos: 600000 }] }],
      nombres,
    );
    expect(v.detalle.replace(/\s/g, " ")).toContain(": le cobrás $ 5.400,00 → $ 6.000,00");
  });
  it("una foto que no se entiende se muestra sin detalle", () => {
    const [v] = armarEntregasBorradas([{ ...foto, accion: "corregida", items: {}, borrada_por: null }], nombres);
    expect(v.titulo).toBe("1 oct · Entrega");
    expect(v.detalle).not.toContain("undefined");
  });
});

describe("lotesReleidos", () => {
  const previos: LoteCorreccion[] = [
    { loteId: "L1", productoId: "p", fecha: "2026-09-01", quedan: 5, costoAnanjaCentavos: 100 },
    { loteId: "L2", productoId: "p", fecha: "2026-09-05", quedan: 9, costoAnanjaCentavos: 200 },
  ];

  it("manda lo leído y un pedido que ya no viene queda sin botellas, no desaparece", () => {
    const nuevos = lotesReleidos(previos, [{ ...previos[1], quedan: 3 }]);
    expect(nuevos).toEqual([
      { ...previos[1], quedan: 3 },
      { ...previos[0], quedan: 0 },
    ]);
  });

  it("así la revisión marca el renglón que pedía de ese pedido", () => {
    const items: ItemACorregir[] = [
      { id: "a", productoId: "p", loteId: "L1", cantidad: 2, costoCentavos: 100, vendidas: 0 },
    ];
    const renglones = [{ ...renglonesIniciales(items)[0], cantidad: 4 }];
    const revisar = (lotes: LoteCorreccion[]) =>
      revisarCorreccion({
        items,
        renglones,
        lotes,
        fecha: "2026-10-01",
        fechaOriginal: "2026-10-01",
        primeraVenta: null,
        hoy: "2026-10-20",
      }).errores.get("a");
    expect(revisar(previos)).toBeUndefined();
    expect(revisar(lotesReleidos(previos, []))).toBe("De ese pedido quedan 0 en el depósito.");
  });
});
