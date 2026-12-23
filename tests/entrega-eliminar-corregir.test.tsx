// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CorregirEntregaForm, type CorregirEntregaFormProps } from "@/components/revendedores/corregir-entrega-form";
import { EliminarEntregaAccion } from "@/components/revendedores/eliminar-entrega-accion";
import { AjustesFicha } from "@/components/revendedores/ficha/ajustes";
import { fraseMovimientoStock } from "@/components/stock/movimientos/lista-eliminados";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const rpc = vi.fn();
const leerLotes = vi.fn();
vi.mock("@/lib/data/lotes", () => ({ leerLotesConStock: () => leerLotes() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));

let caja: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  rpc.mockReset();
  leerLotes.mockReset();
  router.refresh.mockReset();
  router.push.mockReset();
  caja = document.createElement("div");
  document.body.append(caja);
  root = createRoot(caja);
});
afterEach(() => {
  act(() => root.unmount());
  caja.remove();
});

const boton = (texto: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith(texto)) as HTMLButtonElement;
const tocar = (texto: string) => act(async () => boton(texto).click());

describe("EliminarEntregaAccion", () => {
  const pintar = () =>
    act(() =>
      root.render(
        <EliminarEntregaAccion entregaId="e" tipo="entrega" botellas="3 × Botella 500 ml" fecha="2026-01-05" nombre="Ella" />,
      ),
    );

  it("confirma, no dispara dos veces y al salir bien refresca", async () => {
    let resolver!: (v: unknown) => void;
    rpc.mockReturnValue(new Promise((r) => (resolver = r)));
    pintar();
    await tocar("Eliminar");
    expect(document.body.textContent).toContain("3 × Botella 500 ml del 5 ene");
    await act(async () => {
      boton("Sí, eliminar").click();
      boton("Sí, eliminar").click();
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("eliminar_entrega_revendedor", { p_entrega_id: "e" });
    await act(async () => resolver({ error: null }));
    expect(router.refresh).toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("el rechazo queda dentro de la hoja", async () => {
    rpc.mockResolvedValue({ error: { message: "FERIA_CERRADA", code: "P0001" } });
    pintar();
    await tocar("Eliminar");
    await tocar("Sí, eliminar");
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("La feria está cerrada. Reabrila primero.");
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

describe("CorregirEntregaForm", () => {
  const base: CorregirEntregaFormProps = {
    entregaId: "e",
    fechaOriginal: "2026-10-01",
    hoy: "2026-10-20",
    fichaHref: "/revendedores/r",
    primeraVenta: null,
    productos: [{ id: "p", nombre: "Botella 500 ml" }],
    lotes: [
      { loteId: "L1", productoId: "p", fecha: "2026-09-01", quedan: 5, costoAnanjaCentavos: 10000 },
      { loteId: "L2", productoId: "p", fecha: "2026-09-05", quedan: 9, costoAnanjaCentavos: 20000 },
    ],
    items: [{ id: "a", productoId: "p", loteId: "L1", cantidad: 6, costoCentavos: 10000, vendidas: 0 }],
  };
  const pintar = (over: Partial<CorregirEntregaFormProps> = {}) =>
    act(() => root.render(<CorregirEntregaForm {...base} {...over} />));
  const selects = () => [...caja.querySelectorAll("select")];
  const elegir = (select: HTMLSelectElement, valor: string) =>
    act(() => {
      select.value = valor;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

  const campoCantidad = () => caja.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!;
  /** Una tecla por vez, sobre lo que esté seleccionado o donde haya quedado el cursor. */
  const teclear = async (...teclas: string[]) => {
    const campo = campoCantidad();
    const escribir = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    for (const tecla of teclas) {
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
    return campo;
  };
  const deDiezConTres = () => pintar({ items: [{ ...base.items[0], cantidad: 10, vendidas: 3 }] });

  it("borrar y escribir la cantidad no la cambia por otra", async () => {
    deDiezConTres();
    expect((await teclear("Backspace", "Backspace", "1", "2")).value).toBe("12");
  });

  it("reemplazando todo lo seleccionado queda lo escrito", async () => {
    deDiezConTres();
    campoCantidad().select();
    expect((await teclear("1", "2")).value).toBe("12");
  });

  it("escribir menos de lo vendido avisa y no deja guardar", async () => {
    deDiezConTres();
    expect((await teclear("Backspace", "Backspace", "2")).value).toBe("2");
    expect(caja.textContent).toContain("Ya vendió 3 de esta entrega: no puede quedar en menos.");
    expect(boton("Guardar cambios").disabled).toBe(true);
  });

  it("con ventas bloquea tamaño y pedido, no deja quitar ni guardar por debajo de lo vendido", () => {
    pintar({ items: [{ ...base.items[0], cantidad: 2, vendidas: 2 }] });
    expect(selects().every((s) => s.disabled)).toBe(true);
    expect(caja.textContent).toContain("Ya vendió 2 de este renglón.");
    expect(boton("Quitar renglón")).toBeUndefined();
    act(() => boton("−").click());
    expect(caja.textContent).toContain("Ya vendió 2 de esta entrega: no puede quedar en menos.");
    expect(boton("Guardar cambios").disabled).toBe(true);
  });

  it("al cambiar de pedido muestra el precio nuevo y el resumen, y guarda", async () => {
    rpc.mockResolvedValue({ error: null });
    pintar();
    elegir(selects()[1], "L2");
    expect(caja.textContent).toContain("Le vas a cobrar $ 200");
    expect(caja.textContent).toContain("Vuelven al depósito 6");
    expect(caja.textContent).toContain("Salen del depósito 6");
    await tocar("Guardar cambios");
    await tocar("Sí, guardar");
    expect(rpc).toHaveBeenCalledWith("corregir_entrega_revendedor", expect.objectContaining({ p_entrega_id: "e" }));
    expect(router.push).toHaveBeenCalledWith("/revendedores/r");
  });

  it("si el precio no cambia lo dice sin repetirlo, y ningún precio se parte", () => {
    pintar({ lotes: [base.lotes[0], { ...base.lotes[1], costoAnanjaCentavos: 10000 }] });
    elegir(selects()[1], "L2");
    expect(caja.textContent).toContain("Le vas a cobrar $ 100,00 cada una, igual que antes.");
    expect(caja.textContent).not.toContain("(antes");
    expect([...caja.querySelectorAll("span.whitespace-nowrap")].some((s) => s.textContent === "$ 100,00")).toBe(true);
  });

  it("el campo de fecha no traba una entrega que ya era anterior a 2020", () => {
    const fecha = () => caja.querySelector<HTMLInputElement>('input[type="date"]')!;
    pintar();
    expect(fecha().min).toBe("2020-01-01");
    pintar({ fechaOriginal: "2019-05-05" });
    expect(fecha().min).toBe("");
  });

  describe("si el depósito cambió mientras tanto", () => {
    const DEPOSITO = "El depósito cambió. Tocá Cancelar y mirá los renglones marcados.";
    const items = [
      { id: "a", productoId: "p", loteId: "L1", cantidad: 2, costoCentavos: 10000, vendidas: 0 },
      { id: "b", productoId: "p", loteId: "L2", cantidad: 2, costoCentavos: 20000, vendidas: 0 },
    ];
    const leido = (quedanL1: number, quedanL2: number) => [
      { ...base.lotes[0], quedan: quedanL1 },
      { ...base.lotes[1], quedan: quedanL2 },
    ];
    const rechazo = (message: string) =>
      rpc.mockResolvedValue({ error: { message, code: "P0001", details: JSON.stringify({ disponible: 1 }) } });

    async function subirLosDosYGuardar() {
      pintar({ items });
      for (const n of [1, 2]) {
        const mas = caja.querySelector<HTMLButtonElement>(`button[aria-label="Sumar una unidad del renglón ${n}"]`)!;
        act(() => mas.click());
        act(() => mas.click());
      }
      await tocar("Guardar cambios");
      await tocar("Sí, guardar");
    }
    const alerta = () => document.querySelector('[role="dialog"] [role="alert"]')!.textContent;
    const cantidades = () => [...caja.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]')].map((i) => i.value);

    it.each(["STOCK_LOTE_INSUFICIENTE", "STOCK_INSUFICIENTE"])(
      "%s: relee y marca todos los renglones, sin tocar cantidades ni fecha",
      async (codigo) => {
        rechazo(codigo);
        leerLotes.mockResolvedValue({ data: leido(1, 0), error: null });
        await subirLosDosYGuardar();
        expect(alerta()).toBe(DEPOSITO);
        await tocar("Cancelar");
        expect(caja.textContent).toContain("De ese pedido queda 1 en el depósito.");
        expect(caja.textContent).toContain("De ese pedido quedan 0 en el depósito.");
        expect(boton("Guardar cambios").disabled).toBe(true);
        expect(cantidades()).toEqual(["4", "4"]);
        expect(caja.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe("2026-10-01");
      },
    );

    it("un pedido que ya no viene en la lectura se marca igual", async () => {
      rechazo("STOCK_LOTE_INSUFICIENTE");
      leerLotes.mockResolvedValue({ data: [leido(9, 9)[0]], error: null });
      await subirLosDosYGuardar();
      expect(alerta()).toBe(DEPOSITO);
      await tocar("Cancelar");
      expect(caja.textContent).toContain("De ese pedido quedan 0 en el depósito.");
      expect(selects()[3].value).toBe("L2");
    });

    it("con error en la lectura no usa lo que vino", async () => {
      rechazo("STOCK_LOTE_INSUFICIENTE");
      leerLotes.mockResolvedValue({ data: [], error: "No se pudo cargar el stock del depósito." });
      await subirLosDosYGuardar();
      expect(alerta()).toBe("De ese pedido queda 1 en el depósito.");
      await tocar("Cancelar");
      expect(caja.textContent).not.toContain("quedan 0");
      expect(selects()[1].textContent).toContain("quedan 5");
    });

    it("si la relectura no marca nada queda el texto de siempre", async () => {
      rechazo("STOCK_LOTE_INSUFICIENTE");
      leerLotes.mockResolvedValue({ data: leido(9, 9), error: null });
      await subirLosDosYGuardar();
      expect(alerta()).toBe("De ese pedido queda 1 en el depósito.");
    });

    it("una relectura colgada corta a los 5 s y deja el texto de siempre", async () => {
      vi.useFakeTimers();
      rechazo("STOCK_LOTE_INSUFICIENTE");
      leerLotes.mockReturnValue(new Promise(() => {}));
      await subirLosDosYGuardar();
      await act(async () => vi.advanceTimersByTimeAsync(5_000));
      expect(alerta()).toBe("De ese pedido queda 1 en el depósito.");
      vi.useRealTimers();
    });

    it.each([
      ["cerca del límite, sin tiempo para releer", 19_500, 0],
      ["con poco tiempo, relee lo que entra", 17_000, 1],
    ])("un rechazo %s no pasa por corte", async (_, demora, lecturas) => {
      vi.useFakeTimers();
      rpc.mockImplementation(
        () =>
          new Promise((resolver) =>
            setTimeout(() => resolver({ error: { message: "STOCK_LOTE_INSUFICIENTE", code: "P0001", details: '{"disponible":1}' } }), demora),
          ),
      );
      leerLotes.mockReturnValue(new Promise(() => {}));
      await subirLosDosYGuardar();
      await act(async () => vi.advanceTimersByTimeAsync(20_000));
      expect(alerta()).toBe("De ese pedido queda 1 en el depósito.");
      expect(leerLotes).toHaveBeenCalledTimes(lecturas);
      vi.useRealTimers();
    });

    it("vale lo último que llegó: las props de un refresh pisan lo anterior, y una relectura posterior a ellas", async () => {
      pintar({ items });
      const quedan = () => selects()[1].textContent;
      expect(quedan()).toContain("quedan 5");
      pintar({ items, lotes: leido(3, 9) });
      expect(quedan()).toContain("quedan 3");
      rechazo("STOCK_LOTE_INSUFICIENTE");
      leerLotes.mockResolvedValue({ data: leido(1, 0), error: null });
      await subirLosDosYGuardar();
      await tocar("Cancelar");
      expect(quedan()).toContain("quedan 1");
      pintar({ items, lotes: leido(7, 9) });
      expect(quedan()).toContain("quedan 7");
      expect(cantidades()).toEqual(["4", "4"]);
    });

    it("otro rechazo no relee", async () => {
      rechazo("FERIA_CERRADA");
      await subirLosDosYGuardar();
      expect(leerLotes).not.toHaveBeenCalled();
    });
  });

  it("si la entrega cambió lo dice, ofrece volver a abrirla y los datos quedan", async () => {
    rpc.mockResolvedValue({ error: { message: "ENTREGA_CAMBIO", code: "P0001" } });
    pintar();
    elegir(selects()[1], "L2");
    await tocar("Guardar cambios");
    await tocar("Sí, guardar");
    expect(document.body.textContent).toContain("La entrega cambió mientras la editabas.");
    expect(boton("Volver a abrirla")).toBeDefined();
    expect(selects()[1].value).toBe("L2");
  });
});

describe("plegable de la ficha", () => {
  const html = (entregasBorradas: React.ComponentProps<typeof AjustesFicha>["entregasBorradas"]) =>
    renderToStaticMarkup(
      <AjustesFicha vendedorId="v" nombre="Ella" rol="admin" revende={false} tomaDirecto={false} ventasGanancia={[]} entregasBorradas={entregasBorradas} />,
    );
  it("solo si hay, y avisa si no se pudo leer", () => {
    expect(html([])).not.toContain("Entregas eliminadas");
    expect(html([{ id: "f", titulo: "1 oct · Entrega", detalle: "Eliminada" }])).toContain("Entregas eliminadas o corregidas (1)");
    expect(html(null)).toContain("No se pudieron cargar.");
  });
});

describe("eliminados de stock que eran de una entrega", () => {
  const frase = (tipo: string, existe: boolean | null) =>
    fraseMovimientoStock({ tipo, motivo: "venta", producto: "Botella", entrega: { existe } });
  it("dice qué era, sin afirmar lo que no sabe", () => {
    expect(frase("egreso", false)).toBe("Entrega eliminada · Botella");
    expect(frase("ingreso", false)).toBe("Devolución eliminada · Botella");
    expect(frase("egreso", true)).toBe("Quitado de una entrega · Botella");
    expect(frase("egreso", null)).toBe("De una entrega · Botella");
  });
});
