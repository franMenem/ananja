// @vitest-environment jsdom
// Tablas de la coordinadora (ficha y `/mi`) y sus lecturas caídas. Datos inventados.
import type { SupabaseClient } from "@supabase/supabase-js";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TablaRevendedoras } from "@/components/coordinador/tabla-revendedoras";
import { VentaCoordinador } from "@/components/coordinador/venta-coordinador";
import { CoordinadorHome } from "@/components/mi/coordinador-home";
import { FichaCoordinador, type FichaCoordinadorProps } from "@/components/revendedores/ficha/ficha-coordinador";
import { listarMisRevendedoras } from "@/lib/coordinador";
import { leerLotesConStock, obtenerLotesConStock } from "@/lib/data/lotes";
import { leerMiPlataEnMano } from "@/lib/data/mi";
import { leerPlataEnManoDeTenedor } from "@/lib/data/revendedores";
import type { RevendedoraCoordinador } from "@/lib/dominio/coordinador";
import { totalesDeRevendedoras } from "@/lib/dominio/coordinador-tabla";
import type { Database } from "@/lib/types";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ rpc: async () => ({ data: null, error: { message: "sin red" } }) }),
}));

const fila = (over: Partial<RevendedoraCoordinador> & { id: string }): RevendedoraCoordinador => ({
  nombre: `Inventada ${over.id}`,
  enPoder: 3,
  debeCentavos: 1000,
  valorEnPoderCentavos: 2000,
  ...over,
});

describe("totalesDeRevendedoras", () => {
  it("suma lo que las filas muestran (una deuda que no es positiva es 'Al día' y no resta)", () => {
    expect(totalesDeRevendedoras([fila({ id: "1" }), fila({ id: "2", debeCentavos: -500 })])).toEqual({
      botellas: 6,
      valorCentavos: 4000,
      debeCentavos: 1000,
    });
  });
  it("un dato desconocido deja ese total desconocido", () => {
    expect(totalesDeRevendedoras([fila({ id: "1" }), fila({ id: "2", debeCentavos: null })])).toEqual({
      botellas: 6,
      valorCentavos: 4000,
      debeCentavos: null,
    });
  });
});

type Respuesta = { data: unknown; error: { message: string } | null };

/** Cliente falso: cada tabla contesta lo suyo. */
function cliente(porTabla: Record<string, Respuesta>) {
  const consulta = (tabla: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "range", "maybeSingle"]) q[m] = () => q;
    q.then = (ok: (r: Respuesta) => unknown) =>
      Promise.resolve(porTabla[tabla] ?? { data: [], error: null }).then(ok);
    return q;
  };
  return { from: consulta } as unknown as SupabaseClient<Database>;
}
const falla: Respuesta = { data: null, error: { message: "falló" } };
const personas: Respuesta = { data: [{ id: "r1", nombre: "Inventada Uno" }], error: null };

describe("lecturas", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("si falla la lista no hay revendedoras (null), no una lista vacía", async () => {
    const r = await listarMisRevendedoras(cliente({ vendedores: falla }), "c");
    expect(r.data).toBeNull();
    expect(r.error).toMatch(/No se pudo/);
  });
  it("si falla la deuda, ese dato es null y no 0", async () => {
    const r = await listarMisRevendedoras(cliente({ vendedores: personas, v_deuda_vendedor: falla }), "c");
    expect(r.data![0]).toMatchObject({ debeCentavos: null, enPoder: 0, valorEnPoderCentavos: 0 });
    expect(r.error).toMatch(/No se pudieron/);
  });
  it("plata en mano: error distinto de no tener fila", async () => {
    const conError = cliente({ v_plata_en_manos: falla });
    const sinFila = cliente({ v_plata_en_manos: { data: null, error: null } });
    for (const leer of [(s: SupabaseClient<Database>) => leerPlataEnManoDeTenedor(s, "c"), leerMiPlataEnMano]) {
      expect((await leer(conError)).error).toMatch(/No se pudo/);
      expect(await leer(sinFila)).toEqual({ data: null, error: null });
    }
  });
  it("lotes del depósito: cualquiera de las tres lecturas que falle es error", async () => {
    for (const tabla of ["v_stock_por_lote", "v_costo_lote_item", "v_costo_lote_vigente"]) {
      expect((await leerLotesConStock(cliente({ [tabla]: falla }))).error).toMatch(/No se pudo/);
    }
  });
  it("lotes del depósito: sin costo cargado, costo null; la variante sin error da lo mismo", async () => {
    const base = cliente({
        v_stock_por_lote: { data: [{ lote_id: "l", producto_id: "p", fecha: "2026-01-01", quedan: 4 }], error: null },
        v_costo_lote_vigente: {
          data: [{ lote_id: "l", producto_id: "p", costo_ananja_centavos: 500, tiene_costos: false }],
          error: null,
        },
    });
    const r = await leerLotesConStock(base);
    expect(r.data).toMatchObject([
      { loteId: "l", productoId: "p", fecha: "2026-01-01", quedan: 4, costoAnanjaCentavos: null },
    ]);
    expect(await obtenerLotesConStock(base)).toEqual(r.data);
  });
});

let caja: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  caja = document.createElement("div");
  document.body.append(caja);
  root = createRoot(caja);
});
afterEach(() => {
  act(() => root.unmount());
  caja.remove();
});
const pintar = (nodo: React.ReactNode) => act(async () => root.render(nodo));
const abrir = (texto: string) =>
  act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === texto)!.click());
const hoja = () => document.querySelector('[role="dialog"]')!;

const ficha: FichaCoordinadorProps = {
  coordinadorId: "c",
  coordinadorNombre: "Coordinadora Inventada",
  productos: [],
  lotesAdmin: [],
  ventasPropias: [],
  revendedoras: [],
  anioActual: "2026",
  plataEnManoCentavos: 0,
  entregas: null,
  botellas: null,
};

describe("tabla y pantallas", () => {
  it("la tabla muestra filas y Total", async () => {
    await pintar(
      <TablaRevendedoras
        aria-labelledby="t"
        filas={[fila({ id: "1" }), fila({ id: "2", debeCentavos: 0, enPoder: 4 })]}
      />,
    );
    expect(caja.querySelector("thead")!.textContent).toBe("RevendedoraBotellasValorDebe");
    const pie = [...caja.querySelectorAll("tfoot tr > *")];
    expect(pie[1].textContent).toBe("7");
    expect(caja.querySelector("tbody")!.textContent).toContain("Al día");
  });

  it("ficha sin la lista: nada del equipo como cifra ni como 'no hay'", async () => {
    await pintar(
      <FichaCoordinador
        {...ficha}
        revendedoras={null}
        avisoRevendedoras="No se pudo cargar la lista de revendedoras."
        plataEnManoCentavos={null}
      />,
    );
    const texto = caja.textContent!;
    expect(texto).toContain("No se pudo cargar la lista de revendedoras.");
    expect(texto).toContain("No se pudieron cargar las entregas.");
    expect(texto).toContain("No se pudo cargar la plata en mano.");
    expect(texto).not.toContain("Revendedoras a cargo (");
    expect(texto).not.toContain("ninguna revendedora");
    expect(texto).not.toContain("Todavía no hay entregas");
    expect(texto).not.toContain("Al día");
    expect(texto).not.toContain("$");
  });

  it("/mi sin la plata: se ve '—' y no hay botón para informar depósito", async () => {
    await pintar(
      <CoordinadorHome vendedorId="c" nombre="Inventada" revendedoras={[]} productos={[]} plataEnManoCentavos={null} />,
    );
    expect(caja.textContent).toContain("—");
    expect(caja.textContent).toContain("No se pudo cargar la plata");
    expect(caja.textContent).not.toContain("Avisé que la pasé");
  });

  it("/mi sin la lista: aviso, no 'ninguna revendedora asignada'", async () => {
    await pintar(
      <CoordinadorHome
        vendedorId="c"
        nombre="Inventada"
        revendedoras={null}
        errorRevendedoras="No se pudo cargar la lista de revendedoras."
        productos={[]}
        plataEnManoCentavos={0}
      />,
    );
    expect(caja.textContent).toContain("No se pudo cargar la lista de revendedoras.");
    expect(caja.textContent).not.toContain("ninguna revendedora");
  });

  it.each([
    ["admin", "No se pudo cargar el stock del depósito."],
    ["propia", "No se pudo cargar el catálogo de productos."],
  ] as const)("hoja de venta (%s) con la carga caída: aviso y no 'No hay botellas'", async (modo, error) => {
    await pintar(
      <VentaCoordinador
        coordinadorId="c"
        coordinadorNombre="Inventada"
        productos={[]}
        modo={modo}
        errorCarga={error}
        etiqueta="Abrir"
      />,
    );
    await abrir("Abrir");
    expect(hoja().querySelector('[role="alert"]')!.textContent).toBe(error);
    expect(hoja().textContent).not.toContain("No hay botellas");
  });

  it("hoja propia con los lotes caídos: aviso y no 'No hay botellas'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await pintar(
      <VentaCoordinador
        coordinadorId="c"
        coordinadorNombre="Inventada"
        productos={[{ id: "p", nombre: "Botella 500 ml" }]}
        modo="propia"
        etiqueta="Abrir"
      />,
    );
    await abrir("Abrir");
    expect(hoja().textContent).toContain("No pudimos consultar el stock");
    expect(hoja().textContent).not.toContain("No hay botellas");
  });

  it.each([
    ["lotes", null, "No pudimos consultar el stock"],
    ["productos", "No se pudo cargar el catálogo de productos.", "No se pudo cargar el catálogo"],
  ] as const)("hoja 'Entregar' sin %s: aviso", async (_que, errorProductos, texto) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await pintar(
      <CoordinadorHome
        vendedorId="c"
        nombre="Inventada"
        revendedoras={[fila({ id: "1" })]}
        productos={errorProductos ? [] : [{ id: "p", nombre: "Botella 500 ml", presentacionMl: 500 }]}
        errorProductos={errorProductos}
        plataEnManoCentavos={0}
      />,
    );
    await abrir("Entregar");
    expect([...hoja().querySelectorAll('[role="alert"]')].map((a) => a.textContent).join()).toContain(texto);
    expect(hoja().textContent).not.toContain("Consultando disponible");
  });
});
