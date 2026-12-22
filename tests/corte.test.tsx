// @vitest-environment jsdom
// Corte de red al guardar: cómo se reconoce, qué dice, y las piezas que bloquean
// el formulario mientras se envía.
import { renderToStaticMarkup } from "react-dom/server";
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
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { EN_VENTAS, esCorte, mensajeCorte } from "@/lib/dominio/corte";

describe("corte de red", () => {
  it.each([[{ code: "" }], [{}], [{ code: null }], [{ code: undefined }]])("%j es un corte", (error) => {
    expect(esCorte(error)).toBe(true);
  });

  it.each(["P0001", "PGRST116", "23505"])("con code %s contestó la base", (code) => {
    expect(esCorte({ code })).toBe(false);
  });

  it("el error dice dónde mirar, abre aparte y avisa que al salir se pierde", () => {
    const html = renderToStaticMarkup(<ErrorDeGuardado error={{ mensaje: mensajeCorte(EN_VENTAS), lugar: EN_VENTAS }} />);
    expect(html).toContain("Se cortó la conexión y no sabemos si quedó guardado. Fijate en Ventas antes de repetir.");
    expect(html).toContain('href="/comprobantes"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener"');
    expect(html).toContain("min-h-11");
    expect(html).toContain("Si salís de esta pantalla, lo que cargaste se pierde.");
  });

  it("un error común no ofrece el link", () => {
    const html = renderToStaticMarkup(<ErrorDeGuardado error={{ mensaje: "Revisá el monto." }} />);
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("se pierde");
  });
});

describe("piezas para no cambiar nada mientras se envía", () => {
  it("el fieldset no ocupa lugar", () => {
    const html = renderToStaticMarkup(
      <CamposBloqueables bloqueado>
        <input />
      </CamposBloqueables>,
    );
    expect(html).toBe('<fieldset disabled="" class="contents"><input/></fieldset>');
  });

  it("mientras guarda, «Cancelar» (link) queda bloqueado y no responde al clic", () => {
    const el = document.createElement("div");
    el.innerHTML = renderToStaticMarkup(<AccionesForm etiqueta="Guardar" cargando cancelarHref="/volver" />);
    expect(el.querySelector("a")!.getAttribute("aria-disabled")).toBe("true");
    el.innerHTML = renderToStaticMarkup(<AccionesForm etiqueta="Guardar" cancelarHref="/volver" />);
    expect(el.querySelector("a")!.hasAttribute("aria-disabled")).toBe(false);
  });
});
