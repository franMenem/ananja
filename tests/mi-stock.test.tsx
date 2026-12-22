// Tabla de botellas de /mi por fecha de entrega y qué se ve cuando falla cada
// lectura. Datos inventados.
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

import { MiInicioVista, type ErroresMi, type StockProductoMi } from "@/components/mi/inicio-vista";
import { leerStockCobradoConMargen } from "@/lib/data/mi";
import { armarTablaPorEntrega } from "@/lib/dominio/mi-stock";

const tramo = (id: string, fecha: string, quedan: number, costoCentavos: number | null = 1000) => ({
  entregaItemId: id,
  fecha,
  quedan,
  costoCentavos,
  sugeridoCentavos: null,
});

const STOCK: StockProductoMi[] = [
  { id: "a", nombre: "Chico", enPoder: 9, tramos: [tramo("1", "2025-11-02", 2), tramo("2", "2026-03-04", 3), tramo("3", "2026-05-06", 4)] },
  { id: "b", nombre: "Grande", enPoder: 7, tramos: [tramo("4", "2026-03-04", 6, null), tramo("5", "2026-07-08", 1)] },
  { id: "c", nombre: "Vacío", enPoder: 0, tramos: [] },
];

describe("armarTablaPorEntrega", () => {
  it("3 fechas como máximo, de la más vieja a la más nueva, y el resto en 'Antes'", () => {
    const t = armarTablaPorEntrega(STOCK);
    expect(t.columnas.map((c) => c.fecha)).toEqual([null, "2026-03-04", "2026-05-06", "2026-07-08"]);
    expect(t.filas.map((f) => [f.id, ...f.celdas, f.tengo])).toEqual([
      ["a", 2, 3, 4, 0, 9],
      ["b", 0, 6, 0, 1, 7],
    ]);
    expect(t.totales).toEqual([2, 9, 4, 1]);
    expect(t.totalTengo).toBe(16);
  });

  it("'Tengo' es siempre lo de v_stock_revendedor; lo que no tiene entrega va a 'Antes'", () => {
    const t = armarTablaPorEntrega([{ id: "a", nombre: "Chico", enPoder: 5, tramos: [tramo("1", "2026-01-01", 3)] }]);
    expect(t.columnas.map((c) => c.fecha)).toEqual([null, "2026-01-01"]);
    expect(t.filas[0].celdas).toEqual([2, 3]);
    expect(t.filas[0].tengo).toBe(5);
  });

  it("si las entregas suman más que 'Tengo', queda solo 'Tengo'", () => {
    const t = armarTablaPorEntrega([{ id: "a", nombre: "Chico", enPoder: 2, tramos: [tramo("1", "2026-01-01", 3)] }]);
    expect(t.columnas).toEqual([]);
    expect(t.totalTengo).toBe(2);
  });

  it("sin entregas leídas, solo 'Tengo'; sin 'Tengo' leído, va como desconocido", () => {
    expect(armarTablaPorEntrega(STOCK, { conFechas: false }).columnas).toEqual([]);
    const t = armarTablaPorEntrega(STOCK, { conTengo: false });
    expect(t.filas.map((f) => f.tengo)).toEqual([null, null]);
    expect(t.totalTengo).toBeNull();
  });
});

const BASE = {
  nombre: "Rosa",
  debeCentavos: 100000,
  pendienteCentavos: 0,
  encargadoNombre: "Nélida",
  valorEnPoderCentavos: 345600,
  valorEnPoderDestino: "Nélida",
  stock: STOCK,
  movimientos: [],
  ventas: [],
  periodoActual: "2026-10",
};

const ver = (errores: ErroresMi = {}, extra: Partial<Parameters<typeof MiInicioVista>[0]> = {}) =>
  renderToStaticMarkup(<MiInicioVista {...BASE} {...extra} errores={errores} />);

describe("MiInicioVista: tabla por fecha de entrega", () => {
  it("columnas por entrega, año solo si no es el actual, y nota", () => {
    const html = ver({}, { stock: [STOCK[0]] });
    expect(html).toContain("2 nov 2025");
    expect(html).toContain("4 mar<");
    expect(html).toContain("Tengo");
    expect(html).toContain("Cuándo te las entregaron. Primero salen las más viejas.");
    expect(html).toContain("Cuánto pagás por cada una");
    expect(html).toContain("le vas a deber a Nélida");
  });

  it("nunca habla del pedido ni del lote", () => {
    expect(ver()).not.toMatch(/pedido|\blotes?\b/i);
  });
});

describe("MiInicioVista: una lectura que falla nunca se ve como cero", () => {
  it("botellas: '—' y aviso", () => {
    const html = ver({ stock: true });
    expect(html).toContain("Tenés — botellas");
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("No tenés botellas ahora");
  });

  it("catálogo: el total se ve igual y hay aviso", () => {
    const html = ver({ productos: true }, { stock: [], totalBotellas: 16 });
    expect(html).toContain("Tenés 16 botellas");
    expect(html).toContain("No se pudieron cargar los tamaños.");
    expect(html).not.toContain("No tenés botellas ahora");
    expect(html).not.toContain("Todavía no hay productos cargados.");
  });

  it("entregas: solo 'Tengo', sin 'Cuánto pagás'", () => {
    const html = ver({ entregas: true });
    expect(html).toContain("No se pudo cargar cuándo te las entregaron.");
    expect(html).not.toContain("Entrega ");
    expect(html).not.toContain("Cuánto pagás por cada una");
    expect(html).toContain("Tengo");
  });

  it("precios: '—' en la línea, sin decir que no hay precio", () => {
    const html = ver({ precios: true });
    expect(html).toContain("le debés — c/u");
    expect(html).not.toContain("todavía no te asignó precio");
  });

  it("valor en poder: 'le vas a deber a Nélida —'", () => {
    const html = ver({ valorStock: true }, { valorEnPoderCentavos: 0 });
    expect(html).toMatch(/le vas a deber a Nélida <span[^>]*>—</);
  });

  it("margen: la cifra sin nombrar a quién", () => {
    const html = ver({ margen: true });
    expect(html).toContain("vas a deber <span");
    expect(html).not.toContain("le vas a deber");
    expect(html).toContain("No se pudo saber a quién");
  });

  it("encargado: no nombra a nadie, tampoco a Ananja", () => {
    const html = ver(
      { encargado: true },
      {
        encargadoNombre: null,
        valorEnPoderDestino: null,
        pendienteCentavos: 100000,
        movimientos: [
          { id: "m", origen: "pago", estado: "pendiente", fecha: "2026-10-02", medioPago: "efectivo", montoCentavos: 100000, motivoRechazo: null, destinoTexto: "Un encargado de Ananja" },
        ] as never,
      },
    );
    expect(html).not.toMatch(/Ananja|Nélida/);
    expect(html).toContain("No se pudo cargar tu encargado.");
    expect(html).not.toContain("No tenés encargado");
    expect(html).toContain("falta que te lo confirmen");
    expect(html).toContain(">Pagar<");
  });

  it("deuda: '—', sin pastillas y con el botón de pagar", () => {
    const html = ver({ deuda: true }, { debeCentavos: 0 });
    expect(html).toContain("No se pudo cargar tu deuda.");
    expect(html).not.toContain("Al día");
    expect(html).toContain("Pagarle a Nélida");
  });

  it("pagos: sin 'Al día', sin 'Todavía no registraste pagos'", () => {
    const html = ver({ pagos: true }, { debeCentavos: 0 });
    expect(html).toContain("Por confirmar: no se pudo leer.");
    expect(html).not.toContain("Al día");
    expect(html).not.toContain("Todavía no registraste pagos.");
    expect(ver({ rendiciones: true })).not.toContain("Todavía no registraste pagos.");
  });

  it("ventas: 'Este mes ganaste —'", () => {
    const html = ver({ ventas: true, entregas: true });
    expect(html).toMatch(/Este mes ganaste<\/span><span[^>]*>—</);
  });

  it("feria: aviso en lugar de la tarjeta", () => {
    expect(ver({ feria: true })).toContain("No se pudo cargar la feria.");
  });
});

describe("leerStockCobradoConMargen", () => {
  it("con error devuelve el error, no 'sin margen' a secas", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const supabase = { rpc: async () => ({ data: null, error: { code: "XX000", message: "falla" } }) };
    const r = await leerStockCobradoConMargen(supabase as never, "v");
    expect(r.error).toBeTruthy();
    vi.restoreAllMocks();
  });
});
