// @vitest-environment jsdom
// Caracterización de useGuardarComprobante: aviso de stock → Guardar igual,
// aviso → volver a editar → reenviar, error, corte de red, doble toque.
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
type RpcResp = { data?: unknown; error: { message: string; details?: string; code?: string } | null };
const rpc = vi.fn<(nombre: string, args: unknown) => Promise<RpcResp>>(async () => ({ data: {}, error: null }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({
    rpc: (n: string, a: Record<string, unknown>) =>
      n === "guardar_una_vez" ? rpc(a.p_operacion as string, a.p_args as never) : rpc(n, a as never),
  }) }));
vi.mock("@/lib/push-client", () => ({ notificarPush: async () => {} }));

import {
  useGuardarComprobante,
  type UseGuardarComprobanteArgs,
  type UseGuardarComprobanteResult,
} from "@/components/comprobante-form/use-guardar-comprobante";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const producto = { id: "p1", nombre: "Aceite 500" } as UseGuardarComprobanteArgs["productos"][number];
const args: UseGuardarComprobanteArgs = {
  mode: "crear",
  uploading: false,
  montoInput: "1000",
  cobradoCentavos: 100000,
  clienteId: null,
  medioPago: "efectivo",
  productos: [producto],
  cantidades: { p1: 1 },
  precios: { p1: "1000" },
  lotesPorProducto: {},
  itemsPayload: [{ producto_id: "p1", cantidad: 1, precio_unitario_centavos: 100000 }] as UseGuardarComprobanteArgs["itemsPayload"],
  imagenPath: null,
  lotesConStock: [],
  fecha: "2026-11-10",
  nota: "",
  ocrEstado: "no_aplica" as UseGuardarComprobanteArgs["ocrEstado"],
  ocrMontoCentavos: null,
};

let actual: UseGuardarComprobanteResult | null = null;
function Harness({ a }: { a: UseGuardarComprobanteArgs }) {
  const r = useGuardarComprobante(a);
  useEffect(() => {
    actual = r;
  });
  return null;
}
let root: Root | null = null;
let el: HTMLDivElement | null = null;
async function montar(a = args) {
  el = document.createElement("div");
  root = createRoot(el);
  await act(async () => {
    root!.render(<Harness a={a} />);
  });
}
const STOCK: RpcResp = {
  error: { message: "STOCK_INSUFICIENTE", code: "P0001", details: JSON.stringify({ producto: "Aceite 500", disponible: 2 }) },
};
const ERROR_RARO: RpcResp = { error: { message: "ALGO_RARO", code: "P0001" } };
const REINTENTAR = "Se cortó la conexión y no sabemos si quedó guardado. Tocá Reintentar: si ya estaba, no se carga dos veces.";
const llamadas = () => rpc.mock.calls.map((c) => c[1] as Record<string, unknown>);

beforeEach(() => {
  rpc.mockReset();
  rpc.mockImplementation(async () => ({ data: {}, error: null }));
  push.mockClear();
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  actual = null;
});

const enviar = () => act(async () => void (await actual!.handleSubmit()));
const guardarIgual = () => act(async () => void (await actual!.guardarIgual()));
const permisos = () => llamadas().map((l) => l.p_permitir_negativo);

describe("useGuardarComprobante: aviso, Guardar igual y errores", () => {
  it("aviso de stock → Guardar igual → éxito: reenvía con permiso y navega", async () => {
    rpc.mockImplementationOnce(async () => STOCK);
    await montar();
    await enviar();
    expect(actual!.stockAlert).toMatchObject({
      disponible: 2,
      mensaje: "Quedan 2 unidades de Aceite 500 y estás vendiendo 1. Si guardás igual, el depósito queda en 1.",
    });
    expect(actual!.submitting).toBe(false);
    expect(push).not.toHaveBeenCalled();

    await guardarIgual();
    expect(permisos()).toEqual([false, true]);
    expect(push).toHaveBeenCalledWith("/comprobantes");
    expect(actual!.stockAlert).toBeNull();
    expect(actual!.submitting).toBe(true);
  });

  it("«Guardar igual» manda el intento avisado aunque el formulario haya cambiado", async () => {
    rpc.mockImplementationOnce(async () => STOCK);
    await montar();
    await enviar();
    await act(async () =>
      root!.render(
        <Harness a={{ ...args, montoInput: "5", itemsPayload: [{ producto_id: "p1", cantidad: 9 }], nota: "otra" }} />,
      ),
    );
    await guardarIgual();
    expect(llamadas()[1]).toEqual({ ...llamadas()[0], p_permitir_negativo: true });
  });

  it("aviso → volver a editar → reenviar: va sin permiso", async () => {
    rpc.mockImplementationOnce(async () => STOCK);
    await montar();
    await enviar();
    await act(async () => actual!.descartarAviso());
    expect(actual!.stockAlert).toBeNull();
    await enviar();
    expect(permisos()).toEqual([false, false]);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("la hoja de aviso queda a la vista mientras corre 'Guardar igual'", async () => {
    let terminar!: () => void;
    rpc.mockImplementationOnce(async () => STOCK).mockImplementationOnce(
      () => new Promise((resolve) => (terminar = () => resolve({ data: {}, error: null }))),
    );
    await montar();
    await enviar();
    let p!: Promise<void>;
    await act(async () => {
      p = actual!.guardarIgual();
    });
    expect(actual!.submitting).toBe(true);
    expect(actual!.stockAlert).not.toBeNull();
    await act(async () => {
      terminar();
      await p;
    });
    expect(actual!.stockAlert).toBeNull();
  });

  it("doble toque en Guardar igual: una sola llamada", async () => {
    rpc.mockImplementationOnce(async () => STOCK);
    await montar();
    await enviar();
    await act(async () => {
      void actual!.guardarIgual();
      void actual!.guardarIgual();
    });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("un error desconocido de la base no habla de conexión, y guardar de nuevo va sin permiso", async () => {
    rpc.mockImplementationOnce(async () => STOCK).mockImplementationOnce(async () => ERROR_RARO);
    await montar();
    await enviar();
    await guardarIgual();
    expect(actual!.formError).toMatchObject({ mensaje: "No se pudo guardar. Probá de nuevo." });
    expect(actual!.stockAlert).toBeNull();
    expect(actual!.submitting).toBe(false);
    await enviar();
    expect(permisos()).toEqual([false, true, false]);
  });

  it.each([
    ["code vacío", async () => ({ error: { message: "TypeError: Failed to fetch", code: "" } })],
    ["sin code", async () => ({ error: { message: "<html>502</html>" } })],
    [
      "excepción",
      async () => {
        throw new Error("offline");
      },
    ],
  ] as [string, () => Promise<RpcResp>][])("corte (%s) con permiso: Reintentar manda lo mismo", async (_que, corte) => {
    rpc.mockImplementationOnce(async () => STOCK).mockImplementationOnce(corte);
    await montar();
    await enviar();
    await guardarIgual();
    expect(actual!.clave.error).toMatchObject({ mensaje: REINTENTAR, lugar: { nombre: "Ventas", href: "/comprobantes" } });
    await enviar();
    expect(permisos()).toEqual([false, true, true]);
    expect(rpc.mock.calls[2]).toEqual(rpc.mock.calls[1]);
  });

  it("un error conocido se muestra y se limpia al volver a guardar", async () => {
    rpc.mockImplementationOnce(async () => ({ error: { message: "COBRADO_INVALIDO", code: "P0001" } }));
    await montar();
    await enviar();
    expect(actual!.formError).toMatchObject({ mensaje: "Lo cobrado no puede superar el monto." });
    await enviar();
    expect(actual!.formError).toBeNull();
  });

  it("una validación previa muestra el error, no llama a la RPC y libera el botón", async () => {
    await montar({ ...args, montoInput: "" });
    await enviar();
    expect(rpc).not.toHaveBeenCalled();
    expect(actual!.formError).toMatchObject({ mensaje: "Ingresá un monto válido." });
    expect(actual!.submitting).toBe(false);
  });
});
