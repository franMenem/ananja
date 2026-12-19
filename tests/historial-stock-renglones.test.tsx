import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/stock/eliminar-movimiento-stock-accion", () => ({
  EliminarMovimientoStockAccion: () => <button>ELIMINAR-STOCK</button>,
}));
vi.mock("@/components/stock/eliminar-ajuste-insumo-accion", () => ({
  EliminarAjusteInsumoAccion: () => <button>ELIMINAR-AJUSTE</button>,
}));

import { fraseMovimientoStock, HistorialMovimientosStock } from "@/components/stock/historial-movimientos-stock";
import { fraseMovimientoInsumo, HistorialInsumo } from "@/components/stock/insumos/historial-insumo";

const base = {
  id: "m1",
  cantidad: 6,
  created_at: "2026-11-03T15:30:00Z",
  nota: null,
  motivo: null,
  comprobante_id: null,
  entrega_id: null,
  lote_id: null,
  fecha_lote: null,
  productos: { nombre: "Botella 500 ml", presentacion_ml: 500 },
  vendedores: { nombre: "Fran" },
};

describe("historial de stock en renglones", () => {
  it("la frase muestra el motivo", () => {
    expect(fraseMovimientoStock({ tipo: "ingreso", motivo: null, conVenta: false, producto: "Botella 500 ml" })).toBe(
      "Ingreso · Botella 500 ml",
    );
    expect(fraseMovimientoStock({ tipo: "egreso", motivo: "degustacion", conVenta: false, producto: "Botella 500 ml" })).toBe(
      "Egreso · Degustación · Botella 500 ml",
    );
  });

  it("egreso manual: cantidad con signo, link al lote en el detalle y botón eliminar", () => {
    const html = renderToStaticMarkup(
      <HistorialMovimientosStock
        movimientos={[{ ...base, tipo: "egreso", motivo: "rotura", lote_id: "l1", fecha_lote: "2026-10-01", nota: "se cayó" }]}
      />,
    );
    expect(html).toContain("−6");
    expect(html).toContain("Egreso · Rotura · Botella 500 ml");
    expect(html).toContain("/stock/lotes/l1");
    expect(html).toContain("se cayó");
    expect(html).toContain("ELIMINAR-STOCK");
    expect(html).toContain("<details");
  });

  it("egreso de una venta: link al comprobante y sin botón eliminar; ingreso tampoco se borra", () => {
    const html = renderToStaticMarkup(
      <HistorialMovimientosStock
        movimientos={[
          { ...base, id: "a", tipo: "egreso", comprobante_id: "c1" },
          { ...base, id: "b", tipo: "ingreso" },
        ]}
      />,
    );
    expect(html).toContain("/comprobantes/c1");
    expect(html).toContain("+6");
    expect(html).not.toContain("ELIMINAR-STOCK");
  });

  it("insumos: origen, cantidad con signo y eliminar solo en ajustes", () => {
    expect(fraseMovimientoInsumo({ gasto_id: "g", lote_id: null })).toBe("Compra");
    expect(fraseMovimientoInsumo({ gasto_id: null, lote_id: "l" })).toBe("Consumo de pedido");
    const mov = {
      id: "i1",
      tipo: "ingreso",
      cantidad: 3,
      created_at: "2026-11-03T15:30:00Z",
      nota: null,
      gasto_id: null,
      lote_id: null,
      vendedores: { nombre: "Fran" },
    };
    const html = renderToStaticMarkup(
      <HistorialInsumo
        movimientos={[mov, { ...mov, id: "i2", gasto_id: "g1" }] as never}
        unidad="litro"
        nombreInsumo="Aceite"
      />,
    );
    expect(html).toContain("Ajuste");
    expect(html).toContain("/gastos/g1");
    expect(html.match(/ELIMINAR-AJUSTE/g)).toHaveLength(1);
  });
});
