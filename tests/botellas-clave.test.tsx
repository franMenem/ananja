// @vitest-environment jsdom
// Clave contra duplicados en las pantallas de botellas: corte → Reintentar,
// editar tras un corte, «Ya estaba guardada» y «Guardar igual». El doble imita
// el contrato de `guardar_una_vez`. Datos inventados.
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ErrorRpc = { message: string; code: string; details?: string };
type Resp = { data: unknown; error: ErrorRpc | null };
type Pedido = { p_clave: string; p_operacion: string; p_args: Record<string, unknown> };

const push = vi.fn();
const pedidos: Pedido[] = [];
const guardadas = new Map<string, string>();
/** Lo que contestaría la operación de verdad: un error de negocio o `null`. */
let negocio: (args: Record<string, unknown>) => ErrorRpc | null = () => null;
let perderRespuesta = false;

/** La base: la misma clave con el mismo pedido contesta lo guardado; con otro
 * pedido, `OPERACION_YA_GUARDADA`. */
async function rpc(nombre: string, pedido: Pedido): Promise<Resp> {
  expect(nombre).toBe("guardar_una_vez");
  pedidos.push(structuredClone(pedido));
  const sinPermiso = { ...pedido.p_args, p_permitir_negativo: undefined };
  const huella = pedido.p_operacion + JSON.stringify(sinPermiso);
  const anterior = guardadas.get(pedido.p_clave);
  let error: ErrorRpc | null = null;
  if (anterior !== undefined) {
    if (anterior !== huella) error = { message: "OPERACION_YA_GUARDADA", code: "P0001" };
  } else {
    error = negocio(pedido.p_args);
    if (!error) guardadas.set(pedido.p_clave, huella);
  }
  if (perderRespuesta) {
    perderRespuesta = false;
    return { data: null, error: { message: "TypeError: Failed to fetch", code: "" } };
  }
  return { data: error ? null : {}, error };
}

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
  usePathname: () => "/stock/nuevo",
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
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/components/app/form-header-desktop", () => ({ FormHeaderDesktop: () => null }));
vi.mock("@/components/cargar/cargar-provider", () => ({ useCargar: () => ({ abrir: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/push-client", () => ({ notificarPush: async () => {} }));
vi.mock("@/lib/vendedor-actual", () => ({
  useVendedorActual: () => ({ vendedor: { id: "v1", nombre: "Persona Inventada" }, loading: false }),
}));
vi.mock("@/lib/data/insumos", () => ({
  listarRecetas: async () => ({ data: [] }),
  listarInsumosActivos: async () => ({ data: [] }),
}));
vi.mock("@/lib/data/lotes", () => ({ leerLotesConStock: async () => ({ data: [], errorStock: null }) }));
vi.mock("@/components/comprobante-form/use-catalogos-comprobante", () => {
  const catalogos = {
    productos: [{ id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 }],
    productosLoading: false,
    lotesConStock: [],
  };
  return { useCatalogosComprobante: () => catalogos };
});
vi.mock("@/components/comprobante-form/seccion-cliente", () => ({ SeccionCliente: () => null }));
vi.mock("@/components/comprobante-form/seccion-foto", () => ({ SeccionFoto: () => null }));

import { ComprobanteForm } from "@/components/comprobante-form";
import { ParticipanteFeria } from "@/components/ferias/participante-feria";
import { estaALaVista } from "@/lib/guardados-pendientes";
import { EntregaForm } from "@/components/revendedores/entrega-form";
import { LoteForm } from "@/components/stock/lote-form";
import { MovimientoForm } from "@/components/stock/movimiento-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLElement | null = null;
async function montar(elemento: ReactElement, enTabla = false) {
  el = document.createElement(enTabla ? "table" : "div");
  document.body.appendChild(el);
  root = createRoot(enTabla ? el.appendChild(document.createElement("tbody")) : el);
  await act(async () => root!.render(elemento));
}
beforeEach(() => {
  pedidos.length = 0;
  guardadas.clear();
  negocio = () => null;
  perderRespuesta = false;
  push.mockClear();
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
});

const botones = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button"));
const boton = (texto: string) => botones().find((b) => b.textContent?.startsWith(texto));
const clic = (nodo: () => HTMLElement | null | undefined) => act(async () => nodo()!.click());
const porEtiqueta = (etiqueta: string) => () =>
  document.querySelector<HTMLButtonElement>(`button[aria-label^="${etiqueta}"]`);
const enviarFormulario = () =>
  act(async () => {
    document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
function escribir(selector: string, valor: string, evento = "input") {
  const campo = document.querySelector<HTMLInputElement>(selector)!;
  return act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(campo), "value")!.set!.call(campo, valor);
    campo.dispatchEvent(new Event(evento, { bubbles: true }));
  });
}
const texto = () => document.body.textContent ?? "";

const REINTENTAR = "Tocá Reintentar: si ya estaba, no se carga dos veces.";
const YA_GUARDADA = "El primer intento sí se había guardado";

type Pantalla = {
  nombre: string;
  operacion: string;
  cargar: () => Promise<void>;
  enviar: () => Promise<void>;
  /** Un cambio válido de lo que se manda. */
  editar: () => Promise<void>;
  /** Deja el formulario sin poder mandarse, y después lo arregla. */
  invalidar: () => Promise<void>;
  arreglar: () => Promise<void>;
  sinStock?: ErrorRpc;
};

const sumar = () => clic(porEtiqueta("Sumar una unidad"));
const restar = () => clic(porEtiqueta("Restar una unidad"));
const stock = (message: string, detalle: object): ErrorRpc => ({
  message,
  code: "P0001",
  details: JSON.stringify(detalle),
});

const PANTALLAS: Pantalla[] = [
  {
    nombre: "venta a cliente",
    operacion: "crear_comprobante",
    cargar: async () => {
      await montar(<ComprobanteForm mode="crear" />);
      await clic(porEtiqueta("Sumar Botella 500 ml"));
      await escribir("#monto", "1000");
      await clic(() => boton("Efectivo"));
    },
    enviar: enviarFormulario,
    editar: () => escribir("#monto", "2000"),
    invalidar: () => escribir("#monto", ""),
    arreglar: () => escribir("#monto", "2000"),
    sinStock: stock("STOCK_INSUFICIENTE", { producto_id: "p1", disponible: 0 }),
  },
  {
    nombre: "pedido nuevo",
    operacion: "crear_lote",
    cargar: async () => {
      await montar(<LoteForm productos={[{ id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 }]} />);
      await sumar();
    },
    enviar: enviarFormulario,
    editar: sumar,
    invalidar: async () => {
      await restar();
      await restar();
    },
    arreglar: async () => {
      await sumar();
      await sumar();
    },
    sinStock: stock("INSUMO_INSUFICIENTE", { insumo: "Etiqueta", insumo_id: "i1", disponible: -3 }),
  },
  {
    nombre: "sacar botellas",
    operacion: "registrar_egreso_manual",
    cargar: () =>
      montar(
        <MovimientoForm
          productos={[{ id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 }]}
          lotesConStock={[]}
          motivoInicial="rotura"
        />,
      ),
    enviar: enviarFormulario,
    editar: sumar,
    invalidar: () => escribir("select", "", "change"),
    arreglar: () => escribir("select", "regalo", "change"),
    sinStock: stock("STOCK_INSUFICIENTE", { disponible: 0 }),
  },
  {
    nombre: "devolución",
    operacion: "registrar_entrega_revendedor",
    cargar: async () => {
      await montar(
        <EntregaForm
          vendedorId="v1"
          vendedorNombre="Persona Inventada"
          productos={[{ id: "p1", nombre: "Botella 500 ml" }] as never}
          tipoInicial="devolucion"
          soloDevolucion
          lotesConStock={[]}
        />,
      );
      await sumar();
    },
    enviar: enviarFormulario,
    editar: sumar,
    invalidar: async () => {
      await restar();
      await restar();
    },
    arreglar: async () => {
      await sumar();
      await sumar();
    },
    sinStock: stock("STOCK_REVENDEDOR_INSUFICIENTE", { producto: "Botella 500 ml", disponible: 0 }),
  },
  {
    nombre: "degustación de feria",
    operacion: "feria_cargar_degustacion",
    cargar: async () => {
      await montar(
        createElement(ParticipanteFeria, {
          feriaId: "f1",
          feriaAbierta: true,
          participante: {
            feria_id: "f1", vendedor_id: "v1", vendedor_nombre: "Persona", estado: "pendiente", entregadas: 0,
            devueltas: 0, degustadas: 0, degustadas_carga: 0, degustadas_cierre: 0, vendidas: 0, faltan: 0,
            total_vendido_centavos: 0, costo_centavos: 0, efectivo_centavos: 0, mercado_pago_centavos: 0,
            banco_centavos: 0,
          } as never,
          productos: [] as never,
          productosActivos: [{ id: "a", nombre: "Botella 500 ml" }],
        }),
        true,
      );
      await clic(() => boton("Cargar degustación"));
      await escribir("select", "a", "change");
    },
    enviar: () => clic(() => document.querySelector<HTMLButtonElement>("[data-guardar]")),
    editar: sumar,
    invalidar: () => escribir("select", "", "change"),
    arreglar: async () => {
      await escribir("select", "a", "change");
      await sumar();
    },
  },
];

describe.each(PANTALLAS)("$nombre", (p) => {
  it("corte → Reintentar reenvía la misma clave y el mismo pedido, sin releer el formulario", async () => {
    await p.cargar();
    perderRespuesta = true;
    refresh.mockClear();
    await p.enviar();
    expect(texto()).toContain(REINTENTAR);
    expect(push).not.toHaveBeenCalled();
    // Sin red, refrescar recargaría la página entera.
    expect(refresh).not.toHaveBeenCalled();
    expect(boton("Reintentar")).toBeDefined();
    await p.enviar();
    expect(pedidos).toHaveLength(2);
    expect(pedidos[1]).toEqual(pedidos[0]);
    expect(pedidos[0].p_operacion).toBe(p.operacion);
  });

  it("el primer intento quedó y el stock ya bajó: Reintentar termina bien", async () => {
    await p.cargar();
    perderRespuesta = true;
    await p.enviar();
    // Una operación nueva ya no entraría; la guardada contesta lo guardado.
    negocio = () => ({ message: "STOCK_INSUFICIENTE", code: "P0001", details: "{}" });
    await p.enviar();
    expect(texto()).not.toContain(REINTENTAR);
    expect(texto()).not.toContain("Guardar igual");
    expect(guardadas.size).toBe(1);
  });

  it("editar tras el corte: misma clave con lo nuevo, y avisa que ya estaba", async () => {
    await p.cargar();
    perderRespuesta = true;
    await p.enviar();
    await p.editar();
    expect(boton("Reintentar")).toBeUndefined();
    await p.enviar();
    expect(pedidos[1].p_clave).toBe(pedidos[0].p_clave);
    expect(pedidos[1].p_args).not.toEqual(pedidos[0].p_args);
    expect(texto()).toContain(YA_GUARDADA);
    expect(boton("Cargar otro")).toBeDefined();
    expect(push).not.toHaveBeenCalled();
  });

  it("validación local que falla con un corte pendiente: no manda nada y conserva la clave", async () => {
    await p.cargar();
    perderRespuesta = true;
    await p.enviar();
    await p.invalidar();
    await p.enviar();
    expect(pedidos).toHaveLength(1);
    await p.arreglar();
    await p.enviar();
    expect(pedidos[1].p_clave).toBe(pedidos[0].p_clave);
  });

  it.runIf(p.sinStock)("«Guardar igual» va con la misma clave y con permiso", async () => {
    negocio = (args) => (args.p_permitir_negativo ? null : p.sinStock!);
    await p.cargar();
    await p.enviar();
    await clic(() => boton("Guardar igual"));
    expect(pedidos).toHaveLength(2);
    expect(pedidos[1].p_clave).toBe(pedidos[0].p_clave);
    expect(pedidos[1].p_args).toEqual({ ...pedidos[0].p_args, p_permitir_negativo: true });
  });
});

describe("hoja de degustación de la feria", () => {
  it("cerrada con un corte, la clave deja de estar a la vista (la toma el aviso)", async () => {
    const p = PANTALLAS.find((x) => x.operacion === "feria_cargar_degustacion")!;
    await p.cargar();
    perderRespuesta = true;
    await p.enviar();
    const clave = pedidos[0].p_clave;
    expect(estaALaVista(clave)).toBe(true);
    await clic(() => boton("Cancelar"));
    expect(estaALaVista(clave)).toBe(false);
  });
});

describe("ya guardada → «Cargar otro»", () => {
  it("renueva la clave", async () => {
    const p = PANTALLAS[2];
    await p.cargar();
    perderRespuesta = true;
    await p.enviar();
    await p.editar();
    await p.enviar();
    await clic(() => boton("Cargar otro"));
    expect(texto()).not.toContain(YA_GUARDADA);
    await p.enviar();
    expect(pedidos[2].p_clave).not.toBe(pedidos[0].p_clave);
  });
});
