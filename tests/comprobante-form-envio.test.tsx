// @vitest-environment jsdom
// Cargar una venta: nada cambia mientras se envía, y con botellas en algún pedido
// un reparto en 0 no se guarda «sin pedido». Datos inventados.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Resp = { data: unknown; error: { message: string; code?: string; details?: string } | null };
const rpc = vi.fn<(nombre: string, args: Record<string, unknown>) => Promise<Resp>>();
const push = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: () => {} }) }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- no va al <a>
  default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({
    rpc: (n: string, a: Record<string, unknown>) =>
      n === "guardar_una_vez" ? rpc(a.p_operacion as string, a.p_args as never) : rpc(n, a as never),
  }) }));
vi.mock("@/lib/push-client", () => ({ notificarPush: async () => {} }));
vi.mock("@/lib/vendedor-actual", () => ({ useVendedorActual: () => ({ vendedor: null, loading: false }) }));
vi.mock("@/components/comprobante-form/use-catalogos-comprobante", () => {
  const lote = (loteId: string, fecha: string) => ({
    loteId,
    productoId: "p1",
    fecha,
    quedan: 8,
    costoUnitarioCentavos: null,
    precioMinoristaSugeridoCentavos: null,
    costoAnanjaCentavos: null,
  });
  const catalogos = {
    productos: [{ id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 }],
    productosLoading: false,
    lotesConStock: [lote("l1", "2020-01-05"), lote("l2", "2020-02-05")],
  };
  return { useCatalogosComprobante: () => catalogos };
});
vi.mock("@/components/comprobante-form/seccion-cliente", () => ({ SeccionCliente: () => null }));
vi.mock("@/components/comprobante-form/seccion-foto", () => ({ SeccionFoto: () => null }));

import { ComprobanteForm } from "@/components/comprobante-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;
beforeEach(async () => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: {}, error: null });
  push.mockClear();
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () =>
    root!.render(
      <ComprobanteForm
        mode="editar"
        comprobanteId="v1"
        initial={{
          imagenPath: null,
          montoCentavos: 100000,
          cobradoCentavos: 100000,
          cobrosCentavos: 0,
          medioPago: "efectivo",
          fecha: "2026-01-05",
          nota: null,
          items: [{ productoId: "p1", cantidad: 1, loteId: "l1" }],
          clienteId: null,
        }}
      />,
    ),
  );
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
});

const q = <T extends Element>(sel: string) => el!.querySelector<T>(sel)!;
const tocar = (etiqueta: string) => act(async () => q<HTMLButtonElement>(`button[aria-label="${etiqueta}"]`).click());
const guardar = () =>
  act(async () => void q("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const campos = () => [
  q("#monto"),
  q('button[aria-label="Sumar Botella 500 ml"]'),
  q('button[aria-label="Sumar una unidad del pedido del 5/2 de Botella 500 ml"]'),
  q('input[type="date"]'),
];

describe("ComprobanteForm durante el envío", () => {
  it("los campos quedan deshabilitados y vuelven; con el corte aparece el link a Ventas", async () => {
    let soltar!: (r: Resp) => void;
    rpc.mockImplementationOnce(() => new Promise((r) => (soltar = r)));
    await guardar();
    expect(campos().map((c) => c.matches(":disabled"))).toEqual([true, true, true, true]);
    expect(q("a[aria-disabled]").textContent).toContain("Cancelar");
    await act(async () => soltar({ data: null, error: { message: "TypeError: Failed to fetch", code: "" } }));
    expect(campos().map((c) => c.matches(":disabled"))).toEqual([false, false, false, false]);
    expect(el!.textContent).toContain("Fijate en Ventas antes de repetir.");
    expect(q('a[target="_blank"]').getAttribute("href")).toBe("/comprobantes");
    expect(el!.textContent).not.toContain("Reintentar");
  });

  it("«Guardar igual» manda lo que se avisó aunque el formulario haya cambiado", async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "STOCK_INSUFICIENTE", code: "P0001", details: JSON.stringify({ producto_id: "p1", disponible: 0 }) },
    });
    await guardar();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(q("#monto"), "7");
      q("#monto").dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      Array.from(document.querySelectorAll("button"))
        .find((b) => b.textContent?.startsWith("Guardar igual"))!
        .click(),
    );
    expect(rpc.mock.calls[1][1]).toEqual({ ...rpc.mock.calls[0][1], p_permitir_negativo: true });
  });

  it("si «Guardar igual» falla, el foco va al botón de guardar", async () => {
    rpc
      .mockResolvedValueOnce({
        data: null,
        error: { message: "STOCK_INSUFICIENTE", code: "P0001", details: JSON.stringify({ producto_id: "p1", disponible: 0 }) },
      })
      .mockResolvedValue({ data: null, error: { message: "OTRA", code: "XX000" } });
    await guardar();
    const igual = () =>
      Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.startsWith("Guardar igual"))!;
    igual().focus();
    await act(async () => igual().click());
    expect(document.activeElement).toBe(q('form button[type="submit"]'));
  });

  it("con botellas en los pedidos y el reparto en 0, no guarda sin pedido", async () => {
    await tocar("Restar una unidad del pedido del 5/1 de Botella 500 ml");
    expect(el!.textContent).toContain("Asignaste 0 de 1");
    await guardar();
    expect(rpc).not.toHaveBeenCalled();
    expect(el!.textContent).toContain(
      "Revisá de qué pedido sale Botella 500 ml: las cantidades por pedido no suman 1.",
    );
  });
});
