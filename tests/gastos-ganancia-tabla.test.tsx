// @vitest-environment jsdom
// Tablas de /ganancia: una sola regla para el número de arriba, cada mes y el
// Total; la tabla de vendedores; y las lecturas completas. Datos inventados.
import type { SupabaseClient } from "@supabase/supabase-js";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/ganancia/ventas-por-mes", () => ({ VentasPorMes: () => null }));
vi.mock("@/components/ganancia/botellas-vendidas", () => ({ BotellasVendidas: () => null }));

const margen = vi.fn();
const gastos = vi.fn();
vi.mock("@/lib/data/ganancia", () => ({
  listarMargenVentas: async () => ({ data: margen(), error: null }),
  listarGastosConCategoria: async () => ({ data: gastos(), error: null }),
  listarVendedoresNombre: async () => ({ data: [], error: null }),
  cargarDatosGraficos: async () => ({
    data: { comprobantes: [], ventasRevendedor: [], comprobanteItems: [], productos: [] },
    error: null,
  }),
  listarCoordinadorIds: async () => [],
}));

import GananciaPage from "@/app/(app)/ganancia/page";
import { GananciaVendedores } from "@/components/ganancia/ganancia-vendedores";
import { reglaGanancia, totalDeMeses, unirVendedores } from "@/lib/dominio/gastos-ganancia-tabla";
import type { ResumenMargenVendedor } from "@/lib/dominio/margen";
import { formatCentavos } from "@/lib/money";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ANIO = new Date().getFullYear();
const fila = (mes: string, margenCentavos: number | null, cantidad = 2) => ({
  origen: "comprobante",
  fecha: `${ANIO}-${mes}-10`,
  vendedor_id: "v1",
  cantidad,
  margen_ananja_centavos: margenCentavos,
  ingreso_ananja_centavos: margenCentavos === null ? null : margenCentavos * 3,
  margen_vendedor_centavos: null,
  precio_unitario_venta_centavos: null,
  costo_estimado: false,
});
const gasto = (mes: string, monto: number) => ({
  fecha: `${ANIO}-${mes}-12`,
  monto_centavos: monto,
  categorias_gasto: { es_costo_produccion: false },
});

let root: Root | null = null;
let el: HTMLDivElement | null = null;
async function montar() {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(createElement(GananciaPage)));
}
/** El número grande del período "Este año". */
const numero = () => document.querySelector("span.font-display")!.textContent;
const celdas = (tr: Element) =>
  [...tr.children].map((c) => {
    // La sublínea de angosto se mira aparte (ver `sublineas`).
    const copia = c.cloneNode(true) as Element;
    copia.querySelector('[class~="@xl:hidden"]')?.remove();
    return copia.textContent;
  });
/** Lo que en angosto va debajo del mes, renglón por renglón. */
const sublineas = () =>
  [...document.querySelectorAll("tbody tr, tfoot tr")].map((tr) =>
    [...tr.querySelectorAll('th [class~="@xl:hidden"] > span')].map((s) => s.textContent),
  );
const filasTabla = () => [...document.querySelectorAll("tbody tr")].map(celdas);
const pie = () => celdas(document.querySelector("tfoot tr")!);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  margen.mockReset();
  gastos.mockReset();
  vi.restoreAllMocks();
});

describe("regla de ganancia", () => {
  const base = { algunCostoCargado: false, unidadesSinCosto: 0, margenCentavos: 0, gastosCentavos: 700 };
  it("sin ventas: margen 0 y se restan los gastos", () => {
    expect(reglaGanancia(base)).toEqual({ margenCentavos: 0, gananciaCentavos: -700 });
  });
  it("ventas sin ningún costo: desconocido", () => {
    expect(reglaGanancia({ ...base, unidadesSinCosto: 3 })).toEqual({ margenCentavos: null, gananciaCentavos: null });
  });
  it("con costo en parte: la cifra de lo costeado", () => {
    expect(
      reglaGanancia({ ...base, algunCostoCargado: true, unidadesSinCosto: 3, margenCentavos: 1000 }),
    ).toEqual({ margenCentavos: 1000, gananciaCentavos: 300 });
  });
  it("el total se calcula sobre todos los meses pedidos, no sumando celdas", () => {
    const filas = [
      { fecha: "2030-01-05", vendedorId: "v", cantidad: 4, margenAnanjaCentavos: null, margenVendedorCentavos: null, precioUnitarioVentaCentavos: null, costoEstimado: false },
      { fecha: "2030-02-05", vendedorId: "v", cantidad: 1, margenAnanjaCentavos: 5000, margenVendedorCentavos: null, precioUnitarioVentaCentavos: null, costoEstimado: true },
      { fecha: "2029-12-05", vendedorId: "v", cantidad: 1, margenAnanjaCentavos: 9999, margenVendedorCentavos: null, precioUnitarioVentaCentavos: null, costoEstimado: false },
    ];
    const t = totalDeMeses(filas, [{ fecha: "2030-01-09", montoCentavos: 1000 }], ["2030-02", "2030-01"]);
    expect(t).toEqual({ margenCentavos: 5000, gananciaCentavos: 4000, gastosCentavos: 1000, unidadesSinCosto: 4, algunCostoEstimado: true });
  });
});

describe("/ganancia: número de arriba y 'Por mes'", () => {
  it("período sin ventas y con gastos: arriba y tabla dicen lo mismo, sin 'Sin costos cargados'", async () => {
    margen.mockReturnValue([]);
    gastos.mockReturnValue([gasto("01", 700)]);
    await montar();
    expect(numero()).toBe(formatCentavos(-700));
    expect(filasTabla()).toEqual([[`Enero ${ANIO}`, formatCentavos(-700), formatCentavos(0), formatCentavos(700)]]);
    expect(pie()).toEqual(["Total de estos meses", formatCentavos(-700), formatCentavos(0), formatCentavos(700)]);
    expect(document.body.textContent).not.toContain("Sin costos cargados");
    const renglones = [`Margen ${formatCentavos(0)}`, `Gastos ${formatCentavos(700)}`];
    expect(sublineas()).toEqual([renglones, renglones]);
  });

  it("un mes sin costos y otro con costos: Total igual al número de arriba, con la nota", async () => {
    margen.mockReturnValue([fila("01", null, 3), fila("02", 5000)]);
    gastos.mockReturnValue([gasto("01", 700), gasto("02", 300)]);
    await montar();
    expect(numero()).toBe(formatCentavos(4000));
    const nota = "3 botellas sin costo cargado, no contadas";
    expect(filasTabla()).toEqual([
      [`Febrero ${ANIO}`, formatCentavos(4700), formatCentavos(5000), formatCentavos(300)],
      [`Enero ${ANIO}`, "—", `—${nota}`, formatCentavos(700)],
    ]);
    expect(pie()).toEqual(["Total de estos meses", formatCentavos(4000), `${formatCentavos(5000)}${nota}`, formatCentavos(1000)]);
    expect(sublineas()).toEqual([
      [`Margen ${formatCentavos(5000)}`, `Gastos ${formatCentavos(300)}`],
      ["Margen —", nota, `Gastos ${formatCentavos(700)}`],
      [`Margen ${formatCentavos(5000)}`, nota, `Gastos ${formatCentavos(1000)}`],
    ]);
    // Cada dato se lee una sola vez: la sublínea o la columna, según el ancho.
    const ocultas = document.querySelectorAll('tr > [class~="hidden"][class~="@xl:table-cell"]');
    expect(ocultas).toHaveLength(8);
  });

  it("período entero sin costos: arriba 'Sin costos cargados', filas y Total con '—'", async () => {
    margen.mockReturnValue([fila("01", null, 1)]);
    gastos.mockReturnValue([gasto("01", 700)]);
    await montar();
    expect(numero()).toBe("Sin costos cargados");
    expect(filasTabla()[0]).toEqual([`Enero ${ANIO}`, "—", "—1 botella sin costo cargado, no contada", formatCentavos(700)]);
    expect(pie()[1]).toBe("—");
  });
});

describe("Ganancia de cada vendedor", () => {
  const v = (vendedorId: string, extra: Partial<ResumenMargenVendedor> = {}): ResumenMargenVendedor => ({
    vendedorId,
    margenVendedorCentavos: 1000,
    algunCostoCargado: true,
    unidadesSinCosto: 0,
    algunCostoEstimado: false,
    ...extra,
  });
  const html = (mes: ResumenMargenVendedor[], anio: ResumenMargenVendedor[]) => {
    const caja = document.createElement("div");
    caja.innerHTML = renderToStaticMarkup(
      <GananciaVendedores
        mesActual="2030-03"
        anioActual="2030"
        vendedoresEsteMes={mes}
        vendedoresEsteAnio={anio}
        nombreDe={(id) => id}
        unidadesSinPrecioMes={2}
        unidadesSinPrecioAnio={0}
      />,
    );
    return caja;
  };

  it("une por vendedor en el orden del año", () => {
    expect(unirVendedores([v("b"), v("c")], [v("a"), v("b")]).map((f) => [f.vendedorId, !!f.mes, !!f.anio])).toEqual([
      ["a", false, true],
      ["b", true, true],
      ["c", true, false],
    ]);
  });

  it("cada celda lleva su '*' y su nota; el que no tiene dato, '—'; sin Total", () => {
    const caja = html(
      [v("ada", { unidadesSinCosto: 1 })],
      [v("ada", { algunCostoEstimado: true, unidadesSinCosto: 5 }), v("nico", { algunCostoCargado: false, unidadesSinCosto: 2 })],
    );
    const filas = [...caja.querySelectorAll("tbody tr")].map(celdas);
    expect(filas).toEqual([
      ["ada", `${formatCentavos(1000)}1 botella sin costo cargado, no contada`, `${formatCentavos(1000)}*5 botellas sin costo cargado, no contadas`],
      ["nico", "—", "Sin costos cargados2 botellas sin costo cargado, no contadas"],
    ]);
    expect(caja.querySelector("tfoot")).toBeNull();
    expect(caja.textContent).toContain("Este mes (Marzo 2030): 2 botellas de revendedoras sin precio de venta, no contadas");
  });

  it("un período sin filas: celdas '—' y el texto de hoy diciendo cuál", () => {
    const caja = html([], [v("ada")]);
    expect([...caja.querySelectorAll("tbody tr")].map(celdas)).toEqual([["ada", "—", formatCentavos(1000)]]);
    expect(caja.textContent).toContain("Este mes (Marzo 2030): Todavía no hay ventas con precio cargado este período.");
    expect(caja.textContent).not.toContain("Este año (2030): Todavía");
  });

  it("los dos períodos sin filas: solo los dos textos, sin tabla", () => {
    const caja = html([], []);
    expect(caja.querySelector("table")).toBeNull();
    expect(caja.textContent!.match(/Todavía no hay ventas con precio cargado este período\./g)).toHaveLength(2);
  });
});

describe("lecturas completas (hay Total)", () => {
  type Pedido = { tabla: string; ordenes: string[]; rango?: [number, number] };
  function base(filas: number, falla = false) {
    const pedidos: Pedido[] = [];
    const from = (tabla: string) => {
      const pedido: Pedido = { tabla, ordenes: [] };
      pedidos.push(pedido);
      const b: Record<string, unknown> = new Proxy(
        {},
        {
          get(_t, prop) {
            if (prop === "then") {
              const [desde, hasta] = pedido.rango ?? [0, 999];
              const data = Array.from({ length: Math.max(0, Math.min(hasta + 1, filas) - desde) }, (_, i) => ({ i: desde + i }));
              const res = falla && desde > 0 ? { data: null, error: { message: "boom" } } : { data, error: null };
              return (ok: (v: unknown) => unknown) => Promise.resolve(res).then(ok);
            }
            return (a: unknown, c: unknown) => {
              if (prop === "order") pedido.ordenes.push(String(a));
              if (prop === "range") pedido.rango = [a as number, c as number];
              return b;
            };
          },
        },
      );
      return b;
    };
    return { supabase: { from } as unknown as SupabaseClient, pedidos };
  }

  it("gastos, márgenes y gastos con categoría piden todas las páginas con orden estable", async () => {
    const real = await vi.importActual<typeof import("@/lib/data/ganancia")>("@/lib/data/ganancia");
    const { listarGastos } = await vi.importActual<typeof import("@/lib/data/gastos")>("@/lib/data/gastos");
    for (const [leer, ultimoOrden] of [
      [listarGastos, "id"],
      [real.listarGastosConCategoria, "id"],
      [real.listarMargenVentas, "costo_estimado"],
    ] as const) {
      const { supabase, pedidos } = base(1200);
      const res = await leer(supabase as never);
      expect(res.error).toBeNull();
      expect(res.data).toHaveLength(1200);
      expect(pedidos.map((p) => p.rango)).toEqual([
        [0, 999],
        [1000, 1999],
      ]);
      expect(pedidos[1].ordenes.at(-1)).toBe(ultimoOrden);
      // Si una página falla, no se devuelve la lista a medias.
      const rota = await leer(base(1200, true).supabase as never);
      expect(rota.data).toEqual([]);
      expect(rota.error).not.toBeNull();
    }
  });
});
