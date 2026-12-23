// @vitest-environment jsdom
// `/mi/pagar`: precarga del monto, lecturas fallidas y los tres estados del
// encargado. Datos inventados.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/mi/pagar",
  useSearchParams: () => new URLSearchParams(),
}));
const informar = vi.fn<(...a: unknown[]) => Promise<{ error: null }>>(async () => ({ error: null }));
let encargado: { data: { id: string; nombre: string } | null; error: string | null } = { data: null, error: null };
vi.mock("@/lib/revendedores", async (original) => ({
  ...(await original<typeof import("@/lib/revendedores")>()),
  informarPagoRevendedor: (...a: unknown[]) => informar(...a),
  leerMiEncargado: async () => encargado,
  listarPagosRevendedor: async () => ({ data: [], error: null }),
}));
vi.mock("@/lib/data/revendedores", () => ({ leerDeudaVendedor: async () => ({ data: 250000, error: null }) }));
vi.mock("@/lib/storage", () => ({ ArchivoInvalidoError: class extends Error {}, subirComprobantePagoRevendedor: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/sesion-actual", () => ({ sesionActual: async () => ({ vendedor: { id: "v1" } }) }));

import PagarPage from "@/app/(mi)/mi/pagar/page";
import { PagoForm } from "@/components/mi/pago-form";
import { PageHeaderProvider } from "@/components/page-header-context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
function montar(nodo: React.ReactNode) {
  const c = document.createElement("div");
  document.body.appendChild(c);
  root = createRoot(c);
  act(() => root!.render(createElement(PageHeaderProvider, null, nodo)));
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  encargado = { data: null, error: null };
  vi.clearAllMocks();
});

const monto = () => document.querySelector<HTMLInputElement>("#monto")!.value;
const texto = () => document.body.textContent!.replaceAll(" ", " ");
const PROPS = { vendedorId: "v1", encargado: null, debeCentavos: 250000, pendienteCentavos: 50000, sugeridoCentavos: 200000 };

describe("PagoForm", () => {
  it("con todo leído precarga el monto y muestra lo informado", () => {
    montar(<PagoForm {...PROPS} />);
    expect(monto()).toBe("2.000,00");
    expect(texto()).toContain("Ya informaste $ 500,00");
  });

  it("deuda sin leer: '—', aviso y monto vacío", () => {
    montar(<PagoForm {...PROPS} debeCentavos={null} />);
    expect(monto()).toBe("");
    expect(texto()).toContain("Le debés a Ananja —");
    expect(texto()).toContain("No se pudo cargar tu deuda.");
  });

  it("pagos sin leer: aviso en vez de 'Ya informaste' y monto vacío", () => {
    montar(<PagoForm {...PROPS} pendienteCentavos={null} />);
    expect(monto()).toBe("");
    expect(texto()).not.toContain("Ya informaste");
    expect(texto()).toContain("No se pudieron cargar tus pagos anteriores");
  });

  it("con la deuda sin leer se puede informar el pago igual", async () => {
    montar(<PagoForm {...PROPS} encargado={{ id: "e1", nombre: "Tamara" }} debeCentavos={null} />);
    const input = document.querySelector<HTMLInputElement>("#monto")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "1500");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const boton = (t: string) =>
      Array.from(document.querySelectorAll<HTMLElement>("button, label")).find((e) => e.textContent?.trim() === t)!;
    act(() => boton("Efectivo").click());
    await act(async () => {
      document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(informar).toHaveBeenCalledTimes(1);
    expect(informar.mock.calls[0][2]).toMatchObject({ p_monto_centavos: 150000, p_medio_pago: "efectivo" });
  });
});

describe("/mi/pagar: los tres estados del encargado", () => {
  const pintar = async () =>
    renderToStaticMarkup(<PageHeaderProvider>{await PagarPage()}</PageHeaderProvider>).replaceAll(" ", " ");

  it("con encargado le paga a esa persona", async () => {
    encargado = { data: { id: "e1", nombre: "Tamara" }, error: null };
    const html = await pintar();
    expect(html).toContain("<form");
    expect(html).toContain("Cuando Tamara confirme");
  });

  it("sin encargado paga a Ananja", async () => {
    const html = await pintar();
    expect(html).toContain("<form");
    expect(html).toContain("Transferí a la cuenta de Ananja");
  });

  it("si no se pudo leer: sin formulario, aviso, Reintentar y vuelta a /mi", async () => {
    encargado = { data: null, error: "falla" };
    const html = await pintar();
    expect(html).not.toContain("<form");
    expect(html).not.toContain("Ananja");
    expect(html).toContain("No se pudo cargar tu encargado");
    expect(html).toContain("Reintentar");
    expect(html).toContain('href="/mi"');
  });
});
