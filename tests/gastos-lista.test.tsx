// @vitest-environment jsdom
// /gastos: fallo de carga con aviso + reintento, y filtros en la URL (replaceState).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let query = "";
const replace = vi.fn((_e: unknown, _t: string, url?: string | URL | null) => {
  const u = String(url ?? "");
  query = u.includes("?") ? u.split("?")[1] : "";
});
vi.spyOn(window.history, "replaceState").mockImplementation(replace);
vi.mock("next/navigation", () => ({
  usePathname: () => "/gastos",
  useSearchParams: () => new URLSearchParams(query),
}));

const listarGastos = vi.fn();
const listarCategorias = vi.fn();
vi.mock("@/lib/data/gastos", () => ({
  listarGastos: (_s: unknown, f: unknown) => listarGastos(f),
  listarCategorias: () => listarCategorias(),
}));

import GastosPage from "@/app/(app)/gastos/page";
import { formatCentavos } from "@/lib/money";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATS = [{ id: "k1", nombre: "Envases" }];
const GASTO = {
  id: "g1",
  fecha: "2026-11-02",
  monto_centavos: 150000,
  medio_pago: "efectivo",
  imagen_path: null,
  concepto_pago: null,
  categorias_gasto: { nombre: "Envases" },
  vendedores: null,
  productos: null,
  movimientos_insumo: [],
};

let root: Root | null = null;
let el: HTMLDivElement | null = null;
const boton = (t: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === t);
const texto = () => document.body.textContent ?? "";

async function montar() {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(createElement(GastosPage)));
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  listarCategorias.mockResolvedValue({ data: CATS, error: null });
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  document.body.innerHTML = "";
  query = "";
  replace.mockClear();
  listarGastos.mockReset();
  listarCategorias.mockReset();
});

describe("/gastos", () => {
  it("si falla la lista avisa (no 'todavía no registraste') y 'Probar de nuevo' vuelve a pedir", async () => {
    listarGastos
      .mockResolvedValueOnce({ data: [], error: "No se pudo cargar la lista de gastos." })
      .mockResolvedValueOnce({ data: [GASTO], error: null });
    await montar();
    expect(texto()).toContain("No se pudo cargar la lista de gastos.");
    expect(texto()).not.toContain("Todavía no registraste");

    await act(async () => boton("Probar de nuevo")!.click());
    expect(listarGastos).toHaveBeenCalledTimes(2);
    expect(texto()).not.toContain("No se pudo cargar");
    expect(texto()).toContain("Envases");
  });

  it("si fallan las categorías avisa y reintenta", async () => {
    listarGastos.mockResolvedValue({ data: [], error: null });
    listarCategorias
      .mockResolvedValueOnce({ data: [], error: "No se pudo cargar la lista de categorías." })
      .mockResolvedValueOnce({ data: CATS, error: null });
    await montar();
    expect(texto()).toContain("No se pudo cargar la lista de categorías.");
    await act(async () => boton("Probar de nuevo")!.click());
    expect(boton("Envases")).toBeTruthy();
  });

  it("elegir una categoría escribe ?c= con replaceState (sin router) y al leer la URL filtra la consulta", async () => {
    listarGastos.mockResolvedValue({ data: [GASTO], error: null });
    await montar();
    expect(listarGastos).toHaveBeenLastCalledWith({ categoriaId: undefined, rango: undefined });
    await act(async () => boton("Envases")!.click());
    expect(replace).toHaveBeenCalledWith(null, "", "/gastos?c=k1");

    // En Next, `useSearchParams` se entera solo; acá se vuelve a montar con la URL nueva.
    act(() => root!.unmount());
    el!.remove();
    await montar();
    expect(listarGastos).toHaveBeenLastCalledWith({ categoriaId: "k1", rango: undefined });

    await act(async () => boton("Todas")!.click());
    expect(replace).toHaveBeenLastCalledWith(null, "", "/gastos");
  });

  it("al volver con el filtro en la URL ya viene aplicado (y un valor inválido se ignora)", async () => {
    query = "c=k1&m=2026-10";
    listarGastos.mockResolvedValue({ data: [GASTO], error: null });
    await montar();
    expect(listarGastos).toHaveBeenLastCalledWith({
      categoriaId: "k1",
      rango: { desde: "2026-10-01", hasta: "2026-11-01" },
    });
    expect(boton("Envases")!.getAttribute("aria-pressed")).toBe("true");

    act(() => root!.unmount());
    el!.remove();
    query = "m=basura";
    await montar();
    expect(listarGastos).toHaveBeenLastCalledWith({ categoriaId: undefined, rango: undefined });
  });

  it("una categoría de la URL que no existe se ignora (no deja la lista vacía) cuando las categorías cargaron", async () => {
    query = "c=borrada";
    listarGastos.mockResolvedValue({ data: [GASTO], error: null });
    await montar();
    expect(listarGastos).toHaveBeenCalledTimes(1);
    expect(listarGastos).toHaveBeenLastCalledWith({ categoriaId: undefined, rango: undefined });
    expect(boton("Todas")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("si las categorías fallan, se respeta la categoría de la URL", async () => {
    query = "c=k1";
    listarCategorias.mockResolvedValue({ data: [], error: "boom" });
    listarGastos.mockResolvedValue({ data: [GASTO], error: null });
    await montar();
    expect(listarGastos).toHaveBeenLastCalledWith({ categoriaId: "k1", rango: undefined });
  });

  it("un mes sin gastos deja el selector a la vista (celular y escritorio) para cambiar de mes", async () => {
    query = "m=2026-07";
    listarGastos.mockResolvedValue({ data: [], error: null });
    await montar();
    expect(texto()).toContain("No hay gastos que coincidan con el filtro.");
    expect(document.querySelectorAll('input[aria-label="Filtrar por mes"]')).toHaveLength(2);
  });

  it("también con la lista caída se puede cambiar de mes, y no hay Total", async () => {
    listarGastos.mockResolvedValue({ data: [], error: "No se pudo cargar la lista de gastos." });
    await montar();
    expect(document.querySelectorAll('input[aria-label="Filtrar por mes"]')).toHaveLength(2);
    expect(texto()).not.toContain("Total");
  });

  it("una tabla con sus columnas, encabezados de mes, filas-link, 'Sin factura' y Total de lo filtrado", async () => {
    listarGastos.mockResolvedValue({
      data: [GASTO, { ...GASTO, id: "g2", fecha: "2025-03-09", monto_centavos: 2500, imagen_path: "x.pdf" }],
      error: null,
    });
    await montar();
    expect([...document.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual([
      "Fecha",
      "Concepto",
      "Medio",
      "Quién",
      "Factura",
      "Monto",
    ]);
    expect([...document.querySelectorAll('th[scope="colgroup"]')].map((th) => th.textContent)).toHaveLength(2);
    expect(texto()).toContain("MARZO 2025");
    expect(texto()).toContain("9 mar 2025");
    // Toda la fila lleva al gasto; en el teclado entra una sola vez.
    const links = [...document.querySelectorAll('tbody a[href="/gastos/g1"]')];
    expect(links).toHaveLength(6);
    expect(links.filter((a) => a.getAttribute("tabindex") !== "-1")).toHaveLength(1);
    // Una vez en su columna y otra en la sublínea de angosto (se ve una sola).
    expect(texto().match(/Sin factura/g)).toHaveLength(2);
    expect(document.querySelector("tfoot")!.textContent).toBe(`Total (todos los meses)${formatCentavos(152500)}`);
  });

  it("con un mes elegido la fila de abajo dice 'Total'", async () => {
    query = "m=2026-11";
    listarGastos.mockResolvedValue({ data: [GASTO], error: null });
    await montar();
    expect(document.querySelector("tfoot")!.textContent).toBe(`Total${formatCentavos(150000)}`);
  });
});
