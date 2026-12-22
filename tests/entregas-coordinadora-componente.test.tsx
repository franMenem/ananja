import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { EntregasCoordinadora } from "@/components/revendedores/ficha/entregas-coordinadora";
import {
  ENTREGAS_COORDINADORA_VISIBLES,
  armarEntregasCoordinadora,
  type EntregaCruda,
} from "@/lib/dominio/entregas-coordinador";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

function entregasDe(n: number) {
  const entregas: EntregaCruda[] = Array.from({ length: n }, (_, i) => ({
    id: `e${String(i).padStart(3, "0")}`,
    vendedor_id: "rev-1",
    admin_id: i === 0 ? "admin-1" : "coord-a",
    tipo: "entrega",
    // e000 es la más nueva.
    fecha: `2026-09-${String(30 - i).padStart(2, "0")}`,
    created_at: "2026-09-30T10:00:00Z",
  }));
  return armarEntregasCoordinadora({
    coordinadorId: "coord-a",
    entregas,
    items: entregas.map((e, i) => ({
      entrega_id: e.id,
      producto_id: "p1",
      cantidad: 2,
      lote_id: i % 2 === 0 ? "lote-1" : null,
    })),
    nombrePorVendedor: new Map([
      ["rev-1", "Revendedora 1"],
      ["admin-1", "Admin 1"],
    ]),
    nombrePorProducto: new Map([["p1", "Botella 500 ml"]]),
    fechaPorLote: new Map([["lote-1", "2026-08-10"]]),
  });
}

describe("EntregasCoordinadora", () => {
  it("sin entregas dice que todavía no hay", () => {
    const html = renderToStaticMarkup(<EntregasCoordinadora anioActual="2026" entregas={entregasDe(0)} />);
    expect(html).toContain("Todavía no hay entregas a sus revendedoras.");
    expect(html).not.toContain("<details");
    expect(html).not.toContain("<summary");
  });

  it("si la lectura falló avisa, no dice que no hay entregas", () => {
    const html = renderToStaticMarkup(<EntregasCoordinadora anioActual="2026" entregas={null} />);
    expect(html).toContain("No se pudieron cargar las entregas.");
    expect(html).not.toContain("Todavía no hay");
  });

  it("muestra total y una fila por entrega con el detalle (revendedora, lote con link, quién la cargó)", () => {
    const html = renderToStaticMarkup(<EntregasCoordinadora anioActual="2026" entregas={entregasDe(3)} />);
    expect(html).toContain("Entregadas en total");
    expect(html).toContain("6 botellas");
    expect(html).toContain('href="/revendedores/rev-1"');
    expect(html).toContain('href="/stock/lotes/lote-1"');
    expect(html).toContain("Pedido del 10/8");
    expect(html).toContain("sin pedido");
    expect(html).toContain("la cargó Admin 1");
    expect(html.match(/la cargó/g)).toHaveLength(1);
    expect(html.match(/>Detalle</g)).toHaveLength(3);
    expect(html).not.toContain("Ver las anteriores");
    expect(html).toContain("Ver ficha de Revendedora 1");
    expect(html).toContain("A Revendedora 1");
    expect(html).toContain("+2");
    expect(html).toContain("30 sep");
  });

  it("la fila se abre solo con su botón: ni links ni otros botones en la fila cerrada", () => {
    const html = renderToStaticMarkup(<EntregasCoordinadora anioActual="2026" entregas={entregasDe(1)} />);
    const [fila] = html.split("<tbody>")[1].split("</tr>");
    expect(fila).not.toContain("<a ");
    expect(fila.match(/<button/g)).toHaveLength(1);
    expect(fila).toContain('aria-expanded="false"');
  });

  it(`con más de ${ENTREGAS_COORDINADORA_VISIBLES} entregas esconde las anteriores y el total cuenta todas`, () => {
    const n = ENTREGAS_COORDINADORA_VISIBLES + 5;
    const html = renderToStaticMarkup(<EntregasCoordinadora anioActual="2026" entregas={entregasDe(n)} />);
    expect(html).toContain("Ver las anteriores (5)");
    // Cada entrega escondida son dos <tr hidden> (la fila y su detalle).
    expect(html.match(/<tr hidden=""/g)).toHaveLength(5);
    expect(html).toContain(`${n * 2} botellas`);
  });

  it("una devolución dice 'Devolvió' y resta del total", () => {
    const datos = armarEntregasCoordinadora({
      coordinadorId: "coord-a",
      entregas: [
        { id: "e1", vendedor_id: "rev-1", admin_id: "coord-a", tipo: "entrega", fecha: "2026-09-01", created_at: "2026-09-01T10:00:00Z" },
        { id: "d1", vendedor_id: "rev-1", admin_id: "coord-a", tipo: "devolucion", fecha: "2026-09-02", created_at: "2026-09-02T10:00:00Z" },
      ],
      items: [
        { entrega_id: "e1", producto_id: "p1", cantidad: 5, lote_id: null },
        { entrega_id: "d1", producto_id: "p1", cantidad: 1, lote_id: null },
      ],
      nombrePorVendedor: new Map([["rev-1", "Revendedora 1"]]),
      nombrePorProducto: new Map([["p1", "Botella 500 ml"]]),
      fechaPorLote: new Map(),
    });
    const html = renderToStaticMarkup(<EntregasCoordinadora anioActual="2026" entregas={datos} />);
    expect(html).toContain("Devolvió Revendedora 1");
    expect(html).toContain("−1");
    expect(html).toContain("4 botellas");
  });
});

describe("EntregasCoordinadora: corregir y eliminar", () => {
  const html = (datos: Partial<EntregaCruda>, conItems = true) =>
    renderToStaticMarkup(
      <EntregasCoordinadora
        anioActual="2026"
        entregas={armarEntregasCoordinadora({
          coordinadorId: "coord-a",
          entregas: [
            { id: "e1", vendedor_id: "rev-1", admin_id: "coord-a", tipo: "entrega", fecha: "2026-09-01", created_at: "2026-09-01T10:00:00Z", ...datos },
          ],
          items: conItems ? [{ entrega_id: "e1", producto_id: "p1", cantidad: 2, lote_id: null }] : [],
          nombrePorVendedor: new Map([["rev-1", "Revendedora 1"]]),
          nombrePorProducto: new Map([["p1", "Botella 500 ml"]]),
          fechaPorLote: new Map(),
        })}
      />,
    );

  it("una entrega manual ofrece las dos", () => {
    const salida = html({});
    expect(salida).toContain('href="/revendedores/rev-1/entregas/e1/corregir"');
    expect(salida).toContain(">Eliminar</button>");
  });
  it("una devolución manual solo se elimina", () => {
    const salida = html({ tipo: "devolucion" });
    expect(salida).not.toContain("/corregir");
    expect(salida).toContain(">Eliminar</button>");
  });
  it("una automática no ofrece nada y dice por qué", () => {
    const salida = html({ automatica: true });
    expect(salida).not.toContain("/corregir");
    expect(salida).not.toContain(">Eliminar</button>");
    expect(salida).toContain("Se anotó sola con una venta.");
  });
  it("sin los ítems no ofrece nada", () => {
    const salida = html({}, false);
    expect(salida).not.toContain("/corregir");
    expect(salida).not.toContain(">Eliminar</button>");
    expect(salida).toContain("No se pudo comprobar si se puede cambiar.");
  });
});
