// El aviso de stock dice el número de lo que falta: del pedido o del depósito. Datos inventados.
import { describe, expect, it } from "vitest";

import { avisoStock, type ContextoAvisoStock } from "@/lib/dominio/aviso-stock";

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
