import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/stock/eliminar-ajuste-insumo-accion", () => ({
  EliminarAjusteInsumoAccion: () => <button>ELIMINAR-AJUSTE</button>,
}));

import { fraseMovimientoInsumo } from "@/components/stock/insumos/historial-insumo";
import { TablaHistorialInsumo } from "@/components/stock/insumos/tabla-historial-insumo";
import { historialConSaldo } from "@/lib/dominio/insumos";

describe("historial de insumos en renglones", () => {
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
      <TablaHistorialInsumo
        renglones={historialConSaldo([mov, { ...mov, id: "i2", gasto_id: "g1" }] as never).renglones}
        unidad="litro"
        nombreInsumo="Aceite"
        aceitePorPedido={{}}
        mostrarSaldo
        esMateriaPrima
      />,
    );
    expect(html).toContain("Ajuste");
    expect(html).toContain("/gastos/g1");
    expect(html.match(/ELIMINAR-AJUSTE/g)).toHaveLength(1);
  });
});
