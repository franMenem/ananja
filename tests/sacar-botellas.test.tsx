// @vitest-environment jsdom
// "Sacar botellas": el stock lo controla la base. Avisos, "Guardar igual" y "Corregir cantidad". Datos inventados.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
const refresh = vi.fn();
type Resp = { data: unknown; error: { message: string; details?: string | null } | null };
const rpc = vi.fn<(nombre: string, args: Record<string, unknown>) => Promise<Resp>>();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/cargar/cargar-provider", () => ({ useCargar: () => ({ abrir: () => {} }) }));
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/components/app/form-header-desktop", () => ({ FormHeaderDesktop: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/vendedor-actual", () => ({ useVendedorActual: () => ({ vendedor: { nombre: "Persona Inventada" }, loading: false }) }));

import { MovimientoForm } from "@/components/stock/movimiento-form";
import type { LoteConStockDeProducto } from "@/lib/dominio/lotes-disponibles";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PRODUCTOS = [
  { id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 },
  { id: "p2", nombre: "Botella 250 ml", presentacion_ml: 250 },
];
const lote = (loteId: string, fecha: string, quedan: number): LoteConStockDeProducto => ({
  loteId,
  productoId: "p1",
  fecha,
  quedan,
  costoUnitarioCentavos: null,
  precioMinoristaSugeridoCentavos: null,
  costoAnanjaCentavos: null,
});
const UN_LOTE = [lote("l1", `${new Date().getFullYear()}-01-05`, 8)];
const DOS_LOTES = [lote("l1", "2020-01-05", 8), lote("l2", "2020-02-05", 8)];

const OK: Resp = { data: { ok: true }, error: null };
const falla = (message: string, detail?: unknown): Resp => ({
  data: null,
  error: { message, details: detail === undefined ? null : JSON.stringify(detail) },
});

let root: Root | null = null;
let el: HTMLDivElement | null = null;

function pintar(lotes: LoteConStockDeProducto[]) {
  act(() => root!.render(<MovimientoForm productos={PRODUCTOS} lotesConStock={lotes} motivoInicial="rotura" />));
}
function montar(lotes = UN_LOTE) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  pintar(lotes);
}
beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue(OK);
  push.mockClear();
  refresh.mockClear();
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  root = null;
});

const boton = (texto: string) =>
  Array.from(el!.querySelectorAll("button")).find((b) => b.textContent?.startsWith(texto));
const clic = (texto: string) => act(async () => boton(texto)!.click());
async function sumar(veces: number) {
  for (let i = 0; i < veces; i++) {
    await act(async () => el!.querySelector<HTMLButtonElement>('button[aria-label="Sumar una unidad"]')!.click());
  }
}
const guardar = () =>
  act(async () => {
    el!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
const aviso = () => el!.querySelector('[role="alert"]')?.textContent ?? null;
const mandado = (i = 0) => rpc.mock.calls[i][1];

const escribir = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
async function borrarYEscribir12() {
  const campo = el!.querySelector<HTMLInputElement>('input[aria-label="Cantidad"]')!;
  campo.setSelectionRange(campo.value.length, campo.value.length);
  for (const tecla of ["Backspace", "1", "2"]) {
    await act(async () => {
      const { value } = campo;
      const fin = campo.selectionEnd!;
      let desde = campo.selectionStart!;
      if (tecla === "Backspace" && desde === fin) desde = Math.max(desde - 1, 0);
      const letra = tecla === "Backspace" ? "" : tecla;
      escribir.call(campo, value.slice(0, desde) + letra + value.slice(fin));
      campo.setSelectionRange(desde + letra.length, desde + letra.length);
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
}

describe("Sacar botellas", () => {
  it("borrar y escribir 12 manda 12, sin permiso de dejar negativo, y vuelve a botellas", async () => {
    montar();
    await borrarYEscribir12();
    await guardar();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(mandado()).toMatchObject({ p_permitir_negativo: false, p_filas: [{ lote_id: "l1", cantidad: 12 }] });
    expect(push).toHaveBeenCalledWith("/stock");
  });

  it("sin stock total: el aviso de siempre con los números de la base, y «Guardar igual» manda las mismas filas", async () => {
    rpc.mockResolvedValueOnce(falla("STOCK_INSUFICIENTE", { producto: "Botella 500 ml", producto_id: "p1", disponible: 2 }));
    montar();
    await sumar(4);
    await guardar();
    expect(aviso()).toContain("Este egreso deja el stock de Botella 500 ml en -3 (stock actual: 2).");
    expect(push).not.toHaveBeenCalled();
    expect(boton("Guardar egreso")!.disabled).toBe(true);

    await clic("Guardar igual");
    expect(mandado(1)).toEqual({ ...mandado(0), p_permitir_negativo: true });
    expect(push).toHaveBeenCalledWith("/stock");
  });

  it.each([
    [3, "Del pedido del 5 ene quedan 3. ¿Querés guardarlo igual?"],
    [1, "Del pedido del 5 ene queda 1. ¿Querés guardarlo igual?"],
  ])("el pedido no alcanza (quedan %i)", async (disponible, texto) => {
    rpc.mockResolvedValueOnce(falla("STOCK_LOTE_INSUFICIENTE", { lote_id: "l1", producto_id: "p1", disponible }));
    montar();
    await guardar();
    expect(aviso()).toContain(texto);
    expect(boton("Corregir cantidad")).toBeDefined();
    expect(boton("Guardar igual")).toBeDefined();
  });

  it.each([
    ["sin detail", falla("STOCK_INSUFICIENTE")],
    ["con otra forma", falla("STOCK_LOTE_INSUFICIENTE", { otra: 1 })],
    ["con un pedido que la pantalla no conoce", falla("STOCK_LOTE_INSUFICIENTE", { lote_id: "lx", disponible: 1 })],
    ["que no es JSON", { data: null, error: { message: "STOCK_INSUFICIENTE", details: "roto" } }],
  ])("detail %s: aviso sin números, con los dos botones", async (_que, respuesta) => {
    rpc.mockResolvedValueOnce(respuesta);
    montar();
    await guardar();
    expect(el!.querySelector('[role="alert"] p')!.textContent).toBe("No hay tantas botellas en el depósito.");
    expect(boton("Corregir cantidad")).toBeDefined();
    expect(boton("Guardar igual")).toBeDefined();
  });

  it("cambiar la cantidad cierra el aviso", async () => {
    rpc.mockResolvedValueOnce(falla("STOCK_INSUFICIENTE", { disponible: 0 }));
    montar();
    await guardar();
    await sumar(1);
    expect(boton("Guardar igual")).toBeUndefined();
    expect(boton("Guardar egreso")!.disabled).toBe(false);
  });

  it("cambiar el producto cierra el aviso", async () => {
    rpc.mockResolvedValueOnce(falla("STOCK_INSUFICIENTE", { disponible: 0 }));
    montar();
    await guardar();
    await clic("Botella 250 ml");
    expect(boton("Guardar igual")).toBeUndefined();
  });

  it("cambiar el reparto cierra el aviso", async () => {
    rpc.mockResolvedValueOnce(falla("STOCK_LOTE_INSUFICIENTE", { lote_id: "l1", disponible: 0 }));
    montar(DOS_LOTES);
    await guardar();
    expect(boton("Guardar igual")).toBeDefined();
    await act(async () =>
      el!.querySelector<HTMLButtonElement>('button[aria-label="Sumar una unidad del pedido del 5/2"]')!.click(),
    );
    expect(boton("Guardar igual")).toBeUndefined();
  });

  it("«Corregir cantidad» pide los datos de nuevo y el reparto se rehace al llegar, conservando lo cargado", async () => {
    rpc.mockResolvedValueOnce(falla("STOCK_LOTE_INSUFICIENTE", { lote_id: "l1", disponible: 0 }));
    montar(DOS_LOTES);
    await sumar(1);
    await guardar();
    expect(refresh).not.toHaveBeenCalled();
    await clic("Corregir cantidad");
    expect(boton("Guardar igual")).toBeUndefined();
    expect(refresh).toHaveBeenCalledTimes(1);

    // Llegan los datos nuevos: del pedido viejo ya no queda nada.
    pintar([lote("l1", "2020-01-05", 0), lote("l2", "2020-02-05", 8)]);
    expect(el!.textContent).not.toContain("quedan 8 · ");
    expect(el!.querySelector<HTMLInputElement>('input[aria-label="Cantidad"]')!.value).toBe("2");
    expect((el!.querySelector("select") as HTMLSelectElement).value).toBe("rotura");
    await guardar();
    expect(mandado(1).p_filas).toEqual([{ lote_id: "l2", cantidad: 2 }]);
  });

  it("con varios pedidos, los datos nuevos se ven sin tocar nada", async () => {
    rpc.mockResolvedValueOnce(falla("STOCK_LOTE_INSUFICIENTE", { lote_id: "l1", disponible: 0 }));
    montar(DOS_LOTES);
    await guardar();
    await clic("Corregir cantidad");
    pintar([lote("l1", "2020-01-05", 3), lote("l2", "2020-02-05", 8)]);
    expect(el!.textContent).toContain("quedan 3");
  });

  it("otro error se muestra como error, sin aviso", async () => {
    rpc.mockResolvedValueOnce(falla("ALGO_RARO"));
    montar();
    await guardar();
    expect(aviso()).toContain("No se pudo guardar el movimiento. Probá de nuevo.");
    expect(boton("Guardar igual")).toBeUndefined();
  });

  it("dos toques en «Guardar» mandan una sola vez", async () => {
    let soltar: (r: Resp) => void = () => {};
    rpc.mockImplementationOnce(() => new Promise((r) => (soltar = r)));
    montar();
    await guardar();
    await guardar();
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async () => soltar(OK));
  });
});

const campoNota = () => el!.querySelector<HTMLInputElement>('input[placeholder="Ej. rotura"]')!;
const campoCantidad = () => el!.querySelector<HTMLInputElement>('input[aria-label="Cantidad"]')!;
const motivo = () => el!.querySelector<HTMLSelectElement>("select")!;
async function escribirNota(valor: string) {
  await act(async () => {
    escribir.call(campoNota(), valor);
    campoNota().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function elegirMotivo(valor: string) {
  await act(async () => {
    motivo().value = valor;
    motivo().dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const SIN_STOCK = falla("STOCK_INSUFICIENTE", { producto: "Botella 500 ml", producto_id: "p1", disponible: 0 });

/** Guarda y deja la llamada en vuelo. */
async function enVuelo(lotes = UN_LOTE) {
  let soltar: (r: Resp) => void = () => {};
  rpc.mockImplementationOnce(() => new Promise((r) => (soltar = r)));
  montar(lotes);
  await guardar();
  return (r: Resp) => act(async () => soltar(r));
}

describe("Sacar botellas: nada cambia mientras se envía", () => {
  it("tamaño, cantidad, reparto, motivo, nota y «Cargarla como venta» quedan deshabilitados y vuelven", async () => {
    const soltar = await enVuelo(DOS_LOTES);
    const campos = () => [
      boton("Botella 250 ml")!,
      campoCantidad(),
      el!.querySelector('button[aria-label="Sumar una unidad"]')!,
      el!.querySelector('button[aria-label="Sumar una unidad del pedido del 5/2"]')!,
      motivo(),
      campoNota(),
      boton("Cargarla como venta")!,
    ];
    expect(campos().map((c) => c.matches(":disabled"))).toEqual(Array(7).fill(true));
    await soltar(SIN_STOCK);
    expect(campos().map((c) => c.matches(":disabled"))).toEqual(Array(7).fill(false));
  });

  it("tocar otro tamaño o «+» en vuelo no cambia nada, y «Guardar igual» manda el mismo intento", async () => {
    const soltar = await enVuelo();
    await clic("Botella 250 ml");
    await sumar(2);
    await soltar(SIN_STOCK);
    expect(campoCantidad().value).toBe("1");
    expect(boton("Botella 500 ml")!.getAttribute("aria-pressed")).toBe("true");
    await clic("Guardar igual");
    expect(mandado(1)).toEqual({ ...mandado(0), p_permitir_negativo: true });
  });

  it("si el reparto cambia igual (llegan datos nuevos), el aviso del intento viejo no se muestra", async () => {
    const soltar = await enVuelo();
    pintar([lote("l9", "2020-03-05", 8)]);
    await soltar(SIN_STOCK);
    expect(boton("Guardar igual")).toBeUndefined();
    expect(boton("Guardar egreso")!.disabled).toBe(false);
    await guardar();
    expect(mandado(1)).toMatchObject({ p_permitir_negativo: false, p_filas: [{ lote_id: "l9", cantidad: 1 }] });
  });

  it.each([
    ["la nota", () => escribirNota("se cayó una caja"), { p_nota: "se cayó una caja" }],
    ["el motivo", () => elegirMotivo("regalo"), { p_motivo: "regalo" }],
  ])("cambiar %s con el aviso a la vista lo cierra: se guarda lo que se ve", async (_que, cambiar, esperado) => {
    const soltar = await enVuelo();
    await soltar(SIN_STOCK);
    await cambiar();
    expect(boton("Guardar igual")).toBeUndefined();
    rpc.mockResolvedValueOnce(SIN_STOCK);
    await guardar();
    await clic("Guardar igual");
    expect(mandado(2)).toMatchObject({ ...esperado, p_permitir_negativo: true });
  });

  it("si se envió con Enter desde un campo, el foco vuelve ahí", async () => {
    let soltar: (r: Resp) => void = () => {};
    rpc.mockImplementationOnce(() => new Promise((r) => (soltar = r)));
    montar();
    campoNota().focus();
    await guardar();
    campoNota().blur(); // lo que hace el navegador al deshabilitarlo
    await act(async () => soltar(SIN_STOCK));
    expect(document.activeElement).toBe(campoNota());
  });

  it("sin conexión, «Corregir cantidad» solo cierra el aviso: no recarga ni pierde lo cargado", async () => {
    rpc.mockResolvedValueOnce(SIN_STOCK);
    montar();
    await escribirNota("algo");
    await guardar();
    const sinRed = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await clic("Corregir cantidad");
    sinRed.mockRestore();
    expect(refresh).not.toHaveBeenCalled();
    expect(boton("Guardar igual")).toBeUndefined();
    expect(campoNota().value).toBe("algo");
  });
});
