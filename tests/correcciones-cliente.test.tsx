// @vitest-environment jsdom
// Alta rápida de cliente en la venta: mientras se crea, la hoja no se cierra
// de ninguna forma. Datos inventados.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn<() => Promise<{ data: unknown; error: unknown }>>();

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/data/clientes", () => ({
  listarClientesActivosCompletos: async () => ({ data: [{ id: "c1", nombre: "Persona Inventada" }], error: null }),
  obtenerCliente: async () => null,
}));

import { SeccionCliente } from "@/components/comprobante-form/seccion-cliente";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  rpc.mockReset();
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

async function empezarAlta(onClienteChange: (id: string | null) => void) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () =>
    root!.render(<SeccionCliente clienteId={null} onClienteChange={onClienteChange} esVentaACredito={false} />),
  );
  await act(async () => el!.querySelector("button")!.click());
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

  it.each([
    ["error", () => Promise.resolve({ data: null, error: { message: "x" } })],
    ["excepción", () => Promise.reject(new Error("sin red"))],
  ])("si falla por %s se libera todo", async (_, respuesta) => {
    rpc.mockImplementation(respuesta);
    await empezarAlta(() => {});

    expect(document.body.textContent).toContain("No se pudo crear el cliente");
    for (const texto of ["Cerrar", "Sin cliente", "Cancelar", "Crear y usar"]) {
      expect(boton(texto).disabled, texto).toBe(false);
    }
    tecla(document.body, "Escape");
    expect(hojaAbierta()).toBe(false);
  });
});
