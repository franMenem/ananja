// @vitest-environment jsdom
// "Cancelar" mientras se guarda: ni el clic ni el teclado (que dispara clic) navegan.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- no va al <a>
  default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { AccionesForm } from "@/components/ui/acciones-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("AccionesForm: Cancelar durante el guardado", () => {
  it.each([
    [true, true],
    [false, false],
  ])("cargando=%s: el clic queda anulado=%s", async (cargando, anulado) => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => root.render(<AccionesForm etiqueta="Guardar" cargando={cargando} cancelarHref="#volver" />));
    const clic = new MouseEvent("click", { bubbles: true, cancelable: true });
    await act(async () => void el.querySelector("a")!.dispatchEvent(clic));
    expect(clic.defaultPrevented).toBe(anulado);
    act(() => root.unmount());
    el.remove();
  });
});
