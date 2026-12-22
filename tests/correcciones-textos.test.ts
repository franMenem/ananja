// Textos de aviso y error: sin negativos, en singular y sin culpar a la
// conexión cuando la base contestó. Datos inventados.
import { describe, expect, it } from "vitest";

import { avisoStock } from "@/lib/dominio/aviso-stock";
import { traducirErrorCarga } from "@/lib/dominio/carga-revendedor";
import { avisoStockEgreso } from "@/lib/dominio/egreso-manual";

const textos = { nombres: {}, formatFecha: (f: string) => f };
const lote = { loteId: "l1", fecha: "2020-01-05" };

describe("carga: error desconocido", () => {
  it("con código de la base no habla de conexión", () => {
    expect(traducirErrorCarga("algo_nuevo", null, textos, "XX000").mensaje).toBe("No se pudo guardar. Probá de nuevo.");
  });

  it("sin código sigue avisando de la conexión", () => {
    expect(traducirErrorCarga("TypeError: Failed to fetch", null, textos, "").mensaje).toContain("Revisá la conexión");
  });
});

describe("egreso: el disponible de un pedido no baja de cero", () => {
  it("un solo pedido", () => {
    const mensaje = avisoStockEgreso(
      { message: "STOCK_LOTE_INSUFICIENTE", details: JSON.stringify({ disponible: -4, lote_id: "l1" }) },
      { producto: "Botella", cantidad: 1, lotes: [lote] as never },
    );
    expect(mensaje).toContain("quedan 0.");
  });

  it("varios pedidos", () => {
    const faltantes = [
      { lote_id: "l1", disponible: -4 },
      { lote_id: "l2", disponible: 1 },
    ];
    const mensaje = avisoStockEgreso(
      { message: "STOCK_LOTE_INSUFICIENTE", details: JSON.stringify({ disponible: -4, faltantes }) },
      { producto: "Botella", cantidad: 1, lotes: [lote, { loteId: "l2", fecha: "2020-02-05" }] as never },
    );
    expect(mensaje).toContain("quedan 0");
    expect(mensaje).not.toContain("-4");
  });
});

describe("singular", () => {
  it("venta: «Queda 1 unidad»", () => {
    const mensaje = avisoStock(
      { message: "STOCK_INSUFICIENTE", details: JSON.stringify({ producto: "Botella", producto_id: "p1", disponible: 1 }) },
      {
        forma: "venta",
        items: [{ producto_id: "p1", cantidad: 3 }],
        productos: [{ id: "p1", nombre: "Botella" }],
        lotes: [],
      },
    )?.mensaje;
    expect(mensaje).toMatch(/^Queda 1 unidad de Botella y/);
  });
});

describe("carga: cuántas quedan", () => {
  const conStock = (codigo: string, disponible: number) =>
    traducirErrorCarga(codigo, JSON.stringify({ detalle: JSON.stringify({ disponible }) }), textos, "P0001").mensaje;

  it("singular y sin negativos", () => {
    expect(conStock("entrega:STOCK_INSUFICIENTE", 1)).toContain("Queda 1.");
    expect(conStock("entrega:STOCK_INSUFICIENTE", -3)).toContain("Quedan 0.");
    expect(conStock("entrega:DEPOSITO_INSUFICIENTE", 1)).toContain("Hay 1 disponible para vender.");
    expect(conStock("ventas:DEPOSITO_INSUFICIENTE", -3)).toContain("Hay 0 disponibles para vender.");
  });
});
