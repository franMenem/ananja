// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

import { MiInicioVista } from "@/components/mi/inicio-vista";
import { HeroeRevendedora } from "@/components/revendedores/ficha/heroe";
import { EnPoderFicha } from "@/components/revendedores/ficha/en-poder";
import { estadoDeudaHero } from "@/lib/dominio/deuda-hero";
import { tablaEnManoDePersona } from "@/lib/dominio/ficha-botellas";

describe("estadoDeudaHero", () => {
  it("deuda 0 sigue 'Al día' (con o sin pendiente)", () => {
    expect(estadoDeudaHero(0, 0)).toEqual({ tipo: "al-dia" });
    expect(estadoDeudaHero(0, 500)).toEqual({ tipo: "al-dia" });
  });
  it("sin pendiente: debe, en rojo", () => {
    expect(estadoDeudaHero(1000, 0)).toEqual({ tipo: "debe", rojo: true });
  });
  it("pendiente parcial: rojo y cuánto queda", () => {
    expect(estadoDeudaHero(1000, 400)).toEqual({
      tipo: "parcial",
      rojo: true,
      pendienteCentavos: 400,
      quedaCentavos: 600,
    });
  });
  it("pendiente total (o más): no es rojo", () => {
    expect(estadoDeudaHero(1000, 1000)).toEqual({ tipo: "todo-pagado", rojo: false, pendienteCentavos: 1000 });
    expect(estadoDeudaHero(1000, 1500).tipo).toBe("todo-pagado");
  });
});

const BASE = {
  nombre: "Rosa",
  debeCentavos: 100000,
  pendienteCentavos: 0,
  encargadoNombre: "Tamara",
  valorEnPoderCentavos: 0,
  valorEnPoderDestino: null,
  stock: [
    { id: "p1", nombre: "Aceite 500 ml", enPoder: 7, tramos: [] },
    { id: "p2", nombre: "Aceite 250 ml", enPoder: 0, tramos: [] },
  ],
  movimientos: [],
  ventas: [],
  periodoActual: "2026-10",
};

describe("/mi: héroe de deuda", () => {
  it("pago por confirmar que cubre todo: sin rojo, pastilla nueva y botón secundario", () => {
    const html = renderToStaticMarkup(<MiInicioVista {...BASE} pendienteCentavos={100000} />);
    expect(html).not.toContain("text-accent");
    expect(html).toContain("Ya pagaste todo, falta que Tamara lo confirme");
    expect(html).not.toContain("Te queda pagar");
    expect(html).toContain("Pagarle a Tamara");
  });
  it("pago parcial: rojo, pastilla azul y 'Te queda pagar'", () => {
    const html = renderToStaticMarkup(<MiInicioVista {...BASE} pendienteCentavos={40000} />);
    expect(html).toContain("text-accent");
    expect(html).toContain("esperando que Tamara lo confirme");
    expect(html).toContain("Te queda pagar");
  });
  it("no lista tamaños con 0 botellas", () => {
    const html = renderToStaticMarkup(<MiInicioVista {...BASE} />);
    expect(html).toContain("Aceite 500 ml");
    expect(html).not.toContain("Aceite 250 ml");
  });
  it("sin botellas: solo el título, sin lista ni 'Cuando lo vendas'", () => {
    const html = renderToStaticMarkup(
      <MiInicioVista
        {...BASE}
        valorEnPoderCentavos={5000}
        stock={[{ id: "p2", nombre: "Aceite 250 ml", enPoder: 0, tramos: [] }]}
      />,
    );
    expect(html).toContain("No tenés botellas ahora");
    expect(html).not.toContain("Aceite 250 ml");
    expect(html).not.toContain("Cuando lo vendas");
  });
});

describe("ficha admin", () => {
  it("pago que cubre todo: sin rojo y con pastilla nueva", () => {
    const html = renderToStaticMarkup(
      <HeroeRevendedora
        debeCentavos={100000}
        pendienteCentavos={100000}
        rendidoCentavos={0}
        encargadoNombre="Tamara"
      />,
    );
    expect(html).not.toContain("text-accent");
    expect(html).toContain("Ya lo pagó todo, falta que Tamara lo confirme");
  });
  it("pago parcial: rojo y 'Le queda pagar'", () => {
    const html = renderToStaticMarkup(
      <HeroeRevendedora debeCentavos={100000} pendienteCentavos={30000} rendidoCentavos={0} />,
    );
    expect(html).toContain("text-accent");
    expect(html).toContain("esperando que Ananja lo confirme");
    expect(html).toContain("Le queda pagar");
  });
  it("'Lo que tiene en la mano' sin botellas dice 'No tiene botellas ahora'", () => {
    const tabla = tablaEnManoDePersona({
      productos: [{ id: "p", etiqueta: "250 ml" }],
      stock: new Map([["p", 0]]),
      enManos: [],
      lotes: [],
      valor: new Map(),
    });
    const html = renderToStaticMarkup(<EnPoderFicha tabla={tabla} anioActual="2026" />);
    expect(html).toContain("No tiene botellas ahora");
    expect(html).not.toContain("250 ml");
  });

  /** Tabla con 4 pedidos (tres con columna propia y "Anteriores") y sobrante sin pedido. */
  const conPedidos = (tiene: number) =>
    tablaEnManoDePersona({
      productos: [
        { id: "a", etiqueta: "250 ml" },
        { id: "b", etiqueta: "500 ml" },
      ],
      stock: new Map([
        ["a", tiene],
        ["b", 2],
      ]),
      enManos: [
        { loteId: "l1", productoId: "a", enPoder: 1 },
        { loteId: "l2", productoId: "a", enPoder: 2 },
        { loteId: "l3", productoId: "a", enPoder: 3 },
        { loteId: "l4", productoId: "a", enPoder: 4 },
        { loteId: "l3", productoId: "b", enPoder: 2 },
      ],
      lotes: [
        { id: "l1", fecha: "2030-01-02" },
        { id: "l2", fecha: "2030-02-03" },
        { id: "l3", fecha: "2030-03-04" },
        { id: "l4", fecha: "2030-04-05" },
      ],
      valor: new Map([
        ["a", 500],
        ["b", 700],
      ]),
    });
  const sublineas = (html: string) => {
    const caja = document.createElement("div");
    caja.innerHTML = html;
    return [...caja.querySelectorAll("tbody tr, tfoot tr")].map((tr) =>
      [...tr.querySelectorAll('th [class~="@xl:hidden"] > span.block')].map((s) => s.textContent),
    );
  };

  it("en angosto cada pedido con botellas va debajo del tamaño, y en el Total", () => {
    const html = renderToStaticMarkup(<EnPoderFicha tabla={conPedidos(15)} anioActual="2030" />);
    expect(sublineas(html)).toEqual([
      ["Pedido 5 abr: 4", "Pedido 4 mar: 3", "Pedido 3 feb: 2", "Anteriores: 1", "Sin pedido: 5"],
      ["Pedido 4 mar: 2"],
      ["Pedido 5 abr: 4", "Pedido 4 mar: 5", "Pedido 3 feb: 2", "Anteriores: 1", "Sin pedido: 5"],
    ]);
    // En ancho siguen todas las columnas (y ocultas en angosto, no repetidas).
    const caja = document.createElement("div");
    caja.innerHTML = html;
    const encabezados = [...caja.querySelectorAll("thead th")];
    expect(encabezados.map((th) => th.textContent)).toEqual([
      "Tamaño",
      "Tiene",
      "Pedido 5 abr",
      "Pedido 4 mar",
      "Pedido 3 feb",
      "Anteriores",
      "Sin pedido",
      "Vale a costo",
    ]);
    expect(encabezados.filter((th) => th.classList.contains("hidden"))).toHaveLength(5);
  });

  it("si el reparto no coincide, no hay sublíneas", () => {
    const tabla = conPedidos(1);
    expect(tabla.repartoInconsistente).toBe(true);
    const html = renderToStaticMarkup(<EnPoderFicha tabla={tabla} anioActual="2030" />);
    expect(sublineas(html)).toEqual([[], [], []]);
    expect(html).toContain("se muestra solo el total");
  });
});
