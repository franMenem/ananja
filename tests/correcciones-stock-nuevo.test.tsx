// "Cargar movimiento": que fallen solo los costos no es no poder leer los pedidos.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const leer = vi.fn();

vi.mock("@/lib/data/lotes", () => ({ leerLotesConStock: () => leer() }));
vi.mock("@/lib/data/stock", () => ({ listarProductos: async () => ({ data: [] }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/components/stock/movimiento-form", () => ({
  MovimientoForm: ({ errorLotes }: { errorLotes: boolean }) => <p>errorLotes={String(errorLotes)}</p>,
}));

import Pagina from "@/app/(app)/stock/nuevo/page";

const pintar = async () =>
  renderToStaticMarkup(
    await Pagina({ searchParams: Promise.resolve({ tipo: "egreso" }), params: Promise.resolve({}) }),
  );

describe("stock/nuevo", () => {
  it("falla solo de costos, sin pedidos con stock: no dice que no se leyeron", async () => {
    leer.mockResolvedValue({ data: [], error: { message: "costos" }, errorStock: null });
    expect(await pintar()).toContain("errorLotes=false");
  });

  it("falla de la lectura de stock: avisa", async () => {
    leer.mockResolvedValue({ data: [], error: { message: "x" }, errorStock: { message: "x" } });
    expect(await pintar()).toContain("errorLotes=true");
  });
});
