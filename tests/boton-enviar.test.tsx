// @vitest-environment jsdom
// El botón de los links de mail: si el envío tarda, lo dice; no corta ni reenvía.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BotonEnviar } from "@/components/auth/boton-enviar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let caja: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  caja = document.createElement("div");
  document.body.append(caja);
  root = createRoot(caja);
});
afterEach(() => {
  act(() => root.unmount());
  caja.remove();
  vi.useRealTimers();
});

const AVISO = "Está tardando.";
const enviar = async (avisoDemora?: string) => {
  const accion = vi.fn(() => new Promise<void>(() => {}));
  await act(async () =>
    root.render(
      <form action={accion}>
        <BotonEnviar texto="Continuar" textoEnviando="Un momento…" avisoDemora={avisoDemora} />
      </form>,
    ),
  );
  await act(async () => caja.querySelector("button")!.click());
  return accion;
};

describe("BotonEnviar", () => {
  it("a los 20 s de espera avisa, y sigue ocupado sin reenviar", async () => {
    const accion = await enviar(AVISO);
    await act(async () => vi.advanceTimersByTimeAsync(19_999));
    expect(caja.textContent).toContain("Un momento…");
    expect(caja.textContent).not.toContain(AVISO);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(caja.querySelector('[role="status"]')!.textContent).toBe(AVISO);
    expect(caja.querySelector("button")!.disabled).toBe(true);
    expect(accion).toHaveBeenCalledTimes(1);
  });

  it("sin texto de demora no agrega nada", async () => {
    await enviar();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(caja.querySelector('[role="status"]')).toBeNull();
  });
});

describe("/auth/confirm", () => {
  it("pasa el aviso de demora al botón", async () => {
    const { default: Pagina } = await import("@/app/auth/confirm/page");
    const nodo = await Pagina({
      searchParams: Promise.resolve({ code: "abc" }),
      params: Promise.resolve({}),
    });
    const buscar = (n: unknown): string | undefined => {
      if (Array.isArray(n)) return n.map(buscar).find(Boolean);
      const props = (n as { props?: { avisoDemora?: string; children?: unknown } } | null)?.props;
      return props?.avisoDemora ?? (props ? buscar(props.children) : undefined);
    };
    expect(buscar(nodo)).toBe(
      "Está tardando. Si no avanza, recargá la página. Si el link ya se usó, pedí uno nuevo desde el ingreso.",
    );
  });
});
