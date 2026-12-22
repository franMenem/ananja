import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/stock/eliminar-movimiento-stock-accion", () => ({
  EliminarMovimientoStockAccion: () => <button>ELIMINAR-STOCK</button>,
}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: ({ href, children, className }: Record<string, unknown>) =>
      React.createElement("a", { href, className }, children as never),
    useLinkStatus: () => ({ pending: false }),
  };
});

import { CuadreStock } from "@/components/stock/movimientos/cuadre-stock";
import { ListaMovimientosStockEliminados } from "@/components/stock/movimientos/lista-eliminados";
import { TablaMovimientosStock } from "@/components/stock/movimientos/tabla-movimientos-stock";
import type { EntregaParaMovimientos, QuienDeMovimientos } from "@/lib/data/movimientos-stock";
import {
  armarCuadre,
  prepararFilas,
  rangoPeriodo,
  FILTRO_MOVIMIENTOS_POR_DEFECTO,
  type MovimientoCrudo,
} from "@/lib/dominio/cuadre-stock";

const fila = (id: string, extra: Partial<MovimientoCrudo>): MovimientoCrudo => ({
  id, producto_id: "p5", tipo: "egreso", cantidad: 6, created_at: "2026-12-18T15:00:00Z",
  entrega_id: null, comprobante_id: null, lote_id: null, nota: null, motivo: null, vendedor_id: null, ...extra,
});
const entregas = new Map<string, EntregaParaMovimientos>([
  ["e1", { id: "e1", vendedor_id: "r1", tipo: "entrega", fecha: "2026-12-01", automatica: false }],
  ["d1", { id: "d1", vendedor_id: "r1", tipo: "devolucion", fecha: "2026-12-18", automatica: false }],
  ["auto", { id: "auto", vendedor_id: "r2", tipo: "entrega", fecha: "2026-12-18", automatica: true }],
  ["autod", { id: "autod", vendedor_id: "r2", tipo: "devolucion", fecha: "2026-12-18", automatica: true }],
]);
const quien: QuienDeMovimientos = {
  personas: new Map([["r1", "Ana"], ["r2", "Beto"], ["admin", "Nico"]]),
  comprobantes: new Map([["c1", { clienteId: "cl1", cliente: "Cliente Uno" }]]),
  lotes: new Map([["l1", "2026-09-10"]]),
  incompleto: false,
};
const render = (crudas: MovimientoCrudo[]) =>
  renderToStaticMarkup(
    <TablaMovimientosStock
      filas={prepararFilas(crudas, new Set(["auto", "autod"]))}
      nombresProducto={new Map([["p5", "Botella 500 ml"]])}
      entregas={entregas}
      quien={quien}
    />,
  );

describe("TablaMovimientosStock", () => {
  it("entrega: pastilla, − rojo/normal, persona con link, pedido con link y fecha de la entrega en el title", () => {
    const html = render([fila("a", { entrega_id: "e1", lote_id: "l1" })]);
    expect(html).toContain("Entrega");
    expect(html).toContain("−6");
    expect(html).toContain('href="/revendedores/r1"');
    expect(html).toContain("Pedido 10 sep");
    expect(html).toContain('href="/stock/lotes/l1"');
    expect(html).toContain("Fecha de la entrega: 01/12/2026");
    expect(html).toContain("18 dic");
    expect(html).not.toContain("ELIMINAR-STOCK");
  });
  it("entrada y devolución suman en verde", () => {
    const html = render([fila("a", { tipo: "ingreso" }), fila("b", { tipo: "ingreso", entrega_id: "d1" })]);
    expect(html).toContain("+6");
    expect(html).toContain("text-secondary");
    expect(html).toContain("Entrada");
    expect(html).toContain("Devolución");
    expect(html).not.toContain("ELIMINAR-STOCK");
  });
  it("venta con comprobante: cliente y 'Ver la venta'; sin eliminar", () => {
    const html = render([fila("a", { comprobante_id: "c1" })]);
    expect(html).toContain('href="/clientes/cl1"');
    expect(html).toContain('href="/comprobantes/c1"');
    expect(html).not.toContain("ELIMINAR-STOCK");
  });
  it("agarra directo = Venta con la persona; venta deshecha = pastilla Venta + rótulo y +", () => {
    const html = render([fila("a", { entrega_id: "auto" }), fila("b", { tipo: "ingreso", entrega_id: "autod", cantidad: 2 })]);
    expect(html).toContain("agarró del depósito");
    expect(html).toContain("Venta deshecha");
    expect(html).toContain("+2");
    expect(html).toContain("Venta");
    expect(html).toContain('href="/revendedores/r2"');
  });
  it("salida manual: motivo, nota, quién cargó y botón Eliminar; con motivo venta se rotula 'Salida · Venta'", () => {
    const html = render([
      fila("a", { motivo: "rotura", nota: "se cayó", vendedor_id: "admin", lote_id: "l1" }),
      fila("b", { motivo: "venta" }),
    ]);
    expect(html).toContain("Rotura");
    expect(html).toContain("se cayó");
    expect(html).toContain("Cargó Nico");
    expect(html).toContain("Salida · Venta");
    expect(html.match(/ELIMINAR-STOCK/g)).toHaveLength(2);
  });
  it("primera columna fija y nunca px-* con p-0 en la misma celda (bug 262e550)", () => {
    const html = render([fila("a", { entrega_id: "e1", lote_id: "l1" })]);
    expect(html).toContain("sticky left-0");
    const clases = [...html.matchAll(/class="([^"]*)"/g)].map((m) => m[1].split(/\s+/));
    for (const c of clases) expect(c.includes("p-0") && c.some((x) => /^(px|pl|pr)-/.test(x))).toBe(false);
  });
});

describe("CuadreStock", () => {
  const pres = [
    { productoId: "p2", nombre: "Botella 250 ml", presentacionMl: 250 },
    { productoId: "p5", nombre: "Botella 500 ml", presentacionMl: 500 },
  ];
  const filas = prepararFilas(
    [
      fila("1", { producto_id: "p5", tipo: "ingreso", cantidad: 100, created_at: "2026-11-01T15:00:00Z" }),
      fila("2", { producto_id: "p5", entrega_id: "e1", cantidad: 30, created_at: "2026-12-05T15:00:00Z" }),
    ],
    new Set(),
  );
  const rango = rangoPeriodo("mes", "2026-12-21");
  const html = renderToStaticMarkup(
    <CuadreStock cuadre={armarCuadre(filas, ["p2", "p5"], rango)} presentaciones={pres} rango={rango} filtro={FILTRO_MOVIMIENTOS_POR_DEFECTO} />,
  );
  it("celdas con valor son links con tamaño y tipo; los 0 no", () => {
    expect(html).toContain("/stock/movimientos?t=p5&amp;k=entrega");
    expect(html).toContain("−30");
    expect(html).not.toContain("t=p2&amp;k=entrega");
    expect(html).toContain("k=entrega"); // y el Total filtra solo por tipo
    expect(html).toContain("Hay hoy");
    expect(html).toContain("Había el 1/12");
  });
  it("primera columna fija, sin mezclar px y p-0", () => {
    expect(html).toContain("sticky left-0");
    const clases = [...html.matchAll(/class="([^"]*)"/g)].map((m) => m[1].split(/\s+/));
    for (const c of clases) expect(c.includes("p-0") && c.some((x) => /^(px|pl|pr)-/.test(x))).toBe(false);
  });
});

describe("Eliminados", () => {
  it("plegable, aclara que no suman y sin acciones", () => {
    const html = renderToStaticMarkup(
      <ListaMovimientosStockEliminados
        borrados={[
          { id: "b", tipo: "egreso", cantidad: 1, motivo: "degustacion", nota: null, created_at: "2026-12-01T15:00:00Z", borrado_at: "2026-12-02T15:00:00Z", producto: "Botella 500 ml", fecha_lote: null, lote_id: null, entrega_id: null, entrega_existe: null, borrado_por: "Nico" },
        ]}
      />,
    );
    expect(html).toContain("<details");
    expect(html).toContain("No suman en el cuadre");
    expect(html).not.toContain("ELIMINAR");
  });
});
