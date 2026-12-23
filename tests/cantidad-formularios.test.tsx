// @vitest-environment jsdom
// Los formularios con mínimo 1: borrar la cantidad, escribir 12 y guardar manda 12. Datos inventados.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({
  rpc: vi.fn(async (nombre: string, args: unknown) => ({ data: {}, error: null, nombre, args })),
}));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({
    rpc: (n: string, a: Record<string, unknown>) =>
      n === "guardar_una_vez" ? rpc(a.p_operacion as string, a.p_args as never) : rpc(n, a as never),
  }) }));
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));

import { VentaCoordinador } from "@/components/coordinador/venta-coordinador";
import { ParticipanteFeria } from "@/components/ferias/participante-feria";
import { VentaForm } from "@/components/mi/venta-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLElement | null = null;

function montar(nodo: React.ReactNode, etiqueta = "div") {
  el = document.createElement(etiqueta);
  document.body.appendChild(el);
  const destino = etiqueta === "table" ? el.appendChild(document.createElement("tbody")) : el;
  root = createRoot(destino);
  act(() => root!.render(nodo));
}
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  root = null;
  rpc.mockClear();
});

const boton = (texto: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.startsWith(texto))!;
const clic = (b: HTMLButtonElement) => act(async () => b.click());
const escribir = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;

/** Borra el «1» y escribe 12, una tecla por vez. */
async function borrarYEscribir12() {
  const campo = document.querySelector<HTMLInputElement>('input[aria-label^="Cantidad"]')!;
  campo.setSelectionRange(campo.value.length, campo.value.length);
  for (const tecla of ["Backspace", "1", "2"]) {
    await act(async () => {
      const { value } = campo;
      const fin = campo.selectionEnd!;
      let desde = campo.selectionStart!;
      if (tecla === "Backspace" && desde === fin) desde = Math.max(desde - 1, 0);
      const letra = tecla === "Backspace" ? "" : tecla;
      escribir.call(campo, value.slice(0, desde) + letra + value.slice(fin));
      campo.setSelectionRange(desde + letra.length, desde + letra.length);
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  expect(campo.value).toBe("12");
}

/** Los argumentos de la operación, vayan directo o por `guardar_una_vez`. */
const mandado = () => {
  const args = rpc.mock.calls[0][1] as Record<string, unknown>;
  return (args.p_args ?? args) as Record<string, unknown>;
};

describe("borrar y escribir 12 manda 12", () => {
  it("venta de /mi", async () => {
    montar(
      <VentaForm
        productos={[
          {
            producto: { id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 },
            enPoder: 30,
            tramos: [],
            precioManualCentavos: null,
            ultimoPrecioVentaCentavos: 100000,
          },
        ]}
      />,
    );
    await borrarYEscribir12();
    await clic(boton("Efectivo"));
    await act(async () => {
      el!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(mandado().p_cantidad).toBe(12);
  });

  it("degustación de una feria", async () => {
    montar(
      createElement(ParticipanteFeria, {
        feriaId: "f1",
        feriaAbierta: true,
        participante: {
          feria_id: "f1",
          vendedor_id: "v1",
          vendedor_nombre: "Persona Inventada",
          estado: "pendiente",
          entregadas: 0,
          devueltas: 0,
          degustadas_carga: 0,
          degustadas_cierre: 0,
          vendidas: 0,
          faltan: 0,
          total_vendido_centavos: 0,
          efectivo_centavos: 0,
          mercado_pago_centavos: 0,
          banco_centavos: 0,
        } as never,
        productos: [],
        productosActivos: [{ id: "p1", nombre: "Botella 500 ml" }],
      }),
      "table",
    );
    await clic(boton("Detalle"));
    await clic(boton("Cargar degustación"));
    const select = document.querySelector<HTMLSelectElement>('[role="dialog"] select')!;
    await act(async () => {
      select.value = "p1";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await borrarYEscribir12();
    const enLaHoja = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'));
    await clic(enLaHoja.find((b) => b.textContent?.startsWith("Cargar degustación"))!);
    expect(mandado().p_items).toEqual([{ producto_id: "p1", cantidad: 12 }]);
  });

  it("venta de una coordinadora", async () => {
    montar(
      <VentaCoordinador
        coordinadorId="c1"
        coordinadorNombre="Persona Inventada"
        productos={[{ id: "p1", nombre: "Botella 500 ml" }]}
        modo="admin"
        lotesAdmin={[{ loteId: "l1", productoId: "p1", fecha: "2026-01-05", quedan: 30, costoAnanjaCentavos: 100000 }]}
        etiqueta="Vendió ella"
      />,
    );
    await clic(boton("Vendió ella"));
    await borrarYEscribir12();
    await clic(boton("Confirmar"));
    expect(mandado().p_cantidad).toBe(12);
  });
});
