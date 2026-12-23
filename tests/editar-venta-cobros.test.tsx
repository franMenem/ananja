// @vitest-environment jsdom
// Editar una venta que ya tiene cobros aparte: textos, validación y el
// COBRADO_INVALIDO de la base con su detail. Datos inventados.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
type Resp = { data: unknown; error: { message: string; details?: string | null } | null };
const rpc = vi.fn<(nombre: string, args: Record<string, unknown>) => Promise<Resp>>();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: () => {} }) }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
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
  const catalogos = {
    productos: [{ id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 }],
    productosLoading: false,
    lotesConStock: [],
  };
  return { useCatalogosComprobante: () => catalogos };
});
vi.mock("@/components/comprobante-form/seccion-cliente", () => ({ SeccionCliente: () => null }));
vi.mock("@/components/comprobante-form/seccion-foto", () => ({ SeccionFoto: () => null }));

import { ComprobanteForm, type ComprobanteFormInitial } from "@/components/comprobante-form";
import { interpretarErrorComprobante, validarComprobanteForm } from "@/lib/dominio/comprobantes";
import { formatCentavos } from "@/lib/money";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Venta de $ 1.000 con $ 100 cobrados al venderla y $ 400 en cobros aparte.
const inicial: ComprobanteFormInitial = {
  imagenPath: null,
  montoCentavos: 100000,
  cobradoCentavos: 10000,
  cobrosCentavos: 40000,
  medioPago: "efectivo",
  fecha: "2026-01-05",
  nota: null,
  items: [{ productoId: "p1", cantidad: 1, loteId: null }],
  clienteId: "c1",
};

let root: Root | null = null;
let el: HTMLDivElement | null = null;
async function montar(initial = inicial) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(<ComprobanteForm mode="editar" comprobanteId="v1" initial={initial} />));
}
beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: {}, error: null });
  push.mockClear();
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  root = null;
});

const texto = () => el!.textContent!.replace(/\s+/g, " ");
const plata = (c: number) => formatCentavos(c).replace(/\s+/g, " ");
const escribir = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
const poner = (id: string, valor: string) =>
  act(async () => {
    const campo = el!.querySelector<HTMLInputElement>(`#${id}`)!;
    escribir.call(campo, valor);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
const guardar = () =>
  act(async () => {
    el!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

describe("editar una venta con cobros aparte", () => {
  it("avisa los cobros y «Queda a cobrar» los descuenta", async () => {
    await montar();
    expect(texto()).toContain(`Esta venta ya tiene ${plata(40000)} en cobros aparte. No los sumes acá.`);
    expect(texto()).toContain(`Queda a cobrar ${plata(50000)}.`);
  });

  it("si con los cobros no queda nada, no dice «Queda a cobrar»", async () => {
    await montar({ ...inicial, cobradoCentavos: 60000 });
    expect(texto()).not.toContain("Queda a cobrar");
    await guardar();
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_cobrado_centavos: 60000, p_monto_centavos: 100000 });
  });

  it("sin cobros la pantalla no cambia", async () => {
    await montar({ ...inicial, cobrosCentavos: 0 });
    expect(texto()).not.toContain("cobros aparte");
    expect(texto()).toContain(`Queda a cobrar ${plata(90000)}.`);
  });

  it("cobrado ahora + cobros mayor que el monto: no manda y dice el máximo", async () => {
    await montar();
    await poner("cobrado", "700");
    await guardar();
    expect(rpc).not.toHaveBeenCalled();
    expect(texto()).toContain(
      `Esta venta ya tiene ${plata(40000)} en cobros aparte: en «Cobrado ahora» va como máximo ${plata(60000)}.`,
    );
  });

  it("monto menor que los cobros: el mensaje de siempre", async () => {
    await montar();
    await poner("monto", "300");
    await guardar();
    expect(rpc).not.toHaveBeenCalled();
    expect(texto()).toContain("El monto no puede ser menor a lo ya cobrado.");
  });

  it("otro cobró mientras tanto: el mensaje usa los números de la base y la pantalla se actualiza", async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "COBRADO_INVALIDO", details: JSON.stringify({ cobros_centavos: 95000, maximo_centavos: 5000 }) },
    });
    await montar();
    await guardar();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(texto()).toContain(
      `Esta venta ya tiene ${plata(95000)} en cobros aparte: en «Cobrado ahora» va como máximo ${plata(5000)}.`,
    );
    expect(texto()).toContain(`Esta venta ya tiene ${plata(95000)} en cobros aparte. No los sumes acá.`);
    expect(texto()).not.toContain("Queda a cobrar");
    // La validación ya usa el número nuevo.
    await guardar();
    expect(rpc).toHaveBeenCalledTimes(1);
    await poner("cobrado", "50");
    await guardar();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalled();
  });
});

describe("validación y errores", () => {
  const base = {
    uploading: false,
    montoInput: "1000",
    clienteId: "c1",
    medioPago: "efectivo" as const,
    itemsCount: 1,
    productos: [{ id: "p1", nombre: "Botella 500 ml" }],
    cantidades: { p1: 1 },
    precios: {},
    lotesPorProducto: {},
  };

  it("justo el máximo pasa", () => {
    expect(validarComprobanteForm({ ...base, cobradoCentavos: 60000, cobrosCentavos: 40000 }).ok).toBe(true);
  });

  it("con cobros, pasarse del monto entero también dice el máximo", () => {
    const r = validarComprobanteForm({ ...base, cobradoCentavos: 200000, cobrosCentavos: 40000 });
    expect(r.ok === false && r.error).toContain("va como máximo");
  });

  it.each([
    ["sin detail", undefined],
    ["ilegible", "roto"],
    ["null", "null"],
    ["con otra forma", JSON.stringify({ cobros_centavos: "1" })],
  ])("COBRADO_INVALIDO %s: el mensaje de siempre", (_que, details) => {
    expect(interpretarErrorComprobante({ message: "COBRADO_INVALIDO", details })).toEqual({
      tipo: "error",
      mensaje: "Lo cobrado no puede superar el monto.",
    });
  });
});
