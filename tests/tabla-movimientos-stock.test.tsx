// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/stock/eliminar-movimiento-stock-accion", () => ({
  EliminarMovimientoStockAccion: () => <button>ELIMINAR-STOCK</button>,
}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: ({ children, ...props }: Record<string, unknown>) => {
      const rest = { ...props };
      delete rest.prefetch;
      delete rest.scroll;
      return React.createElement("a", rest, children as never);
    },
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

const dom = (html: string) => new DOMParser().parseFromString(html, "text/html");
const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
/** Las filas del cuerpo, con las celdas que se ven a cada ancho (CSS: `@max-3xl:hidden` y `@3xl:hidden`). */
function filasDeLista(html: string) {
  return [...dom(html).querySelectorAll("tbody tr")].map((tr) => {
    const celdas = [...tr.children];
    const [, quePaso, tamano, pedido, , quien] = celdas;
    return {
      fila: tr,
      angosto: quePaso.lastElementChild as Element,
      ancho: { tamano, pedido, quien },
      visiblesAngosto: celdas.filter((c) => !c.classList.contains("@max-3xl:hidden")),
    };
  });
}

describe("TablaMovimientosStock en angosto", () => {
  it("tres columnas, y Tamaño, Pedido y Quién pasan adentro de 'Qué pasó'", () => {
    const html = render([fila("a", { entrega_id: "e1", lote_id: "l1" })]);
    const encabezado = [...dom(html).querySelectorAll("thead th")];
    expect(encabezado.filter((th) => !th.classList.contains("@max-3xl:hidden")).map(texto)).toEqual(["Fecha", "Qué pasó", "Cantidad"]);
    const [{ angosto, ancho, visiblesAngosto }] = filasDeLista(html);
    expect(visiblesAngosto).toHaveLength(3);
    expect(angosto.classList.contains("@3xl:hidden")).toBe(true);
    expect(texto(angosto)).toContain("Botella 500 mlPedido 10 sep");
    expect(texto(angosto)).not.toContain("·");
    expect(texto(angosto)).toContain(texto(ancho.quien));
    for (const bloque of [angosto, ancho.pedido]) expect(bloque.querySelector('a[href="/stock/lotes/l1"]')).not.toBeNull();
    for (const bloque of [angosto, ancho.quien]) expect(bloque.querySelector('a[href="/revendedores/r1"]')).not.toBeNull();
  });
  it("venta y salida: en las dos versiones, los mismos links y textos de 'Quién'", () => {
    const filas = filasDeLista(
      render([fila("a", { comprobante_id: "c1" }), fila("b", { motivo: "rotura", nota: "se cayó", vendedor_id: "admin" })]),
    );
    for (const { angosto, ancho } of filas) {
      expect(texto(angosto)).toContain("Botella 500 ml");
      expect(texto(angosto)).toContain(texto(ancho.quien));
      expect(texto(angosto)).not.toContain("Pedido"); // sin pedido no hay link
    }
    const links = (e: Element) => [...e.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(filas.flatMap((f) => links(f.angosto))).toEqual(filas.flatMap((f) => links(f.ancho.quien)));
  });
  it("Eliminar se monta una sola vez por fila, y solo esa celda se ve en angosto cuando se puede", () => {
    const filas = filasDeLista(render([fila("a", { motivo: "rotura" }), fila("b", { entrega_id: "e1" })]));
    const botones = filas.map((f) => f.fila.querySelectorAll("button").length);
    expect(botones).toEqual([1, 0]);
    expect(filas.map((f) => f.visiblesAngosto.length)).toEqual([4, 3]);
    expect(filas[0].visiblesAngosto[3].querySelector("button")).not.toBeNull();
  });
});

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
  const tablas = (h: string) => [...dom(h).querySelectorAll("table")];
  const links = (t: Element) =>
    [...t.querySelectorAll("a")].map((a) => `${a.getAttribute("aria-label")} -> ${a.getAttribute("href")}`).sort();
  const celdas = (t: Element) => [...t.querySelectorAll("tr")].map((tr) => [...tr.children].map(texto));

  it("dos versiones, se ve una sola: la ancha desde @3xl y la angosta por debajo", () => {
    const [ancha, angosta] = tablas(html);
    expect(tablas(html)).toHaveLength(2);
    expect([...ancha.classList]).toEqual(expect.arrayContaining(["hidden", "@3xl:table"]));
    expect(angosta.classList.contains("@3xl:hidden")).toBe(true);
    expect(links(angosta)).toEqual(links(ancha));
    expect(links(angosta).length).toBeGreaterThan(0);
  });
  it("angosta: la tabla dada vuelta, se lee como una cuenta", () => {
    expect(celdas(tablas(html)[1])).toEqual([
      ["Concepto", "250 ml", "500 ml", "Total"],
      ["Había el 1/12", "0", "100", "100"],
      ["Entraron", "0", "0", "0"],
      ["Entregas a revendedoras", "0", "−30", "−30"],
      ["Ventas directas (neto)", "0", "0", "0"],
      ["Devoluciones", "0", "0", "0"],
      ["Otras salidas", "0", "0", "0"],
      ["Hay hoy", "0", "70", "70"],
    ]);
  });
  it("angosta: tres tamaños, sin presentación usa el nombre, 'Había' ilegible y stock negativo", () => {
    const rangoTodo = rangoPeriodo("todo", "2026-12-21");
    const h = renderToStaticMarkup(
      <CuadreStock
        cuadre={armarCuadre(prepararFilas([fila("1", { producto_id: "b", cantidad: 3 })], new Set()), ["p2", "p5", "b"], rangoTodo)}
        presentaciones={[...pres, { productoId: "b", nombre: "Bidón", presentacionMl: null }]}
        rango={rangoTodo}
        filtro={{ ...FILTRO_MOVIMIENTOS_POR_DEFECTO, productoId: "b", tipo: "salida" }}
      />,
    );
    const [ancha, angosta] = tablas(h);
    const filas = celdas(angosta);
    expect(filas[0]).toEqual(["Concepto", "250 ml", "500 ml", "Bidón", "Total"]);
    expect(filas[1].slice(1)).toEqual(["—", "—", "—", "—"]);
    expect(filas.at(-1)?.slice(1)).toEqual(["0", "0", "-3", "-3"]);
    for (const t of [ancha, angosta]) {
      const elegidas = [...t.querySelectorAll('a[aria-current="true"]')];
      expect(elegidas.map((a) => a.getAttribute("aria-label"))).toEqual(["Bidón, Salida: −3. Ver los movimientos"]);
    }
  });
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
