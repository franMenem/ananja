// @vitest-environment jsdom
// Ventas, Pagos informados, detalle de venta y ficha de cliente en tablas.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  notFound: () => {
    throw new Error("NO_EXISTE");
  },
}));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/storage", () => ({
  getSignedUrl: async () => null,
  getSignedUrls: async () => ({}),
  esPathPdf: () => false,
}));

// --- Supabase de mentira: filas por tabla, filtros eq/in y range reales. ---
type Fila = Record<string, unknown>;
const base: { tablas: Record<string, Fila[]>; caidas: Set<string>; pedidosIn: number[] } = {
  tablas: {},
  caidas: new Set(),
  pedidosIn: [],
};
function consulta(tabla: string) {
  let filas = [...(base.tablas[tabla] ?? [])];
  let rango: [number, number] | null = null;
  const resultado = () => {
    if (base.caidas.has(tabla)) return { data: null, error: { message: "sin red" } };
    return { data: rango ? filas.slice(rango[0], rango[1] + 1) : filas, error: null };
  };
  const paso = {
    select: () => paso,
    order: () => paso,
    eq: (col: string, v: unknown) => {
      filas = filas.filter((f) => f[col] === v);
      return paso;
    },
    in: (col: string, v: unknown[]) => {
      base.pedidosIn.push(v.length);
      filas = filas.filter((f) => v.includes(f[col]));
      return paso;
    },
    range: (a: number, b: number) => {
      rango = [a, b];
      return paso;
    },
    maybeSingle: async () => {
      const r = resultado();
      return { ...r, data: r.data?.[0] ?? null };
    },
    then: (ok: (v: unknown) => unknown) => Promise.resolve(resultado()).then(ok),
  };
  return paso;
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: consulta }) }));

import FichaCliente from "@/app/(app)/clientes/[id]/page";
import DetalleVenta from "@/app/(app)/comprobantes/[id]/page";
import { ComprobantesList, type ComprobanteRow } from "@/components/comprobantes-list";
import { PagosRevendedorList, type PagoRevendedorItem } from "@/components/comprobantes/pagos-revendedor-list";
import { PagosTab } from "@/components/comprobantes/pagos-tab";
import { VentasTab } from "@/components/comprobantes/ventas-tab";
import { listarCobrosDeComprobantes, listarSaldosDeComprobantes } from "@/lib/data/clientes";
import { filasDeCobros, totalMontos, totalPagos } from "@/lib/dominio/ventas-tabla";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;
async function montar(nodo: React.ReactElement) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(nodo));
}
const boton = (t: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === t)!;
const texto = () => document.body.textContent ?? "";
const pie = () => document.querySelector("tfoot")?.textContent?.replace(/\s/g, " ") ?? "";
/** Lo que se ve en ancho: sin lo que solo aparece en celular. */
const html = (s: string) => {
  const d = document.createElement("div");
  d.innerHTML = s;
  d.querySelectorAll('[class*="@md:hidden"]').forEach((e) => e.remove());
  return d;
};
/** Texto de una tabla por su `aria-label`, con espacios normales. */
const tabla = (d: HTMLElement, nombre: string) =>
  d.querySelector(`section[aria-label="${nombre}"]`)?.textContent?.replace(/\s/g, " ") ?? null;
const limpio = (d: HTMLElement) => d.textContent!.replace(/\s/g, " ");

const ID = "00000000-0000-4000-8000-00000000000a";

function venta(n: number, extra: Fila = {}): Fila {
  return {
    id: `v${n}`,
    cliente_id: ID,
    monto_centavos: 100000,
    cobrado_centavos: 30000,
    medio_pago: "banco",
    fecha: "2020-03-04",
    imagen_path: null,
    nota: null,
    vendedores: { nombre: "Persona Inventada" },
    clientes: { id: ID, nombre: "Cliente Inventado" },
    comprobante_items: [
      { cantidad: 2, productos: { nombre: "x", presentacion_ml: 500 }, lotes_produccion: { fecha: "2020-02-01" } },
    ],
    ...extra,
  };
}

beforeEach(() => {
  base.tablas = {};
  base.caidas = new Set();
  base.pedidosIn = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  el?.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("funciones de las tablas", () => {
  const pagos = [
    { montoCentavos: 100, estado: "confirmado" as const },
    { montoCentavos: 20, estado: "pendiente" as const },
    { montoCentavos: 3, estado: "rechazado" as const },
  ];
  it("el total de pagos deja afuera los rechazados", () => {
    expect(totalPagos(pagos, "todos")).toEqual({ etiqueta: "Total sin rechazados", centavos: 120 });
    expect(totalPagos(pagos.slice(1, 2), "pendiente")).toEqual({ etiqueta: "Total", centavos: 20 });
    expect(totalPagos(pagos.slice(0, 1), "confirmado")).toEqual({ etiqueta: "Total", centavos: 100 });
    expect(totalPagos(pagos.slice(2), "rechazado")).toEqual({ etiqueta: "Total rechazado", centavos: 3 });
  });
  it("cobros más lo cobrado al vender suman lo cobrado, más nuevos primero", () => {
    const filas = filasDeCobros(
      [
        { id: "a", fecha: "2020-01-02", medio_pago: "banco", cobrado_centavos: 500 },
        { id: "b", fecha: "2020-01-09", medio_pago: "efectivo", cobrado_centavos: 0 },
      ],
      [{ id: "c", comprobante_id: "b", monto_centavos: 70, medio_pago: "banco", fecha: "2020-01-10" }],
    );
    expect(filas.map((f) => [f.clave, f.cobroId])).toEqual([
      ["c", "c"],
      ["venta-a", null],
    ]);
    expect(totalMontos(filas)).toBe(570);
  });
});

const fila = (n: number, extra: Partial<ComprobanteRow> = {}): ComprobanteRow => ({
  id: `v${n}`,
  montoCentavos: 100000,
  debeCentavos: 0,
  medioPago: "banco",
  fecha: "2020-03-04",
  isPdf: false,
  tieneImagen: false,
  signedUrl: null,
  cantidadesLabel: "2×500 ml",
  vendedorNombre: "Persona Inventada",
  clienteNombre: "Cliente Inventado",
  ...extra,
});

describe("lista de ventas", () => {
  it("columnas, grupo por mes, total de lo filtrado y filas que llevan al detalle", async () => {
    await montar(
      createElement(ComprobantesList, {
        rows: [fila(1), fila(2, { medioPago: "efectivo", montoCentavos: 50000, debeCentavos: 1000 })],
      }),
    );
    expect([...document.querySelectorAll("thead th")].map((t) => t.textContent)).toEqual([
      "Fecha",
      "Venta",
      "Medio",
      "Monto",
      "Estado",
    ]);
    expect(texto()).toContain("Marzo 2020");
    expect(texto()).toContain("4 mar 2020");
    expect(texto()).toContain("Sin comprobante");
    expect(pie()).toContain("$ 1.500,00");
    expect(document.querySelectorAll('a[href="/comprobantes/v1"]')).toHaveLength(5); // una por columna
    expect([...document.querySelectorAll("a")].every((a) => a.dataset.prefetch === "false")).toBe(true);
    await act(async () => boton("Efectivo").click());
    expect(pie()).toContain("$ 500,00");
    await act(async () => boton("Mercado Pago").click());
    expect(texto()).toContain("No hay ventas con ese medio de pago.");
    expect(document.querySelector("tfoot")).toBeNull();
  });

  it("sin el saldo no dice 'Cobrado' ni 'Debe'", async () => {
    await montar(createElement(ComprobantesList, { rows: [fila(1, { debeCentavos: null })] }));
    const cuerpo = document.querySelector("tbody")!.textContent!;
    expect(cuerpo).not.toContain("Cobrado");
    expect(cuerpo).not.toMatch(/Debe\s\$/);
    expect(cuerpo).toContain("—");
  });

  it("con las ventas caídas no hay $0 ni 'Todavía no cargaste'", async () => {
    base.caidas.add("comprobantes");
    const d = html(renderToStaticMarkup(await VentasTab()));
    expect(d.querySelector('[role="alert"]')?.textContent).toBe("No se pudo cargar la lista de ventas.");
    expect(d.textContent).not.toContain("Todavía no cargaste");
    expect(d.textContent).not.toContain("$");
    expect(d.textContent).not.toContain("registro");
    expect(d.textContent).toContain("+ Cargar venta");
  });

  it("con el saldo caído avisa y deja la lista", async () => {
    base.tablas.comprobantes = [venta(1)];
    base.caidas.add("v_saldo_comprobante");
    const d = html(renderToStaticMarkup(await VentasTab()));
    expect(d.querySelector('[role="alert"]')?.textContent).toBe("No se pudo cargar el saldo de las ventas.");
    expect(d.querySelector("tbody")!.textContent).not.toContain("Cobrado");
  });
});

const pago = (n: number, extra: Partial<PagoRevendedorItem>): PagoRevendedorItem => ({
  id: `p${n}`,
  quienPago: "Alguien Inventado",
  destino: "Otra Persona",
  montoCentavos: 100000,
  medioPago: "efectivo",
  fecha: "2020-03-04",
  informadoEn: "2020-03-04T12:00:00Z",
  estado: "confirmado",
  estadoLabel: "Confirmado",
  resueltoPor: null,
  resueltoEn: null,
  motivoRechazo: null,
  nota: null,
  imagenPath: null,
  isPdf: false,
  signedUrl: null,
  ...extra,
});

describe("pagos informados", () => {
  it("el total cambia de nombre con el filtro y no suma rechazados", async () => {
    await montar(
      createElement(PagosRevendedorList, {
        rows: [
          pago(1, {}),
          pago(2, { estado: "rechazado", estadoLabel: "Rechazado", montoCentavos: 7000, motivoRechazo: "no llegó" }),
        ],
      }),
    );
    expect(pie()).toContain("Total sin rechazados");
    expect(pie()).toContain("$ 1.000,00");
    expect(texto()).toContain("Motivo: no llegó");
    expect(document.querySelector('a[href="/tareas/pagos/p1"]')).not.toBeNull();
    await act(async () => boton("Rechazados").click());
    expect(pie()).toContain("Total rechazado");
    expect(pie()).toContain("$ 70,00");
  });

  it("con error no hay contador ni total", async () => {
    base.caidas.add("pagos_revendedor");
    const d = html(renderToStaticMarkup(await PagosTab()));
    expect(d.querySelector('[role="alert"]')).not.toBeNull();
    expect(d.textContent).not.toContain("0 pagos");
    expect(d.querySelector("tfoot")).toBeNull();
  });
});

const detalle = async () =>
  html(
    renderToStaticMarkup(
      await DetalleVenta({ params: Promise.resolve({ id: "v1" }), searchParams: Promise.resolve({}) }),
    ),
  );

describe("detalle de venta", () => {
  beforeEach(() => {
    base.tablas.comprobantes = [venta(1)];
    base.tablas.v_saldo_comprobante = [{ comprobante_id: "v1", cobrado_total_centavos: 50000, deuda_centavos: 50000 }];
    base.tablas.cobros = [
      { id: "c1", comprobante_id: "v1", monto_centavos: 20000, medio_pago: "efectivo", fecha: "2020-03-09", nota: "seña" },
    ];
  });

  it("ítems y cobros en tablas; el total de cobros iguala lo cobrado", async () => {
    const d = await detalle();
    expect(tabla(d, "Qué se vendió")).toContain("500 ml1 feb 20202");
    expect(tabla(d, "Cobros")).toContain("Al momento de la venta");
    expect(tabla(d, "Cobros")).toContain("seña");
    expect(tabla(d, "Cobros")).toMatch(/Total\$ 500,00/);
    expect(limpio(d)).toContain("$ 500,00Debe $ 500,00");
    expect(d.textContent).toContain("Registrar cobro");
    expect(d.textContent).toContain("Volver a ventas");
    // Solo el cobro posterior se puede borrar.
    expect([...d.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Eliminar", "Eliminar"]);
  });

  it("sin el saldo no aparece como pagada ni deja cobrar o eliminar la venta", async () => {
    base.caidas.add("v_saldo_comprobante");
    const d = await detalle();
    expect(limpio(d)).toContain("Cobrado / Debe—");
    expect(d.textContent).not.toContain("Registrar cobro");
    expect([...d.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Eliminar"]); // el del cobro
    expect(d.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("sin los cobros el total es '—' y no deja cobrar ni eliminar", async () => {
    base.caidas.add("cobros");
    const d = await detalle();
    expect(tabla(d, "Cobros")).toMatch(/Total—/);
    expect(d.textContent).not.toContain("Registrar cobro");
    expect(d.querySelectorAll("button")).toHaveLength(0);
  });

  it("con la venta ilegible avisa; si no existe, 404", async () => {
    base.caidas.add("comprobantes");
    expect((await detalle()).querySelector('[role="alert"]')?.textContent).toBe("No se pudo cargar la venta.");
    base.caidas.clear();
    base.tablas.comprobantes = [];
    await expect(detalle()).rejects.toThrow("NO_EXISTE");
  });
});

const ficha = async () =>
  html(
    renderToStaticMarkup(
      await FichaCliente({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({}) }),
    ),
  );

describe("ficha de cliente", () => {
  beforeEach(() => {
    base.tablas.clientes = [{ id: ID, nombre: "Cliente Inventado", activo: true }];
    base.tablas.comprobantes = [venta(1), venta(2, { cobrado_centavos: 100000 })];
    base.tablas.v_deuda_cliente = [
      { cliente_id: ID, vendido_centavos: 200000, cobrado_centavos: 150000, deuda_centavos: 50000 },
    ];
    base.tablas.v_saldo_comprobante = [
      { comprobante_id: "v1", deuda_centavos: 50000 },
      { comprobante_id: "v2", deuda_centavos: 0 },
    ];
    base.tablas.cobros = [
      { id: "c1", comprobante_id: "v1", monto_centavos: 20000, medio_pago: "efectivo", fecha: "2020-03-09", nota: null, created_at: "2020-03-09" },
    ];
  });

  it("ventas y cobros con sus totales; el de cobros iguala 'Cobrado'", async () => {
    const d = await ficha();
    expect(tabla(d, "Ventas")).toContain("FechaBotellasVendióMedioMontoDebe");
    expect(tabla(d, "Ventas")).toMatch(/Total\$ 2\.000,00\$ 500,00$/);
    expect(tabla(d, "Cobros")).toMatch(/Total\$ 1\.500,00$/);
    expect(limpio(d)).toContain("Cobrado$ 1.500,00");
    expect(d.textContent).toContain("Registrar cobro");
  });

  it("con el resumen caído no dice $0 ni 'Al día' (arriba) ni ofrece cobrar", async () => {
    base.caidas.add("v_deuda_cliente");
    const d = await ficha();
    expect(limpio(d)).toContain("Debe—");
    expect(limpio(d)).toContain("Vendido—Cobrado—");
    expect(d.querySelector('section[aria-label="Cuánto debe"]')!.textContent).not.toContain("Al día");
    expect(d.textContent).not.toContain("Registrar cobro");
  });

  it("sin las ventas no hay filas ni 'Todavía no'", async () => {
    base.caidas.add("comprobantes");
    const d = await ficha();
    expect(d.textContent).not.toContain("todavía no tiene");
    expect(d.textContent).not.toContain("Todavía no hay cobros");
    expect(tabla(d, "Ventas")).toBeNull();
    expect(tabla(d, "Cobros")).toMatch(/Total—$/);
    expect(d.textContent).not.toContain("Registrar cobro");
  });

  it("sin los cobros quedan las filas al momento de la venta y total '—'", async () => {
    base.caidas.add("cobros");
    const d = await ficha();
    expect(tabla(d, "Cobros")).toContain("Al momento de la venta");
    expect(tabla(d, "Cobros")).toMatch(/Total—$/);
    expect(d.textContent).not.toContain("Registrar cobro");
  });

  it("sin los saldos la columna Debe y su total son '—'", async () => {
    base.caidas.add("v_saldo_comprobante");
    const d = await ficha();
    expect(tabla(d, "Ventas")).not.toContain("Al día");
    expect(tabla(d, "Ventas")).toMatch(/Total\$ 2\.000,00—$/);
    expect(d.textContent).not.toContain("Registrar cobro");
  });

  it("con el cliente ilegible avisa en vez de 404", async () => {
    base.caidas.add("clientes");
    expect((await ficha()).querySelector('[role="alert"]')?.textContent).toBe("No se pudo cargar el cliente.");
  });
});

describe("celular", () => {
  it("lo que no es fecha y plata va en la sublínea y sus columnas se ocultan", async () => {
    await montar(createElement(ComprobantesList, { rows: [fila(1, { debeCentavos: 1000 })] }));
    const [primera, ...resto] = [...document.querySelector("tbody tr:last-child")!.children];
    for (const t of ["Cliente Inventado", "2×500 ml · Persona Inventada", "Banco", "Sin comprobante"]) {
      expect(primera.textContent).toContain(t);
    }
    const visibles = resto.filter((c) => !c.className.includes("@max-md:hidden"));
    expect(visibles).toHaveLength(1);
    expect(visibles[0].textContent!.replace(/\s/g, " ")).toContain("$ 1.000,00Debe $ 10,00");
  });
});

describe("más de 100 ventas de un cliente", () => {
  const ids = Array.from({ length: 250 }, (_, i) => `v${i}`);
  const supabase = { from: consulta } as never;

  it("pide saldos y cobros en tandas de 100 y los junta ordenados", async () => {
    base.tablas.v_saldo_comprobante = ids.map((id) => ({ comprobante_id: id, deuda_centavos: 1 }));
    base.tablas.cobros = ids.map((id, i) => ({
      id: `c${i}`,
      comprobante_id: id,
      fecha: `2020-01-${String((i % 28) + 1).padStart(2, "0")}`,
      created_at: "2020-01-01",
    }));
    expect((await listarSaldosDeComprobantes(supabase, ids)).data).toHaveLength(250);
    const { data } = await listarCobrosDeComprobantes(supabase, ids);
    expect(data).toHaveLength(250);
    expect(data.map((c) => c.fecha)).toEqual([...data.map((c) => c.fecha)].sort().reverse());
    expect(Math.max(...base.pedidosIn)).toBe(100);
  });

  it("si falla la lectura no devuelve una parte", async () => {
    base.caidas.add("cobros");
    expect(await listarCobrosDeComprobantes(supabase, ids)).toMatchObject({ data: [], error: expect.any(String) });
  });
});
