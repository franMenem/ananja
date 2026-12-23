// @vitest-environment jsdom
// Cortes en la entrega y la venta de la coordinadora, la venta propia y la
// compra y el ajuste de insumos: reintentar manda lo mismo y no carga dos
// veces. La base es un doble de `guardar_una_vez`. Datos inventados.
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Pedido = { p_clave: string; p_operacion: string; p_args: Record<string, unknown> };

const base = vi.hoisted(() => ({
  /** "corte-guardado" y "corte-perdido": la respuesta no llega. */
  modo: "ok" as "ok" | "corte-guardado" | "corte-perdido",
  guardados: new Map<string, string>(),
  pedidos: [] as Pedido[],
  /** `null`: la lectura de lotes falla. */
  quedan: 10 as number | null,
  lecturas: 0,
  subidas: 0,
  fallaSubida: false,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async (nombre: string, params: unknown) => {
      if (nombre === "lotes_disponibles_coordinador") {
        base.lecturas++;
        if (base.quedan === null) return { data: null, error: { message: "sin red", code: "" } };
        const data = base.quedan > 0 ? [{ lote_id: "l1", fecha: "2026-01-02", quedan: base.quedan }] : [];
        return { data, error: null };
      }
      const pedido = structuredClone(params) as Pedido;
      base.pedidos.push(pedido);
      const hash = JSON.stringify(pedido.p_args);
      const previo = base.guardados.get(pedido.p_clave);
      const corte = { data: null, error: { code: "", message: "TypeError: Failed to fetch" } };
      if (base.modo === "corte-perdido") return corte;
      if (previo !== undefined && previo !== hash) {
        return { data: null, error: { code: "P0001", message: "OPERACION_YA_GUARDADA" } };
      }
      base.guardados.set(pedido.p_clave, hash);
      return base.modo === "corte-guardado" ? corte : { data: { monto_centavos: 500 }, error: null };
    },
  }),
}));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- no va al <a>
  default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/lib/vendedor-actual", () => ({
  useVendedorActual: () => ({ vendedor: { id: "v1", nombre: "Persona" }, loading: false }),
}));
vi.mock("@/lib/data/insumos", () => ({
  listarInsumosActivos: async () => ({
    data: [{ id: "i1", nombre: "Etiqueta inventada", tipo: "etiqueta", unidad: "unidad", activo: true }],
    error: null,
  }),
  listarStockInsumos: async () => ({ data: [{ insumo_id: "i1", stock: 5 }], error: null }),
  envasesConMovimientos: async () => new Set(),
}));
vi.mock("@/lib/foto-compra", () => ({
  validarFotoCompra: () => null,
  subirFotoCompra: async () => {
    if (base.fallaSubida) throw new Error("no subió");
    return `gastos/foto-${++base.subidas}.jpg`;
  },
}));

import { VentaCoordinador } from "@/components/coordinador/venta-coordinador";
import { CoordinadorHome } from "@/components/mi/coordinador-home";
import { VentaForm } from "@/components/mi/venta-form";
import { AjusteInsumoForm } from "@/components/stock/ajuste-insumo-form";
import { CompraFacturaForm } from "@/components/stock/compra-factura-form";
import {
  MENSAJE_CORTE_EDITADO,
  MENSAJE_CORTE_REINTENTAR,
  MENSAJE_SUBIDA_FALLIDA_CON_CORTE,
} from "@/lib/dominio/corte";
import { estaALaVista } from "@/lib/guardados-pendientes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;

beforeEach(() => {
  Object.assign(base, { modo: "ok", quedan: 10, lecturas: 0, subidas: 0, fallaSubida: false });
  base.guardados.clear();
  base.pedidos.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function montar(nodo: ReactElement) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(nodo));
}
const texto = () => document.body.textContent ?? "";
const boton = (nombre: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.startsWith(nombre))!;
const tocar = async (nombre: string) => {
  expect(boton(nombre), `botón ${nombre}`).toBeDefined();
  await act(async () => boton(nombre).click());
};
async function escribir(selector: string, valor: string) {
  const campo = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(campo), "value")!.set!.call(campo, valor);
    campo.dispatchEvent(new Event(campo.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
}
const enviar = () =>
  act(async () => {
    document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
/** El reintento fue idéntico: misma clave y mismos argumentos. */
function reintentoIgual() {
  expect(base.pedidos).toHaveLength(2);
  expect(base.pedidos[1]).toEqual(base.pedidos[0]);
}
const hoja = () => document.querySelector('[role="dialog"]');

// -- Venta de coordinadora ---------------------------------------------------

const ventaCoordinadora = (
  <VentaCoordinador
    coordinadorId="c1"
    coordinadorNombre="Persona Inventada"
    productos={[{ id: "p1", nombre: "Botella 500 ml" }]}
    modo="propia"
    etiqueta="Vendí yo"
  />
);

async function cortarVenta(modo: "corte-guardado" | "corte-perdido" = "corte-guardado") {
  base.modo = modo;
  await montar(ventaCoordinadora);
  await tocar("Vendí yo");
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label^="Sumar una unidad"]')!.click());
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label^="Sumar una unidad"]')!.click());
  await tocar("Confirmar");
  base.modo = "ok";
}

describe("venta de coordinadora", () => {
  it("con la hoja cerrada la clave deja de estar a la vista; reabierta, vuelve", async () => {
    await cortarVenta();
    const clave = base.pedidos[0].p_clave;
    expect(estaALaVista(clave)).toBe(true);
    await tocar("Cancelar");
    expect(estaALaVista(clave)).toBe(false);
    await tocar("Vendí yo");
    expect(estaALaVista(clave)).toBe(true);
  });

  it("corte: Reintentar manda lo mismo, y p_grupo_id es la clave", async () => {
    await cortarVenta("corte-perdido");
    expect(texto()).toContain(MENSAJE_CORTE_REINTENTAR);
    await tocar("Reintentar");
    reintentoIgual();
    expect(base.pedidos[0].p_args).toMatchObject({ p_cantidad: 3, p_grupo_id: base.pedidos[0].p_clave });
    expect(texto()).toContain("Venta guardada");
  });

  it.each([
    ["queda una botella", 1],
    ["sin botellas", 0],
    ["no se pueden leer los lotes", null],
  ])("guardada y %s: cerrar, reabrir y Reintentar da éxito sin recortar", async (_, quedan) => {
    await cortarVenta();
    await tocar("Cancelar");
    expect(hoja()).toBeNull();
    base.quedan = quedan;
    await tocar("Vendí yo");
    expect(texto()).toContain(MENSAJE_CORTE_REINTENTAR);
    expect(boton("Cargar otro")).toBeDefined();
    expect(document.querySelector<HTMLInputElement>('input[aria-label^="Cantidad"]')!.value).toBe("3");
    await tocar("Reintentar");
    reintentoIgual();
    expect(texto()).toContain("Venta guardada");
    expect(base.guardados.size).toBe(1);
  });

  it("editar tras el corte: misma clave y 'ya guardada'; Cargar otro renueva y deja lo escrito", async () => {
    await cortarVenta();
    await escribir("#nota-venta-coordinador", "nota nueva");
    expect(texto()).toContain(MENSAJE_CORTE_EDITADO);
    await tocar("Confirmar");
    expect(base.pedidos[1].p_clave).toBe(base.pedidos[0].p_clave);
    expect(texto()).toContain("El primer intento sí se había guardado");
    await tocar("Cargar otro");
    expect(texto()).not.toContain("El primer intento");
    expect(document.querySelector<HTMLTextAreaElement>("#nota-venta-coordinador")!.value).toBe("nota nueva");
    await tocar("Confirmar");
    expect(base.pedidos[2].p_clave).not.toBe(base.pedidos[0].p_clave);
  });

  it("una validación local no resuelve el corte, ni cerrando y reabriendo", async () => {
    await cortarVenta();
    await escribir("#fecha-venta-coordinador", "");
    expect(boton("Confirmar").disabled).toBe(true);
    await tocar("Cancelar");
    await tocar("Vendí yo");
    expect(texto()).toContain(MENSAJE_CORTE_EDITADO);
    expect(boton("Cargar otro")).toBeDefined();
  });

  it("cerrar sin corte limpia; Cargar otro tras el corte vacía", async () => {
    await montar(ventaCoordinadora);
    await tocar("Vendí yo");
    await escribir("#nota-venta-coordinador", "algo");
    await tocar("Cancelar");
    await tocar("Vendí yo");
    expect(document.querySelector<HTMLTextAreaElement>("#nota-venta-coordinador")!.value).toBe("");
    base.modo = "corte-guardado";
    await escribir("#nota-venta-coordinador", "otra");
    await tocar("Confirmar");
    await tocar("Cargar otro");
    expect(document.querySelector<HTMLTextAreaElement>("#nota-venta-coordinador")!.value).toBe("");
    expect(boton("Confirmar")).toBeDefined();
  });
});

// -- Entrega de coordinadora -------------------------------------------------

const inicio = (
  <CoordinadorHome
    vendedorId="c1"
    nombre="Inventada"
    revendedoras={[{ id: "r1", nombre: "Otra Inventada", enPoder: 0, debeCentavos: 0, valorEnPoderCentavos: 0 }]}
    productos={[{ id: "p1", nombre: "Botella 500 ml", presentacionMl: 500 }]}
    plataEnManoCentavos={0}
  />
);
const sumar = () =>
  act(async () => hoja()!.querySelector<HTMLButtonElement>('[aria-label^="Sumar una unidad"]')!.click());

async function cortarEntrega() {
  base.modo = "corte-guardado";
  await montar(inicio);
  await tocar("Entregar");
  await sumar();
  await sumar();
  await tocar("Confirmar entrega");
  base.modo = "ok";
}

describe("entrega de coordinadora", () => {
  it("con la hoja cerrada la clave deja de estar a la vista", async () => {
    await cortarEntrega();
    const clave = base.pedidos[0].p_clave;
    expect(estaALaVista(clave)).toBe(true);
    await tocar("Cancelar");
    expect(estaALaVista(clave)).toBe(false);
  });

  it.each([
    ["stock bajado", 1],
    ["stock agotado", 0],
    ["lectura caída", null],
  ])("guardada con %s: cerrar, reabrir y Reintentar no relee ni vuelve a repartir", async (_, quedan) => {
    await cortarEntrega();
    await tocar("Cancelar");
    base.quedan = quedan;
    await tocar("Entregar");
    expect(texto()).toContain(MENSAJE_CORTE_REINTENTAR);
    const lecturas = base.lecturas;
    await tocar("Reintentar");
    expect(base.lecturas).toBe(lecturas);
    reintentoIgual();
    expect(hoja()).toBeNull();
    // El éxito renueva: la próxima entrega es otra.
    base.quedan = 10;
    await tocar("Entregar");
    expect(texto()).not.toContain(MENSAJE_CORTE_REINTENTAR);
    await sumar();
    await tocar("Confirmar entrega");
    expect(base.pedidos[2].p_clave).not.toBe(base.pedidos[0].p_clave);
  });

  it("editar tras el corte: se arma de nuevo con la misma clave y avisa que ya estaba", async () => {
    await cortarEntrega();
    await escribir("#nota-entrega", "nota nueva");
    await tocar("Confirmar entrega");
    expect(base.pedidos[1].p_clave).toBe(base.pedidos[0].p_clave);
    expect(base.pedidos[1].p_args.p_nota).toBe("nota nueva");
    expect(texto()).toContain("El primer intento sí se había guardado");
  });

  it("editado y sin stock para repartir: el corte sigue pendiente", async () => {
    await cortarEntrega();
    base.quedan = 0;
    await escribir("#nota-entrega", "nota nueva");
    await tocar("Confirmar entrega");
    expect(base.pedidos).toHaveLength(1);
    expect(texto()).toContain("No hay stock suficiente");
    expect(boton("Cargar otro")).toBeDefined();
  });
});

// -- Venta propia ------------------------------------------------------------

const venta = (enPoder: number) => (
  <VentaForm
    productos={[
      {
        producto: { id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 },
        enPoder,
        tramos: [],
        precioManualCentavos: null,
        ultimoPrecioVentaCentavos: 100000,
      },
    ]}
  />
);

async function cortarVentaPropia() {
  base.modo = "corte-guardado";
  await montar(venta(3));
  await tocar("Efectivo");
  await enviar();
  base.modo = "ok";
}

describe("venta propia", () => {
  it("corte y stock agotado: el formulario sigue y Reintentar manda lo mismo", async () => {
    await cortarVentaPropia();
    expect(texto()).toContain(MENSAJE_CORTE_REINTENTAR);
    expect(document.querySelector('a[href="/mi/ventas"][target="_blank"]')).not.toBeNull();
    await act(async () => root!.render(venta(0)));
    expect(boton("Botella 500 ml")).toBeDefined();
    await enviar();
    reintentoIgual();
  });

  it("validación local con corte pendiente, y después editar: ya guardada", async () => {
    await cortarVentaPropia();
    await escribir("#precio-venta", "");
    await enviar();
    expect(texto()).toContain("Ingresá a cuánto la vendiste.");
    expect(boton("Cargar otro")).toBeDefined();
    await escribir("#precio-venta", "2000");
    await enviar();
    expect(base.pedidos[1].p_clave).toBe(base.pedidos[0].p_clave);
    expect(texto()).toContain("El primer intento sí se había guardado");
    expect(texto()).toContain("Abrir tus ventas");
  });
});

// -- Insumos -----------------------------------------------------------------

async function llenarCompra() {
  await montar(<CompraFacturaForm insumoInicial="i1" />);
  await tocar("Efectivo");
  await escribir('input[id$="-cantidad"]', "10");
  await escribir('input[id$="-precio"]', "5");
}
async function elegirFoto(nombre: string) {
  const input = document.querySelector<HTMLInputElement>("#factura-foto-archivo")!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], nombre, { type: "image/jpeg" })] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("compra de insumos", () => {
  it("corte: Reintentar no vuelve a subir la foto y manda lo mismo", async () => {
    await llenarCompra();
    await elegirFoto("a.jpg");
    base.modo = "corte-guardado";
    await enviar();
    base.modo = "ok";
    await enviar();
    reintentoIgual();
    expect(base.subidas).toBe(1);
  });

  it("editar tras el corte usa la misma foto y avisa que ya estaba", async () => {
    await llenarCompra();
    await elegirFoto("a.jpg");
    base.modo = "corte-guardado";
    await enviar();
    base.modo = "ok";
    await escribir("#factura-nota", "nota nueva");
    await enviar();
    expect(base.subidas).toBe(1);
    expect(base.pedidos[1].p_clave).toBe(base.pedidos[0].p_clave);
    expect(base.pedidos[1].p_args.p_imagen_path).toBe(base.pedidos[0].p_args.p_imagen_path);
    expect(texto()).toContain("El primer intento sí se había guardado");
  });

  it("una línea incompleta o una foto que no sube no resuelven el corte", async () => {
    await llenarCompra();
    base.modo = "corte-guardado";
    await enviar();
    base.modo = "ok";
    await escribir('input[id$="-precio"]', "");
    await enviar();
    expect(texto()).toContain("Revisá la línea 1");
    expect(boton("Cargar otro")).toBeDefined();
    await escribir('input[id$="-precio"]', "5");
    await elegirFoto("b.jpg");
    base.fallaSubida = true;
    await enviar();
    expect(texto()).toContain(MENSAJE_SUBIDA_FALLIDA_CON_CORTE);
    expect(boton("Cargar otro")).toBeDefined();
    expect(base.pedidos).toHaveLength(1);
  });
});

describe("ajuste de insumo", () => {
  async function cortarAjuste() {
    base.modo = "corte-guardado";
    await montar(<AjusteInsumoForm />);
    await escribir("select", "i1");
    await escribir("#cantidad", "2");
    await escribir("#nota", "conteo inventado");
    await enviar();
    base.modo = "ok";
  }

  it("corte: Reintentar manda lo mismo", async () => {
    await cortarAjuste();
    expect(texto()).toContain(MENSAJE_CORTE_REINTENTAR);
    await enviar();
    reintentoIgual();
  });

  it("validación local con corte pendiente, y después editar: ya guardada", async () => {
    await cortarAjuste();
    await escribir("#nota", "");
    await enviar();
    expect(texto()).toContain("Explicá el ajuste en la nota.");
    expect(boton("Cargar otro")).toBeDefined();
    await escribir("#nota", "otro motivo");
    await enviar();
    expect(base.pedidos[1].p_clave).toBe(base.pedidos[0].p_clave);
    expect(texto()).toContain("El primer intento sí se había guardado");
  });
});
