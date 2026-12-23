// @vitest-environment jsdom
// Revisiones de pedido y de entrega: si "Guardar igual" falla, el foco va al
// botón de confirmar. Datos inventados.
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Resp = { data?: unknown; error: { message: string; details?: string; code?: string } | null };
const rpc = vi.fn<() => Promise<Resp>>();
const crearLote = vi.fn<() => Promise<Resp>>();
const parecidas = vi.fn<() => Promise<unknown[]>>();

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- no va al <a>
  default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/",
}));
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/components/app/form-header-desktop", () => ({ FormHeaderDesktop: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/vendedor-actual", () => ({
  useVendedorActual: () => ({ vendedor: { id: "v1", nombre: "Persona" }, loading: false }),
}));
vi.mock("@/lib/data/insumos", () => ({
  listarRecetas: async () => ({ data: [{ producto_id: "p1", insumo_id: "i1", cantidad: 1 }] }),
  listarInsumosActivos: async () => ({ data: [{ id: "i1", nombre: "Etiqueta", tipo: "envase", unidad: "unidad" }] }),
}));
vi.mock("@/lib/lotes", async (original) => ({
  ...(await original<typeof import("@/lib/lotes")>()), crearLote: () => crearLote() }));
vi.mock("@/lib/revendedores", () => ({ buscarCargasParecidas: () => parecidas() }));

import { EntregaForm } from "@/components/revendedores/entrega-form";
import { LoteForm } from "@/components/stock/lote-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;

beforeEach(() => {
  window.scrollTo = () => {};
  rpc.mockReset();
  crearLote.mockReset();
  parecidas.mockReset().mockResolvedValue([]);
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  document.body.innerHTML = "";
});

async function montar(formulario: ReactElement) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(formulario));
}

const boton = (texto: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(texto))!;
const clic = (destino: () => HTMLButtonElement) => act(async () => destino().click());
const sumar = () => clic(() => document.querySelector<HTMLButtonElement>('button[aria-label^="Sumar"]')!);
const OTRA: Resp = { error: { message: "OTRA", code: "XX000" } };

async function fallarGuardarIgual() {
  boton("Guardar igual").focus();
  await clic(() => boton("Guardar igual"));
}

async function llegarALaRevisionDeEntrega() {
  await montar(
    <EntregaForm
      vendedorId="v1"
      vendedorNombre="Persona"
      productos={[{ id: "p1", nombre: "Aceite 500" }] as never}
      tipoInicial="entrega"
      lotesConStock={[]}
    />,
  );
  await sumar();
  await clic(() => boton("Revisar entrega"));
  for (const input of document.querySelectorAll<HTMLInputElement>("input[inputmode]")) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "100");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  await clic(() => boton("Confirmar entrega"));
}

describe("foco después de 'Guardar igual' en una revisión", () => {
  it("pedido: va a «Confirmar», no a «Volver a editar»", async () => {
    crearLote
      .mockResolvedValueOnce({
        error: {
          message: "INSUMO_INSUFICIENTE",
          code: "P0001",
          details: JSON.stringify({ insumo: "Etiqueta", insumo_id: "i1", disponible: -2 }),
        },
      })
      .mockResolvedValue(OTRA);
    await montar(
      <LoteForm productos={[{ id: "p1", nombre: "Aceite 500", presentacion_ml: 500 }]} ultimoLoteDolarCentavos={100000} />,
    );
    await sumar();
    await clic(() => document.querySelector<HTMLButtonElement>("form button[type=submit]")!);
    await clic(() => boton("Confirmar"));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Hay -2 de Etiqueta");
    await fallarGuardarIgual();
    expect(crearLote).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(boton("Confirmar"));
  });

  it("entrega, aviso de stock", async () => {
    rpc
      .mockResolvedValueOnce({ error: { message: "STOCK_INSUFICIENTE", code: "P0001", details: "{}" } })
      .mockResolvedValue(OTRA);
    await llegarALaRevisionDeEntrega();
    await fallarGuardarIgual();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(boton("Confirmar entrega"));
  });

  it("entrega, «ya hay una igual»", async () => {
    parecidas.mockResolvedValue([
      { seccion: "entrega", id: "e1", productoNombre: "Aceite 500", cantidad: 1, montoCentavos: null, fecha: "2020-01-05", createdAt: "2020-01-05T12:00:00Z" },
    ]);
    rpc.mockResolvedValue(OTRA);
    await llegarALaRevisionDeEntrega();
    await fallarGuardarIgual();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(boton("Confirmar entrega"));
  });
});
