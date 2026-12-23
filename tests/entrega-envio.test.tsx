// @vitest-environment jsdom
// Entrega y devolución: nada cambia mientras se envía o se espera un aviso,
// cortes de red (con y sin degustación) y reparto en 0. Datos inventados.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ErrorRpc = { message: string; code?: string; details?: string };
type Resp = { error: ErrorRpc | null };
const rpc = vi.fn<(nombre: string, args: Record<string, unknown>) => Promise<Resp>>();
const degustar = vi.fn<(...a: unknown[]) => Promise<Resp>>();
const buscar = vi.fn<() => Promise<unknown[]>>();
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
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({
    rpc: (n: string, a: Record<string, unknown>) =>
      n === "guardar_una_vez" ? rpc(a.p_operacion as string, a.p_args as never) : rpc(n, a as never),
  }) }));
vi.mock("@/lib/ferias", async (original) => ({
  ...(await original<typeof import("@/lib/ferias")>()),
  // La función real nunca lanza: una excepción vuelve como corte.
  feriaCargarDegustacion: async (_supabase: unknown, ...a: unknown[]) => {
    try {
      return await degustar(...a);
    } catch {
      return { error: { message: "TypeError: Failed to fetch", code: "" } };
    }
  },
}));
vi.mock("@/lib/revendedores", () => ({ buscarCargasParecidas: () => buscar() }));

import { EntregaForm } from "@/components/revendedores/entrega-form";
import type { LoteConStockDeProducto } from "@/lib/dominio/lotes-disponibles";
import { leerPendientes } from "@/lib/guardados-pendientes";
import { recordarPersona } from "@/lib/sesion-vencida";
import type { Tables } from "@/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PRODUCTOS = [{ id: "p1", nombre: "Botella 500 ml" }, { id: "p2", nombre: "Botella 250 ml" }] as Tables<"productos">[];
const lote = (loteId: string, fecha: string): LoteConStockDeProducto => ({
  loteId,
  productoId: "p1",
  fecha,
  quedan: 8,
  costoUnitarioCentavos: null,
  precioMinoristaSugeridoCentavos: null,
  costoAnanjaCentavos: 10000,
});
const LOTES = [lote("l1", "2020-01-05"), lote("l2", "2020-02-05"), { ...lote("l3", "2020-01-05"), productoId: "p2" }];
const PARECIDA = { seccion: "entrega", id: "x", productoNombre: "Botella 500 ml", cantidad: 1, montoCentavos: null, fecha: "2020-03-01", createdAt: "2020-03-01T12:00:00Z" };
const CORTE: Resp = { error: { message: "TypeError: Failed to fetch", code: "" } };
const SIN_CARGAR = "Al reintentar también se carga la degustación.";
const REINTENTAR = "Se cortó la conexión y no sabemos si quedó guardado. Tocá Reintentar: si ya estaba, no se carga dos veces.";

let root: Root | null = null;
let el: HTMLDivElement | null = null;
async function montar(extra: Partial<React.ComponentProps<typeof EntregaForm>> = {}) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () =>
    root!.render(
      <EntregaForm vendedorId="v1" vendedorNombre="Persona Inventada" productos={PRODUCTOS} tipoInicial="entrega" lotesConStock={LOTES} {...extra} />,
    ),
  );
}
beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ error: null });
  degustar.mockReset();
  degustar.mockResolvedValue({ error: null });
  buscar.mockReset();
  buscar.mockResolvedValue([]);
  push.mockClear();
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  root = null;
});

const q = <T extends Element>(sel: string) => el!.querySelector<T>(sel)!;
const boton = (texto: string) => Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.startsWith(texto))!;
const clic = (texto: string) => act(async () => boton(texto).click());
const tocar = (etiqueta: string) => act(async () => q<HTMLButtonElement>(`button[aria-label="${etiqueta}"]`).click());
const sumar = () => tocar("Sumar una unidad de Botella 500 ml");
const enviarFormulario = () =>
  act(async () => void q("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const precio = () => q<HTMLInputElement>('input[id^="costo-"]');
const bloqueado = (e: Element) => e.matches(":disabled");
async function revisar(extra?: Parameters<typeof montar>[0]) {
  await montar(extra);
  await sumar();
  await enviarFormulario();
}

describe("entrega: nada cambia mientras se envía", () => {
  it("precios y cantidades quedan fijos en vuelo, y vuelven", async () => {
    await revisar();
    let soltar!: (r: Resp) => void;
    rpc.mockImplementationOnce(() => new Promise((r) => (soltar = r)));
    await clic("Confirmar entrega");
    const campos = () => [precio(), q('button[aria-label="Sumar una unidad de Botella 500 ml"]'), q('input[type="date"]')];
    expect(campos().map(bloqueado)).toEqual([true, true, true]);
    await act(async () => soltar({ error: { message: "NO_AUTORIZADO", code: "P0001" } }));
    expect(campos().map(bloqueado)).toEqual([false, false, false]);
  });

  it("con «ya hay una entrega igual» a la vista los precios están fijos; tras un corte, reintenta sin buscar", async () => {
    buscar.mockResolvedValue([PARECIDA]);
    await revisar();
    await clic("Confirmar entrega");
    expect(rpc).not.toHaveBeenCalled();
    expect(bloqueado(precio())).toBe(true);
    expect(bloqueado(boton("Guardar igual"))).toBe(false);

    rpc.mockResolvedValueOnce(CORTE);
    await clic("Guardar igual");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(el!.textContent).toContain(REINTENTAR);
    expect(q('a[target="_blank"]').getAttribute("href")).toBe("/revendedores/v1");
    expect(bloqueado(precio())).toBe(false);

    await clic("Reintentar");
    expect(buscar).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
  });

  it("devolución en vuelo: los campos quedan fijos", async () => {
    await montar({ tipoInicial: "devolucion", soloDevolucion: true });
    await sumar();
    rpc.mockImplementationOnce(() => new Promise(() => {}));
    await enviarFormulario();
    expect(bloqueado(q('input[type="date"]'))).toBe(true);
    expect(bloqueado(q("textarea"))).toBe(true);
  });

  it("con botellas en los pedidos y el reparto en 0, no pasa a la revisión", async () => {
    await montar();
    await sumar();
    await tocar("Restar una unidad del pedido del 5/1 de Botella 500 ml");
    await enviarFormulario();
    expect(el!.textContent).toContain("Revisá de qué pedido sale Botella 500 ml: las cantidades por pedido no suman 1.");
    expect(el!.textContent).not.toContain("Confirmar entrega");
  });
});

it("un tamaño que se subió y volvió a 0 no traba la entrega de otro", async () => {
  await montar();
  await sumar();
  await tocar("Restar una unidad de Botella 500 ml");
  await tocar("Sumar una unidad de Botella 250 ml");
  await enviarFormulario();
  expect(boton("Confirmar entrega")).toBeDefined();
});

describe("entrega de feria con degustación: los tres cortes", () => {
  const feria = { feriaId: "f1", volverHref: "/ferias/f1" };
  const degustacion = () => tocar("Sumar una unidad de Botella 500 ml para degustación");

  it.each([
    ["error sin code", () => rpc.mockResolvedValueOnce(CORTE)],
    ["excepción", () => rpc.mockRejectedValueOnce(new Error("sin red"))],
  ])("se corta la entrega (%s): avisa que la degustación no se cargó", async (_que, cortar) => {
    await montar(feria);
    await sumar();
    await degustacion();
    await enviarFormulario();
    cortar();
    await clic("Confirmar entrega");
    expect(el!.textContent).toContain(REINTENTAR);
    expect(el!.textContent).toContain(SIN_CARGAR);
    expect(q('a[target="_blank"]').getAttribute("href")).toBe("/ferias/f1");
    expect(degustar).not.toHaveBeenCalled();
  });

  it.each([
    ["error sin code", () => degustar.mockResolvedValueOnce(CORTE)],
    ["excepción", () => degustar.mockRejectedValueOnce(new Error("sin red"))],
  ])("la entrega quedó y se corta la degustación (%s): no navega y reintenta solo la degustación", async (_que, cortar) => {
    await montar(feria);
    await sumar();
    await degustacion();
    await enviarFormulario();
    cortar();
    await clic("Confirmar entrega");
    expect(push).not.toHaveBeenCalled();
    expect(el!.textContent).toContain("La entrega ya quedó guardada. Falta la degustación.");
    expect(el!.textContent).toContain(REINTENTAR);

    // Otro corte: el aviso sigue.
    cortar();
    await clic("Reintentar");
    expect(el!.textContent).toContain("La entrega ya quedó guardada. Falta la degustación.");

    await clic("Reintentar");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(degustar).toHaveBeenCalledTimes(3);
    expect(degustar.mock.calls[0]).toHaveLength(2);
    expect(degustar.mock.calls[2]).toEqual(degustar.mock.calls[0]);
    expect(push).toHaveBeenCalledWith("/ferias/f1");
  });

  it("la entrega quedó, se corta la degustación y la persona la edita: no sale otra entrega", async () => {
    await montar(feria);
    await sumar();
    await degustacion();
    await enviarFormulario();
    degustar.mockResolvedValueOnce(CORTE);
    await clic("Confirmar entrega");
    await degustacion();
    await enviarFormulario();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(degustar).toHaveBeenCalledTimes(2);
  });

  it("la entrega quedó y la base rechaza la degustación: viaja el código", async () => {
    degustar.mockResolvedValueOnce({ error: { message: "STOCK_INSUFICIENTE", code: "P0001" } });
    await montar(feria);
    await sumar();
    await degustacion();
    await enviarFormulario();
    await clic("Confirmar entrega");
    expect(push).toHaveBeenCalledWith("/ferias/f1?errorDegustacion=STOCK_INSUFICIENTE");
  });

  it("solo degustación y se corta: mensaje de corte con la feria", async () => {
    degustar.mockResolvedValueOnce(CORTE);
    await montar(feria);
    await degustacion();
    await enviarFormulario();
    expect(el!.textContent).toContain(REINTENTAR);
    expect(el!.textContent).not.toContain(SIN_CARGAR);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("entrega de feria cortada: lo que queda anotado", () => {
  beforeEach(() => {
    window.localStorage.clear();
    recordarPersona({ userId: "u1", email: null });
  });

  it.each([
    [true, "La degustación no se cargó: cargala desde la feria."],
    [false, undefined],
  ])("con degustación: %s", async (conDegustacion, falta) => {
    await montar({ feriaId: "f1", volverHref: "/ferias/f1" });
    await sumar();
    if (conDegustacion) await tocar("Sumar una unidad de Botella 500 ml para degustación");
    await enviarFormulario();
    rpc.mockResolvedValueOnce(CORTE);
    await clic("Confirmar entrega");
    const [entrada] = leerPendientes("u1");
    expect(entrada).toMatchObject({ operacion: "registrar_entrega_revendedor", estado: "corte" });
    expect(entrada.falta).toBe(falta);
  });
});
