// @vitest-environment jsdom
// Altas con clave contra duplicados (`guardar_una_vez`): tras un corte,
// "Reintentar" manda la misma clave y los mismos argumentos. Datos inventados.
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Resp = { data: unknown; error: { message: string; code?: string } | null };
type Pedido = { p_clave: string; p_operacion: string; p_args: Record<string, unknown> };
const rpc = vi.fn<(funcion: string, pedido: Pedido) => Promise<Resp>>();
const push = vi.fn();

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- no va al <a>
  default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: () => {} }),
  usePathname: () => "/",
}));
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/components/app/form-header-desktop", () => ({ FormHeaderDesktop: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
const listarClientes = vi.fn(async () => ({ data: [{ id: "c1", nombre: "Persona Inventada" }], error: null }));
vi.mock("@/lib/data/clientes", () => ({
  listarClientesActivosCompletos: () => listarClientes(),
  obtenerCliente: async () => null,
}));
const listarCategorias = vi.fn(async () => ({ data: [{ id: "k1", nombre: "Rubro inventado" }], error: null }));
vi.mock("@/lib/data/gastos", () => ({
  listarCategoriasActivas: () => listarCategorias(),
  obtenerCategoria: async () => null,
}));

import { CategoriaSelect } from "@/app/(app)/gastos/categoria-select";
import { estaALaVista } from "@/lib/guardados-pendientes";
import { ClienteForm } from "@/components/cliente-form";
import { ClienteSelect } from "@/components/cliente-select";
import { FeriaForm } from "@/components/ferias/feria-form";
import { MaterialForm } from "@/components/material/material-form";
import { NuevoInsumoForm } from "@/components/stock/nuevo-insumo-form";
import { MENSAJE_CLIENTE_YA_CREADO, MENSAJE_CORTE_REINTENTAR } from "@/lib/dominio/corte";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CORTE: Resp = { data: null, error: { message: "sin red", code: "" } };
const YA: Resp = { data: null, error: { message: "OPERACION_YA_GUARDADA", code: "P0001" } };
const OK: Resp = { data: { id: "n1", feria_id: "n1", nombre: "Nombre inventado" }, error: null };

let root: Root | null = null;
let el: HTMLDivElement | null = null;
beforeEach(() => {
  rpc.mockReset();
  push.mockReset();
  listarClientes.mockClear();
  listarCategorias.mockClear();
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

async function montar(nodo: ReactElement) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(nodo));
}
const boton = (texto: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto))!;
const clic = (texto: string) => act(async () => boton(texto).click());
async function escribir(selector: string, valor: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const pedidos = () => rpc.mock.calls.map(([, p]) => p);

type Caso = {
  nombre: string;
  operacion: string;
  nodo: ReactElement;
  preparar?: () => Promise<void>;
  campo: string;
  /** El argumento donde termina lo escrito en `campo`. */
  argumento: string;
  guardar: string;
};

const CASOS: Caso[] = [
  {
    nombre: "cliente",
    operacion: "crear_cliente",
    nodo: <ClienteForm mode="crear" />,
    campo: "#cliente-nombre",
    argumento: "p_nombre",
    guardar: "Guardar cliente",
  },
  {
    nombre: "insumo",
    operacion: "crear_insumo",
    nodo: <NuevoInsumoForm />,
    campo: "#nombre",
    argumento: "p_nombre",
    guardar: "Guardar insumo",
  },
  {
    nombre: "material",
    operacion: "crear_material",
    nodo: <MaterialForm />,
    campo: "form input[type=text]",
    argumento: "p_titulo",
    guardar: "Guardar material",
  },
  {
    nombre: "feria",
    operacion: "feria_crear",
    nodo: <FeriaForm productos={[]} />,
    campo: "#feria-nombre",
    argumento: "p_nombre",
    guardar: "Crear feria",
  },
  {
    nombre: "cliente desde la venta",
    operacion: "crear_cliente",
    nodo: createElement(ClienteSelect, { value: null, onChange: () => {} }),
    preparar: async () => {
      await act(async () => el!.querySelector("button")!.click());
      await clic("+ Nuevo cliente");
    },
    campo: 'input[placeholder="Nombre o empresa"]',
    argumento: "p_nombre",
    guardar: "Crear y usar",
  },
  {
    nombre: "categoría de gasto",
    operacion: "crear_categoria_gasto",
    nodo: createElement(CategoriaSelect, { value: null, onChange: () => {} }),
    preparar: async () => {
      const select = document.querySelector("select")!;
      await act(async () => {
        select.value = "__nueva__";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
    },
    campo: 'input[placeholder="Nombre de la categoría"]',
    argumento: "p_nombre",
    guardar: "Agregar",
  },
];

async function hastaElCorte(caso: Caso) {
  rpc.mockResolvedValueOnce(CORTE);
  await montar(caso.nodo);
  await caso.preparar?.();
  await escribir(caso.campo, "Primero");
  await clic(caso.guardar);
  expect(document.body.textContent).toContain(MENSAJE_CORTE_REINTENTAR);
}

describe.each(CASOS)("alta de $nombre", (caso) => {
  it("corte y Reintentar: misma clave y mismos argumentos", async () => {
    await hastaElCorte(caso);
    rpc.mockResolvedValueOnce(OK);
    await clic("Reintentar");

    const [primero, segundo] = pedidos();
    expect(rpc.mock.calls[0][0]).toBe("guardar_una_vez");
    expect(primero.p_operacion).toBe(caso.operacion);
    expect(primero.p_args[caso.argumento]).toBe("Primero");
    expect(segundo).toEqual(primero);
    expect(document.body.textContent).not.toContain(MENSAJE_CORTE_REINTENTAR);
  });

  it("editar tras un corte arma de nuevo con la misma clave", async () => {
    await hastaElCorte(caso);
    await escribir(caso.campo, "Segundo");
    rpc.mockResolvedValueOnce(OK);
    await clic(caso.guardar);

    const [primero, segundo] = pedidos();
    expect(segundo.p_clave).toBe(primero.p_clave);
    expect(segundo.p_args[caso.argumento]).toBe("Segundo");
  });

  it("una validación local no resuelve el corte", async () => {
    await hastaElCorte(caso);
    await escribir(caso.campo, "   ");
    // El botón de agregar categoría queda deshabilitado con el nombre vacío.
    await clic(caso.guardar);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(boton("Cargar otro")).toBeDefined();

    await escribir(caso.campo, "Tercero");
    rpc.mockResolvedValueOnce(OK);
    await clic(caso.guardar);
    expect(pedidos()[1].p_clave).toBe(pedidos()[0].p_clave);
  });

  it("'Cargar otro' vacía y renueva la clave", async () => {
    await hastaElCorte(caso);
    await clic("Cargar otro");
    expect(document.querySelector<HTMLInputElement>(caso.campo)!.value).toBe("");
    await escribir(caso.campo, "Cuarto");
    rpc.mockResolvedValueOnce(OK);
    await clic(caso.guardar);
    expect(pedidos()[1].p_clave).not.toBe(pedidos()[0].p_clave);
  });

  it("doble toque manda un solo pedido, y sin respuesta se libera a los 20 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    rpc.mockImplementation(() => new Promise(() => {}));
    await montar(caso.nodo);
    await caso.preparar?.();
    await escribir(caso.campo, "Quinto");
    const guardar = boton(caso.guardar);
    await act(async () => {
      guardar.click();
      guardar.click();
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTime(20_000));
    expect(boton("Reintentar").disabled).toBe(false);
    expect(document.body.textContent).toContain(MENSAJE_CORTE_REINTENTAR);
  });
});

describe("alta de categoría plegada", () => {
  it("cancelada con un corte, la clave deja de estar a la vista (la toma el aviso)", async () => {
    await hastaElCorte(CASOS.find((c) => c.operacion === "crear_categoria_gasto")!);
    const clave = pedidos()[0].p_clave;
    expect(estaALaVista(clave)).toBe(true);
    await clic("Cancelar");
    expect(estaALaVista(clave)).toBe(false);
  });
});

describe("ya se había guardado", () => {
  it.each(CASOS.slice(0, 4))("$nombre: lo dice, deja lo escrito y 'Cargar otro' renueva", async (caso) => {
    await hastaElCorte(caso);
    await escribir(caso.campo, "Cambiado");
    rpc.mockResolvedValueOnce(YA);
    await clic(caso.guardar);
    expect(document.body.textContent).toContain("El primer intento sí se había guardado");
    expect(document.body.textContent).toContain("Abrir ");

    await clic("Cargar otro");
    expect(document.querySelector<HTMLInputElement>(caso.campo)!.value).toBe("Cambiado");
    rpc.mockResolvedValueOnce(OK);
    await clic(caso.guardar);
    expect(pedidos()[2].p_clave).not.toBe(pedidos()[0].p_clave);
  });

  it("cliente desde la venta: sin link, se relee la lista", async () => {
    const caso = CASOS[4];
    await hastaElCorte(caso);
    await escribir(caso.campo, "Cambiado");
    rpc.mockResolvedValueOnce(YA);
    await clic(caso.guardar);
    expect(document.body.textContent).toContain(MENSAJE_CLIENTE_YA_CREADO);
    expect(document.body.textContent).not.toContain("Abrir ");
    // Al abrir, tras el corte y tras "ya creado".
    expect(listarClientes).toHaveBeenCalledTimes(3);
  });

  it("categoría: vuelve a la lista para elegirla", async () => {
    const caso = CASOS[5];
    await hastaElCorte(caso);
    await escribir(caso.campo, "Cambiado");
    rpc.mockResolvedValueOnce(YA);
    await clic(caso.guardar);
    expect(document.body.textContent).toContain("elegila de la lista");
    expect(document.querySelector("select")).not.toBeNull();
  });
});

describe("hoja de cliente al cerrar y reabrir", () => {
  const caso = CASOS[4];
  const reabrir = () => act(async () => el!.querySelector("button")!.click());
  const nombre = () => document.querySelector<HTMLInputElement>(caso.campo);
  const buscador = () => document.querySelector<HTMLInputElement>('input[placeholder="Buscar cliente…"]')!;

  it("sin corte limpia nombre, búsqueda y error", async () => {
    await montar(caso.nodo);
    await caso.preparar!();
    await escribir('input[placeholder="Buscar cliente…"]', "zz");
    await clic("Crear y usar");
    expect(document.body.textContent).toContain("Ingresá un nombre.");
    await escribir(caso.campo, "A medias");
    await clic("Cerrar");
    await reabrir();
    expect(nombre()).toBeNull();
    expect(buscador().value).toBe("");
    await clic("+ Nuevo cliente");
    expect(nombre()!.value).toBe("");
    expect(document.body.textContent).not.toContain("Ingresá un nombre.");
  });

  it("con un corte conserva todo, y 'Sin cliente' no lo resuelve", async () => {
    await hastaElCorte(caso);
    await clic("Cerrar");
    await reabrir();
    expect(nombre()!.value).toBe("Primero");
    expect(document.body.textContent).toContain(MENSAJE_CORTE_REINTENTAR);
    await clic("Sin cliente");
    await reabrir();
    rpc.mockResolvedValueOnce(OK);
    await clic("Reintentar");
    expect(pedidos()[1]).toEqual(pedidos()[0]);
  });

  it("elegir uno de la lista lo da por resuelto", async () => {
    await hastaElCorte(caso);
    await clic("Persona Inventada");
    await reabrir();
    expect(nombre()).toBeNull();
    await clic("+ Nuevo cliente");
    await escribir(caso.campo, "Otro");
    rpc.mockResolvedValueOnce(OK);
    await clic("Crear y usar");
    expect(pedidos()[1].p_clave).not.toBe(pedidos()[0].p_clave);
  });
});
