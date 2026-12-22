// @vitest-environment jsdom
// Máquina "guardar → aviso → Guardar igual": transiciones puras y
// candado del hook (construido sobre `useEnvio`).
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import {
  siguienteEstadoGuardado,
  useGuardadoConAviso,
  type EstadoGuardado,
} from "@/components/ui/use-guardado-con-aviso";

type A = { producto: string };
const quieto: EstadoGuardado<A> = { fase: "quieto", error: null };
const sig = (e: EstadoGuardado<A>, ev: Parameters<typeof siguienteEstadoGuardado<A>>[1]) => siguienteEstadoGuardado<A>(e, ev);

describe("siguienteEstadoGuardado", () => {
  it("quieto → enviando descarta el error", () => {
    expect(sig({ fase: "quieto", error: { mensaje: "x" } }, { tipo: "empezar" })).toEqual({ fase: "enviando", aviso: null });
  });

  it("enviando → aviso → (Guardar igual) enviando retiene el aviso → enviado", () => {
    let e = sig(quieto, { tipo: "empezar" });
    e = sig(e, { tipo: "avisar", aviso: { producto: "Aceite" } });
    expect(e).toEqual({ fase: "aviso", aviso: { producto: "Aceite" }, error: null });
    e = sig(e, { tipo: "empezar" });
    expect(e).toEqual({ fase: "enviando", aviso: { producto: "Aceite" } });
    expect(sig(e, { tipo: "completar" })).toEqual({ fase: "enviado" });
  });

  it("aviso → descartarAviso → quieto", () => {
    const e = sig({ fase: "aviso", aviso: { producto: "Aceite" }, error: null }, { tipo: "descartarAviso" });
    expect(e).toEqual({ fase: "quieto", error: null });
  });

  it("fallar (también desde quieto, para validaciones) deja el mensaje y el lugar del corte", () => {
    expect(sig(quieto, { tipo: "fallar", mensaje: "falta algo" })).toEqual({ fase: "quieto", error: { mensaje: "falta algo" } });
    const lugar = { nombre: "Ventas", href: "/comprobantes" };
    expect(sig({ fase: "enviando", aviso: null }, { tipo: "fallar", mensaje: "corte", lugar })).toEqual({
      fase: "quieto",
      error: { mensaje: "corte", lugar },
    });
  });

  it("enviado es terminal: ignora todo", () => {
    const enviado: EstadoGuardado<A> = { fase: "enviado" };
    for (const ev of [
      { tipo: "empezar" },
      { tipo: "avisar", aviso: { producto: "x" } },
      { tipo: "fallar", mensaje: "m" },
      { tipo: "liberar" },
      { tipo: "descartarAviso" },
      { tipo: "limpiarError" },
    ] as const) {
      expect(sig(enviado, ev)).toBe(enviado);
    }
  });

  it("liberar solo actúa desde enviando; avisar y completar tampoco funcionan fuera de enviando", () => {
    expect(sig(quieto, { tipo: "liberar" })).toBe(quieto);
    expect(sig(quieto, { tipo: "completar" })).toBe(quieto);
    expect(sig(quieto, { tipo: "avisar", aviso: { producto: "x" } })).toBe(quieto);
    expect(sig({ fase: "enviando", aviso: null }, { tipo: "liberar" })).toEqual(quieto);
  });

  it("limpiarError borra el error en quieto y en aviso", () => {
    expect(sig({ fase: "quieto", error: { mensaje: "x" } }, { tipo: "limpiarError" })).toEqual(quieto);
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Hook = ReturnType<typeof useGuardadoConAviso<A>>;
let actual: Hook | null = null;
function Harness() {
  const g = useGuardadoConAviso<A>();
  useEffect(() => {
    actual = g;
  });
  return null;
}
let root: Root | null = null;
let el: HTMLDivElement | null = null;
async function montar() {
  el = document.createElement("div");
  root = createRoot(el);
  await act(async () => {
    root!.render(<Harness />);
  });
}
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  actual = null;
});

describe("useGuardadoConAviso", () => {
  it("candado síncrono: dos empezar() en el mismo tick, uno solo pasa", async () => {
    await montar();
    let resultados: boolean[] = [];
    await act(async () => {
      resultados = [actual!.empezar(), actual!.empezar()];
    });
    expect(resultados).toEqual([true, false]);
    expect(actual!.ocupado).toBe(true);
  });

  it("aviso → Guardar igual: el candado se libera al avisar y vuelve a tomarse", async () => {
    await montar();
    await act(async () => {
      actual!.empezar();
      actual!.avisar({ producto: "Aceite" });
    });
    expect(actual!.ocupado).toBe(false);
    expect(actual!.aviso).toEqual({ producto: "Aceite" });
    let ok = false;
    await act(async () => {
      ok = actual!.empezar();
    });
    expect(ok).toBe(true);
    expect(actual!.aviso).toBeNull();
    expect(actual!.avisoVisible).toEqual({ producto: "Aceite" });
  });

  it("cortar libera el candado y dice dónde mirar", async () => {
    await montar();
    await act(async () => {
      actual!.empezar();
      actual!.cortar({ nombre: "Ventas", href: "/comprobantes" });
    });
    expect(actual!.mensajeError).toContain("Fijate en Ventas antes de repetir.");
    expect(actual!.error!.lugar).toEqual({ nombre: "Ventas", href: "/comprobantes" });
    expect(actual!.ocupado).toBe(false);
  });

  it("completar deja el botón ocupado y liberar() posterior (finally) no lo reactiva", async () => {
    await montar();
    await act(async () => {
      actual!.empezar();
      actual!.completar();
      actual!.liberar();
    });
    expect(actual!.ocupado).toBe(true);
    expect(actual!.estado.fase).toBe("enviado");
  });
});
