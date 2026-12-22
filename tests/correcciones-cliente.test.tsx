// @vitest-environment jsdom
// Alta rápida de cliente en la venta: mientras se crea, la hoja no se cierra
// de ninguna forma. Datos inventados.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn<() => Promise<{ data: unknown; error: unknown }>>();
const listar = vi.fn<() => Promise<{ data: { id: string; nombre: string }[]; error: string | null }>>();
const obtener = vi.fn<() => Promise<{ id: string; nombre: string } | null>>();
const LISTA = { data: [{ id: "c1", nombre: "Persona Inventada" }], error: null };

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/data/clientes", () => ({
  listarClientesActivosCompletos: () => listar(),
  obtenerCliente: () => obtener(),
}));

import { SeccionCliente } from "@/components/comprobante-form/seccion-cliente";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;
beforeEach(() => {
  listar.mockReset().mockResolvedValue(LISTA);
  obtener.mockReset().mockResolvedValue(null);
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  rpc.mockReset();
  vi.useRealTimers();
});

const boton = (texto: string) =>
  Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) =>
    b.textContent?.includes(texto),
  ) as HTMLButtonElement;
const clic = (texto: string) => act(async () => boton(texto).click());
const hojaAbierta = () => document.querySelector('[role="dialog"]') !== null;
const tecla = (destino: Element, key: string) => {
  const evento = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => {
    destino.dispatchEvent(evento);
  });
  return evento;
};

/** Como la venta: guarda el cliente que se elige. */
function Venta({ inicial, avisar }: { inicial: string | null; avisar: (id: string | null) => void }) {
  const [id, setId] = useState(inicial);
  const cambiar = (nuevo: string | null) => {
    setId(nuevo);
    avisar(nuevo);
  };
  return <SeccionCliente clienteId={id} onClienteChange={cambiar} esVentaACredito={false} />;
}

async function montar(clienteId: string | null, onClienteChange: (id: string | null) => void = () => {}) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(<Venta inicial={clienteId} avisar={onClienteChange} />));
}
const disparador = () => el!.querySelector("button")!;
const abrir = () => act(async () => disparador().click());
const buscador = () => document.querySelector<HTMLInputElement>('input[placeholder="Buscar cliente…"]')!;
const enLaHoja = () => document.querySelector('[role="dialog"]')!.contains(document.activeElement);

async function empezarAlta(onClienteChange: (id: string | null) => void) {
  await montar(null, onClienteChange);
  await abrir();
  await clic("Nuevo cliente");
  const nombre = document.querySelector<HTMLInputElement>('input[placeholder="Nombre o empresa"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(nombre, "Alta Inventada");
    nombre.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await clic("Crear y usar");
  return nombre;
}

describe("alta rápida de cliente en vuelo", () => {
  it("no se puede cerrar ni elegir otro, y al terminar queda el nuevo", async () => {
    let terminar!: (r: { data: unknown; error: unknown }) => void;
    rpc.mockImplementation(() => new Promise((ok) => (terminar = ok)));
    const onChange = vi.fn();
    const nombre = await empezarAlta(onChange);

    for (const texto of ["Cerrar", "Sin cliente", "Persona Inventada", "Cancelar"]) {
      expect(boton(texto).disabled, texto).toBe(true);
      await clic(texto);
    }
    tecla(document.body, "Escape");
    expect(tecla(nombre, "Enter").defaultPrevented).toBe(true);
    // Tab no sale de la hoja: ni desde el último campo ni si el foco se fue.
    const buscar = document.querySelector<HTMLInputElement>('input[placeholder="Buscar cliente…"]')!;
    nombre.focus();
    tecla(nombre, "Tab");
    expect(document.activeElement).toBe(buscar);
    buscar.blur();
    tecla(document.body, "Tab");
    expect(document.activeElement).toBe(buscar);
    expect(hojaAbierta()).toBe(true);
    expect(onChange).not.toHaveBeenCalled();

    await act(async () => terminar({ data: { id: "c2", nombre: "Alta Inventada" }, error: null }));
    expect(onChange).toHaveBeenCalledWith("c2");
    expect(hojaAbierta()).toBe(false);
  });

  it("con un error de la base se libera todo y el foco queda en la hoja", async () => {
    let terminar!: (r: { data: unknown; error: unknown }) => void;
    rpc.mockImplementation(() => new Promise((ok) => (terminar = ok)));
    await empezarAlta(() => {});
    (document.activeElement as HTMLElement).blur(); // el navegador lo saca del botón bloqueado
    await act(async () => terminar({ data: null, error: { message: "x", code: "XX000" } }));

    expect(document.body.textContent).toContain("No se pudo crear el cliente");
    expect(enLaHoja()).toBe(true);
    for (const texto of ["Cerrar", "Sin cliente", "Cancelar", "Crear y usar"]) {
      expect(boton(texto).disabled, texto).toBe(false);
    }
    tecla(document.body, "Escape");
    expect(hojaAbierta()).toBe(false);
  });

  it.each([
    ["corte sin código", () => Promise.resolve({ data: null, error: { message: "x", code: "" } })],
    ["excepción", () => Promise.reject(new Error("sin red"))],
  ])("%s: no sabemos si se creó y se vuelve a leer la lista", async (_, respuesta) => {
    rpc.mockImplementation(respuesta);
    await empezarAlta(() => {});

    expect(document.body.textContent).toContain("No sabemos si se creó. Fijate en la lista antes de repetir.");
    expect(listar).toHaveBeenCalledTimes(2);
    expect(boton("Cerrar").disabled).toBe(false);
  });

  it("colgada: a los 20 s se libera; si llega después se suma sin elegirse", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let terminar!: (r: { data: unknown; error: unknown }) => void;
    rpc.mockImplementation(() => new Promise((ok) => (terminar = ok)));
    const onChange = vi.fn();
    await empezarAlta(onChange);

    await act(async () => vi.advanceTimersByTime(19_999));
    expect(boton("Cerrar").disabled).toBe(true);
    await act(async () => vi.advanceTimersByTime(1));
    expect(boton("Cerrar").disabled).toBe(false);
    expect(document.body.textContent).toContain("No sabemos si se creó");
    expect(listar).toHaveBeenCalledTimes(2);

    await act(async () => terminar({ data: { id: "c2", nombre: "Alta Tardía" }, error: null }));
    expect(boton("Alta Tardía")).toBeDefined();
    expect(onChange).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe("hoja de cliente", () => {
  it("Enter en el buscador no guarda la venta", async () => {
    await montar(null);
    await abrir();
    expect(tecla(buscador(), "Enter").defaultPrevented).toBe(true);
  });

  it("'Probar de nuevo' deja el foco en la hoja", async () => {
    listar.mockResolvedValueOnce({ data: [], error: "No se pudo cargar." });
    await montar(null);
    await abrir();
    boton("Probar de nuevo").focus();
    await clic("Probar de nuevo");
    expect(enLaHoja()).toBe(true);
  });
});

describe("cliente que ya tenía la venta", () => {
  it.each(["Sin cliente", "Persona Inventada"])("la lectura tardía no pisa «%s»", async (elegido) => {
    let terminar!: (c: { id: string; nombre: string }) => void;
    obtener.mockImplementation(() => new Promise((ok) => (terminar = ok)));
    await montar("c9");
    expect(disparador().textContent).not.toContain("Sin cliente");
    await abrir();
    await clic(elegido);
    await act(async () => terminar({ id: "c9", nombre: "Original" }));
    expect(disparador().textContent).toContain(elegido);
  });

  it("si no se puede leer lo dice y no cambia la venta", async () => {
    obtener.mockRejectedValue(new Error("sin red"));
    const onChange = vi.fn();
    await montar("c9", onChange);
    expect(disparador().textContent).toContain("No se pudo cargar el cliente");
    expect(disparador().textContent).not.toContain("Sin cliente");
    expect(onChange).not.toHaveBeenCalled();
  });
});
