// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const refrescar = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refrescar }) }));

import { siguienteEstado, useConfirmacion, type EstadoConfirmacion } from "@/components/ui/use-confirmacion";
import { lanzarSiEsCorte, MENSAJE_NO_SABEMOS } from "@/lib/dominio/corte";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("siguienteEstado (la máquina pura)", () => {
  const cerrada: EstadoConfirmacion = { fase: "cerrada" };
  const confirmando: EstadoConfirmacion = { fase: "confirmando", error: null };
  const conError: EstadoConfirmacion = { fase: "confirmando", error: "mal" };
  const enviando: EstadoConfirmacion = { fase: "enviando" };

  it("abrir siempre arranca sin error", () => {
    expect(siguienteEstado(cerrada, { tipo: "abrir" })).toEqual({ fase: "confirmando", error: null });
  });
  it("cancelar descarta el error", () => {
    expect(siguienteEstado(conError, { tipo: "cancelar" })).toEqual({ fase: "cerrada" });
  });
  it("no se puede cancelar ni abrir mientras envía", () => {
    expect(siguienteEstado(enviando, { tipo: "cancelar" })).toBe(enviando);
    expect(siguienteEstado(enviando, { tipo: "abrir" })).toBe(enviando);
  });
  it("enviar solo desde confirmando", () => {
    expect(siguienteEstado(confirmando, { tipo: "enviar" })).toEqual({ fase: "enviando" });
    expect(siguienteEstado(cerrada, { tipo: "enviar" })).toBe(cerrada);
    expect(siguienteEstado(enviando, { tipo: "enviar" })).toBe(enviando);
  });
  it("un fallo vuelve a confirmando con el error", () => {
    expect(siguienteEstado(enviando, { tipo: "fallo", mensaje: "x" })).toEqual({ fase: "confirmando", error: "x" });
  });
  it("éxito cierra; éxito con navegación queda en hecha", () => {
    expect(siguienteEstado(enviando, { tipo: "exito", seguirOcupada: false })).toEqual({ fase: "cerrada" });
    expect(siguienteEstado(enviando, { tipo: "exito", seguirOcupada: true })).toEqual({ fase: "hecha" });
  });
  it("hecha no admite ningún evento", () => {
    const hecha: EstadoConfirmacion = { fase: "hecha" };
    for (const e of [{ tipo: "abrir" }, { tipo: "cancelar" }, { tipo: "enviar" }] as const) {
      expect(siguienteEstado(hecha, e)).toBe(hecha);
    }
  });
});

let root: Root | null = null;
let contenedor: HTMLDivElement | null = null;
type Api = ReturnType<typeof useConfirmacion>;
const ultimo: { api: Api | null } = { api: null };
// El arnés entrega la API actual por callback (un efecto), no durante el render.
function Arnes({ alRenderizar }: { alRenderizar: (a: Api) => void }) {
  const a = useConfirmacion();
  useEffect(() => alRenderizar(a));
  return null;
}
const api = new Proxy({} as Api, { get: (_, clave) => ultimo.api![clave as keyof Api] });
function montar() {
  contenedor = document.createElement("div");
  document.body.appendChild(contenedor);
  root = createRoot(contenedor);
  act(() => root!.render(createElement(Arnes, { alRenderizar: (a) => { ultimo.api = a; } })));
}
afterEach(() => {
  act(() => root?.unmount());
  contenedor?.remove();
  root = null;
  refrescar.mockReset();
  vi.useRealTimers();
});

/** Abre, confirma una acción que no contesta y deja pasar los 20 s. */
async function vencida(opciones: Parameters<Api["confirmar"]>[1] = {}) {
  vi.useFakeTimers();
  montar();
  let llegar!: (mensaje: string | null) => void;
  act(() => api.abrir());
  act(() => void api.confirmar(() => new Promise((r) => (llegar = r)), opciones));
  await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
  expect(api.error).toBe(MENSAJE_NO_SABEMOS);
  expect(api.ocupada).toBe(false);
  return async (mensaje: string | null) => {
    await act(async () => llegar(mensaje));
  };
}

describe("useConfirmacion", () => {
  it("falla, cancela, reabre: sin error", async () => {
    montar();
    act(() => api.abrir());
    await act(async () => api.confirmar(async () => "No se pudo"));
    expect(api.abierta).toBe(true);
    expect(api.error).toBe("No se pudo");
    expect(api.ocupada).toBe(false);
    act(() => api.cancelar());
    expect(api.abierta).toBe(false);
    act(() => api.abrir());
    expect(api.abierta).toBe(true);
    expect(api.error).toBeNull();
  });

  it("éxito cierra y llama alExito", async () => {
    montar();
    const alExito = vi.fn();
    act(() => api.abrir());
    await act(async () => api.confirmar(async () => null, { alExito }));
    expect(api.abierta).toBe(false);
    expect(alExito).toHaveBeenCalledTimes(1);
  });

  it("éxito con seguirOcupada queda abierta y ocupada", async () => {
    montar();
    act(() => api.abrir());
    await act(async () => api.confirmar(async () => null, { seguirOcupada: true }));
    expect(api.abierta).toBe(true);
    expect(api.ocupada).toBe(true);
    act(() => api.cancelar());
    expect(api.abierta).toBe(true);
  });

  it("candado: un segundo toque mientras envía no ejecuta de nuevo, y cancelar se ignora", async () => {
    montar();
    let liberar!: () => void;
    const accion = vi.fn(() => new Promise<null>((r) => (liberar = () => r(null))));
    act(() => api.abrir());
    let p1!: Promise<void>;
    act(() => {
      p1 = api.confirmar(accion);
      void api.confirmar(accion);
    });
    expect(accion).toHaveBeenCalledTimes(1);
    expect(api.enviando).toBe(true);
    act(() => api.cancelar());
    expect(api.abierta).toBe(true);
    await act(async () => {
      liberar();
      await p1;
    });
    expect(api.abierta).toBe(false);
  });

  it("ante un corte la acción lanza y no se sabe", async () => {
    montar();
    act(() => api.abrir());
    await act(async () =>
      api.confirmar(async () => {
        lanzarSiEsCorte({ code: "" });
        return "no llega";
      }),
    );
    expect(api.error).toBe(MENSAJE_NO_SABEMOS);
  });

  it("si la acción lanza, vuelve a confirmando sin saber", async () => {
    montar();
    act(() => api.abrir());
    await act(async () =>
      api.confirmar(async () => {
        throw new Error("red");
      }),
    );
    expect(api.error).toBe(MENSAJE_NO_SABEMOS);
    expect(api.ocupada).toBe(false);
  });
});

describe("resultado que llega después de los 20 s", () => {
  it("hoja abierta: un éxito actúa como a tiempo", async () => {
    const alExito = vi.fn();
    const llegar = await vencida({ alExito });
    await llegar(null);
    expect(api.abierta).toBe(false);
    expect(alExito).toHaveBeenCalledTimes(1);
    expect(refrescar).not.toHaveBeenCalled();
  });

  it("hoja abierta: un fallo muestra su mensaje", async () => {
    const llegar = await vencida();
    await llegar("No se pudo borrar.");
    expect(api.error).toBe("No se pudo borrar.");
  });

  it("hoja cerrada: un fallo se ignora", async () => {
    const llegar = await vencida();
    act(() => api.cancelar());
    // Cerrar con "no sabemos" a la vista refresca; acá se mira lo que llega después.
    refrescar.mockClear();
    await llegar("No se pudo borrar.");
    expect(api.abierta).toBe(false);
    expect(refrescar).not.toHaveBeenCalled();
    act(() => api.abrir());
    expect(api.error).toBeNull();
  });

  it("cerrada y reabierta es otro intento: un éxito solo refresca", async () => {
    const alExito = vi.fn();
    const llegar = await vencida({ alExito });
    act(() => api.cancelar());
    // Cerrar con "no sabemos" a la vista refresca; acá se mira lo que llega después.
    refrescar.mockClear();
    act(() => api.abrir());
    await llegar(null);
    expect(refrescar).toHaveBeenCalledTimes(1);
    expect(alExito).not.toHaveBeenCalled();
    expect(api.abierta).toBe(true);
  });

  it.each([
    ["misma ruta", "/", {}, 1],
    ["otra ruta", "/otra", {}, 0],
    ["montado en toda la app", "/", { navegaAunqueSeHayaCerrado: false }, 0],
  ])("cerrada y la acción navega, %s", async (_, rutaAlLlegar, extra, veces) => {
    const alExito = vi.fn();
    const llegar = await vencida({ alExito, seguirOcupada: true, ...extra });
    act(() => api.cancelar());
    // Cerrar con "no sabemos" a la vista refresca; acá se mira lo que llega después.
    refrescar.mockClear();
    window.history.pushState({}, "", rutaAlLlegar);
    await llegar(null);
    window.history.pushState({}, "", "/");
    expect(alExito).toHaveBeenCalledTimes(veces);
    expect(refrescar).toHaveBeenCalledTimes(1 - veces);
  });
});
