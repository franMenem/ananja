// El aviso de stock dice el número de lo que falta: del pedido o del depósito. Datos inventados.
import { describe, expect, it } from "vitest";

import { avisoStock, mensajeFaltaDegustacion, type ContextoAvisoStock } from "@/lib/dominio/aviso-stock";

const ctx: ContextoAvisoStock = {
  forma: "venta",
  items: [{ producto_id: "p1", lote_id: "l1", cantidad: 5 }],
  productos: [{ id: "p1", nombre: "Botella 500 ml" }],
  lotes: [{ loteId: "l1", productoId: "p1", fecha: "2020-08-03" }],
};
const lote = (detalle: unknown) => ({ message: "STOCK_LOTE_INSUFICIENTE", details: JSON.stringify(detalle) });
const total = (detalle: unknown) => ({ message: "STOCK_INSUFICIENTE", details: JSON.stringify(detalle) });
const DOS: ContextoAvisoStock["items"] = [
  { producto_id: "p1", lote_id: "l1", cantidad: 2 },
  { producto_id: "p1", lote_id: "l2", cantidad: 3 },
];

describe("avisoStock", () => {
  it("otro error no es de stock", () => {
    expect(avisoStock({ message: "MONTO_INVALIDO" }, ctx)).toBeNull();
  });

  it.each(["venta", "entrega"] as const)("%s, falta en un pedido: habla del pedido, no del depósito", (forma) => {
    const a = avisoStock(lote({ producto_id: "p1", lote_id: "l1", disponible: 3 }), { ...ctx, forma })!;
    expect(a.mensaje).toBe(
      "Del pedido del 3 ago 2020 quedan 3 de Botella 500 ml y estás sacando 5: faltan 2. ¿Querés guardarlo igual?",
    );
    expect(a.mensaje).not.toContain("queda en");
  });

  it("la cantidad es la de ese pedido, en singular si queda una", () => {
    const a = avisoStock(lote({ producto_id: "p1", lote_id: "l1", disponible: 1 }), { ...ctx, items: DOS })!;
    expect(a.mensaje).toContain("queda 1 de Botella 500 ml y estás sacando 2: falta 1.");
  });

  it("sin fecha conocida dice «De ese pedido»", () => {
    const a = avisoStock(lote({ producto_id: "p1", lote_id: "l1", disponible: 3 }), { ...ctx, lotes: [] })!;
    expect(a.mensaje).toMatch(/^De ese pedido quedan 3 /);
  });

  it.each([[{ producto_id: "p1", lote_id: "l1" }], [{}]])("pedido sin números (%j): no inventa «quedan 0»", (d) => {
    const nombre = "producto_id" in d ? "Botella 500 ml" : "ese producto";
    expect(avisoStock(lote(d), ctx)!.mensaje).toBe(`No alcanzan las botellas de ${nombre} en ese pedido.`);
  });

  it("total con un renglón: los textos de la venta y de la entrega", () => {
    const e = total({ producto: "Botella 500 ml", producto_id: "p1", disponible: 3 });
    expect(avisoStock(e, ctx)).toEqual({
      mensaje: "Quedan 3 unidades de Botella 500 ml y estás vendiendo 5. Si guardás igual, el depósito queda en -2.",
      disponible: 3,
    });
    expect(avisoStock(e, { ...ctx, forma: "entrega" })!.mensaje).toBe("Botella 500 ml: quedan 3 en el depósito.");
  });

  it.each(["venta", "entrega"] as const)("%s, total con varios renglones del producto: sin números", (forma) => {
    const e = total({ producto: "Botella 500 ml", producto_id: "p1", disponible: 1 });
    expect(avisoStock(e, { ...ctx, forma, items: DOS })).toEqual({
      mensaje: "No alcanzan las botellas de Botella 500 ml en el depósito.",
      disponible: null,
    });
  });

  it("total sin números", () => {
    expect(avisoStock({ message: "STOCK_INSUFICIENTE", details: "{roto" }, ctx)!.mensaje).toBe(
      "No alcanzan las botellas de ese producto en el depósito.",
    );
  });
});

describe("varias faltas (0103)", () => {
  const dosTamanios: ContextoAvisoStock = {
    ...ctx,
    items: [
      { producto_id: "p1", lote_id: "l1", cantidad: 5 },
      { producto_id: "p2", cantidad: 9 },
    ],
    productos: [...ctx.productos, { id: "p2", nombre: "Botella 1 L" }],
  };
  const falta = (faltantes: unknown[]) => lote({ producto_id: "p1", lote_id: "l1", disponible: 3, faltantes });
  const DEL_LOTE = { tipo: "lote", producto_id: "p1", producto: "Botella 500 ml", lote_id: "l1", disponible: 3 };
  const DEL_TOTAL = { tipo: "total", producto_id: "p2", producto: "Botella 1 L", lote_id: null, disponible: 4 };

  it("una línea por falta y una sola pregunta", () => {
    const a = avisoStock(falta([DEL_LOTE, DEL_TOTAL]), dosTamanios)!;
    expect(a.lineas).toEqual([
      "Del pedido del 3 ago 2020 quedan 3 de Botella 500 ml y estás sacando 5: faltan 2.",
      "Botella 1 L: quedan 4 en el depósito.",
    ]);
    expect(a.mensaje).toBe(`${a.lineas!.join(" ")} ¿Querés guardarlo igual?`);
    expect(a.disponible).toBeNull();
  });

  it("con varios renglones del tamaño, sin números", () => {
    const a = avisoStock(falta([DEL_LOTE, { ...DEL_LOTE, tipo: "total", lote_id: null }]), { ...ctx, items: DOS })!;
    expect(a.lineas![1]).toBe("Botella 500 ml: no alcanzan en el depósito.");
  });

  it("un renglón sin pedido del mismo tamaño deja la línea del pedido sin números", () => {
    const items = [...ctx.items, { producto_id: "p1", cantidad: 1 }];
    const a = avisoStock(falta([DEL_LOTE, DEL_TOTAL]), { ...dosTamanios, items: [...items, dosTamanios.items[1]] })!;
    expect(a.lineas![0]).toBe("Del pedido del 3 ago 2020 no alcanzan las botellas de Botella 500 ml.");
  });

  it("con una sola falta en la lista, el texto de siempre", () => {
    expect(avisoStock(falta([DEL_LOTE]), ctx)!.lineas).toBeUndefined();
  });
});

describe("stock ya negativo: se dice el número real", () => {
  it("venta: nada de «quedan 0»", () => {
    const e = total({ producto: "Botella 500 ml", producto_id: "p1", disponible: -3 });
    expect(avisoStock(e, ctx)).toEqual({
      mensaje: "Hay -3 de Botella 500 ml en el depósito y estás vendiendo 5. Si guardás igual, el depósito queda en -8.",
      disponible: -3,
    });
    expect(avisoStock(e, { ...ctx, forma: "entrega" })!.mensaje).toBe("Botella 500 ml: hay -3 en el depósito.");
  });

  it("pedido", () => {
    expect(avisoStock(lote({ producto_id: "p1", lote_id: "l1", disponible: -3 }), ctx)!.mensaje).toBe(
      "Del pedido del 3 ago 2020 hay -3 de Botella 500 ml y estás sacando 5. ¿Querés guardarlo igual?",
    );
  });
});

describe("degustación", () => {
  it("dice tamaño y pedido", () => {
    expect(mensajeFaltaDegustacion(lote({ producto_id: "p1", lote_id: "l1" }), ctx)).toBe(
      "No alcanzan las botellas de Botella 500 ml en el pedido del 3 ago 2020 para la degustación.",
    );
    expect(mensajeFaltaDegustacion(total({ producto_id: "p1" }), ctx)).toBe(
      "No alcanzan las botellas de Botella 500 ml en el depósito para la degustación.",
    );
    expect(mensajeFaltaDegustacion({ message: "FERIA_CERRADA" }, ctx)).toBeNull();
  });
});
