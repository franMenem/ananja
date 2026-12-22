// `/mi/ventas` y `/mi/ganancia` en tabla: fila de mes, totales y lecturas
// fallidas. Las páginas reales, con un Supabase falso. Datos inventados.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/mi/ventas",
  useSearchParams: () => new URLSearchParams(),
}));

const venta = (id: string, fecha: string, cantidad: number, precio: number | null) => ({
  id,
  grupo_id: id,
  producto_id: "p1",
  cantidad,
  precio_venta_centavos: precio,
  precio_costo_centavos: 60000,
  fecha,
  medio_pago: precio === null ? null : "efectivo",
});

let caidas = new Set<string>();
const DATOS: Record<string, unknown[]> = {
  ventas_revendedor: [venta("a", "2026-10-05", 2, 100000), venta("b", "2026-10-04", 1, null), venta("c", "2026-09-01", 3, 90000)],
  v_productos_publicos: [{ id: "p1", nombre: "Aceite 500 ml", presentacion_ml: 500 }],
  pagos_revendedor: [],
  rendiciones: [],
  v_deuda_vendedor: [{ saldo_centavos: 0 }],
};

function consulta(tabla: string) {
  const resultado = (una: boolean) =>
    caidas.has(tabla)
      ? { data: null, error: { message: "falla" } }
      : { data: una ? (DATOS[tabla]?.[0] ?? null) : DATOS[tabla], error: null };
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "range"]) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve(resultado(true));
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(resultado(false)).then(ok);
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: consulta, rpc: async () => ({ data: [], error: null }) }),
}));
vi.mock("@/lib/sesion-actual", () => ({ sesionActual: async () => ({ vendedor: { id: "v1", nombre: "Rosa" } }) }));

import MiGananciaPage from "@/app/(mi)/mi/ganancia/page";
import MisVentasPage from "@/app/(mi)/mi/ventas/page";

const pintar = async (pagina: () => Promise<React.ReactElement>) =>
  renderToStaticMarkup(await pagina()).replaceAll(" ", " ");

beforeEach(() => {
  caidas = new Set();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("/mi/ventas", () => {
  it("fila de grupo por mes con su total y las ventas sin precio; Total de lo filtrado", async () => {
    const html = await pintar(MisVentasPage);
    const [, octubre, septiembre, pie] = html.split(/<tbody>|<tfoot>/);
    expect(octubre).toContain("Octubre 2026");
    expect(octubre).toContain("1 sin precio cargado");
    expect(octubre).toContain("$ 2.000,00");
    expect(octubre).toContain("Cargar precio");
    expect(septiembre).toContain("Septiembre 2026");
    expect(septiembre).toContain("$ 2.700,00");
    expect(septiembre).not.toContain("sin precio");
    expect(pie).toContain("6 botellas");
    expect(pie).toContain("1 sin precio cargado");
    expect(pie).toContain("$ 4.700,00");
  });

  it("ventas caídas: solo el aviso y el botón, sin totales ni 'no hay ventas'", async () => {
    caidas = new Set(["ventas_revendedor"]);
    const html = await pintar(MisVentasPage);
    expect(html).toContain("No se pudieron cargar tus ventas.");
    expect(html).toContain("Registré una venta");
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Filtrar");
    expect(html).not.toContain("Todavía no cargaste ventas.");
    expect(html).not.toContain("$");
  });

  it("tamaños caídos: aviso y sin el desglose por tamaño", async () => {
    caidas = new Set(["v_productos_publicos"]);
    const html = await pintar(MisVentasPage);
    expect(html).toContain("No se pudieron cargar los tamaños.");
    expect(html).not.toContain("<li");
    expect(html).toContain("$ 4.700,00");
  });
});

describe("/mi/ganancia", () => {
  it("Por mes con Total", async () => {
    const html = await pintar(MiGananciaPage);
    const pie = html.split("<tfoot>")[1].split("</tfoot>")[0];
    expect(pie).toContain("$ 4.700,00");
    expect(pie).toContain("$ 3.000,00");
    expect(pie).toContain("$ 1.700,00");
    expect(html).toContain("El total no cuenta 1 botella sin precio de venta.");
    expect(html).toContain("Al día");
  });

  it("ventas caídas: '—' y aviso, sin $0 de ganancia ni 'Todavía no hay ventas'", async () => {
    caidas = new Set(["ventas_revendedor"]);
    const html = await pintar(MiGananciaPage);
    const ganancia = html.split("Lo que debés")[0];
    expect(ganancia).toContain("No se pudieron cargar tus ventas.");
    expect(ganancia).toContain("—");
    expect(ganancia).not.toContain("$");
    expect(ganancia).not.toContain("Todavía no hay ventas");
    expect(ganancia).not.toContain("<table");
  });

  it.each(["pagos_revendedor", "rendiciones"])("%s caídos: aviso en 'Tus pagos'", async (tabla) => {
    caidas = new Set([tabla]);
    const html = await pintar(MiGananciaPage);
    expect(html).toContain("No se pudieron cargar tus pagos.");
    expect(html).not.toContain("Todavía no registraste pagos.");
  });

  it("pagos caídos: ni 'Al día' ni 'por confirmar'", async () => {
    caidas = new Set(["pagos_revendedor"]);
    const html = await pintar(MiGananciaPage);
    expect(html).not.toContain("Al día");
    expect(html).not.toContain("por confirmar");
  });

  it("deuda caída: '—' y aviso, sin 'Al día'", async () => {
    caidas = new Set(["v_deuda_vendedor"]);
    const html = await pintar(MiGananciaPage);
    const debes = html.split("Lo que debés")[1].split("Tus pagos")[0];
    expect(debes).toContain("No se pudo cargar tu deuda.");
    expect(debes).toContain("—");
    expect(debes).not.toContain("$");
    expect(debes).not.toContain("Al día");
  });
});
