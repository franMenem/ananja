// @vitest-environment jsdom
//
// Tablas de Plata: los totales, y que al abrir una fila estén las acciones que
// antes tenía el desplegable. Datos inventados.
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest} {...{ prefetch: undefined }}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/caja/ajuste-caja-acciones", () => ({
  AjusteCajaAcciones: ({ ajusteId }: { ajusteId: string }) => <button>Editar y eliminar ajuste {ajusteId}</button>,
}));
vi.mock("@/components/caja/eliminar-deposito-accion", () => ({
  EliminarDepositoAccion: ({ depositoId }: { depositoId: string }) => <button>Eliminar depósito {depositoId}</button>,
}));
vi.mock("@/components/caja/eliminar-movimiento-accion", () => ({
  EliminarMovimientoAccion: ({ id }: { id: string }) => <button>Eliminar movimiento {id}</button>,
}));
vi.mock("@/components/caja/marcar-saldada-button", () => ({
  MarcarSaldadaButton: () => <button>Marcar saldada sin pago</button>,
}));
vi.mock("@/components/caja/reabrir-deuda-button", () => ({
  ReabrirDeudaButton: () => <button>Volver a deber</button>,
}));
vi.mock("@/components/caja/eliminar-deuda-button", () => ({
  EliminarDeudaButton: () => <button>Eliminar deuda</button>,
}));
vi.mock("@/components/deudas/pagos-deuda-list", () => ({
  PagosDeudaList: () => <p>pagos de la deuda</p>,
}));
const leer = vi.fn();
vi.mock("@/lib/data/plata", () => ({
  leerMovimientosPlata: (...a: unknown[]) => leer(...a),
  itemsGenerales: (filas: unknown[]) => filas,
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

import { ListaMovimientos, type ItemMovimiento } from "@/components/caja/lista-movimientos";
import { DesgloseLotes } from "@/components/plata/desglose-por-lote";
import { MovimientosPaginados } from "@/components/plata/movimientos-paginados";
import { TablaDeudasPendientes, TablaDeudasSaldadas } from "@/components/plata/tablas-deudas";
import type { DeudaConSaldo } from "@/lib/deudas";
import { efectivoSinDuenoCentavos, totalDesglose, totalesPorMoneda } from "@/lib/dominio/plata-tablas";

let montados: { root: Root; nodo: HTMLDivElement }[] = [];
afterEach(() => {
  for (const { root, nodo } of montados) {
    act(() => root.unmount());
    nodo.remove();
  }
  montados = [];
  leer.mockReset();
});

function montar(elemento: ReactNode) {
  const nodo = document.createElement("div");
  document.body.appendChild(nodo);
  const root = createRoot(nodo);
  montados.push({ root, nodo });
  act(() => root.render(elemento));
  return nodo;
}

const boton = (nodo: HTMLElement, texto: string) =>
  [...nodo.querySelectorAll("button")].find((b) => b.textContent?.startsWith(texto));
const abrirTodo = (nodo: HTMLElement) =>
  act(() => nodo.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]').forEach((b) => b.click()));
const limpio = (nodo: HTMLElement) => nodo.textContent!.replace(/\s+/g, " ");

const item = (id: string, extra: Record<string, unknown>): ItemMovimiento =>
  ({
    fila: { key: id, id, fecha: "2026-03-04", titulo: `Movimiento ${id}`, donde: "Banco", ...extra },
    montoCentavos: -5000,
  }) as unknown as ItemMovimiento;

describe("filas de movimientos", () => {
  const items = [
    item("a", { ajuste: { medioPago: "banco", montoCentavos: -5000, nota: "n" } }),
    item("d", { deposito: { medioPago: "banco", montoCentavos: 5000, tenedor: "X" }, comprobanteUrl: "/c" }),
    item("e", { eliminar: "gasto", href: "/gastos/1", detalle: "detalle del gasto" }),
    item("c", { corregirEn: { href: "/pedido/1", texto: "Se corrige desde el pedido" } }),
  ];

  it("cerrada no muestra acciones; al abrirla están todas las de antes", () => {
    const nodo = montar(<ListaMovimientos items={items} vacio="" />);
    expect([...nodo.querySelectorAll("tr[hidden]")]).toHaveLength(4);
    abrirTodo(nodo);
    expect(nodo.querySelectorAll("tr[hidden]")).toHaveLength(0);
    expect(boton(nodo, "Editar y eliminar ajuste a")).toBeTruthy();
    expect(boton(nodo, "Eliminar depósito d")).toBeTruthy();
    expect(nodo.querySelector('a[href="/c"]')?.textContent).toBe("Ver comprobante");
    expect(boton(nodo, "Eliminar movimiento e")).toBeTruthy();
    expect(nodo.querySelector('a[href="/gastos/1"]')?.textContent).toBe("Ver el detalle");
    expect(limpio(nodo)).toContain("detalle del gasto");
    expect(nodo.querySelector('a[href="/pedido/1"]')?.textContent).toBe("Se corrige desde el pedido");
  });

  it("sin filas y sin texto de vacío no dice nada", () => {
    expect(montar(<ListaMovimientos items={[]} vacio="" />).textContent).toBe("");
  });

  it("si 'Ver más' falla avisa y no borra lo cargado", async () => {
    leer.mockResolvedValue({ filas: [], error: "falla" });
    const nodo = montar(<MovimientosPaginados itemsIniciales={items} limiteInicial={4} paso={4} vacio="vacío" />);
    await act(async () => boton(nodo, "Ver más")!.click());
    expect(limpio(nodo)).toContain("No se pudo cargar más");
    expect(limpio(nodo)).toContain("Movimiento a");
  });
});

const deuda = (id: string, extra: Partial<DeudaConSaldo>): DeudaConSaldo =>
  ({
    id,
    descripcion: `Deuda ${id}`,
    fecha: "2026-03-04",
    nota: null,
    moneda: "ARS",
    montoCentavos: 10000,
    pagadoCentavos: 2500,
    restanteCentavos: 7500,
    saldadaEn: null,
    loteId: null,
    pagos: [],
    ...extra,
  }) as unknown as DeudaConSaldo;

describe("tablas de deudas", () => {
  it("un Total por moneda, pesos primero", () => {
    const deudas = [deuda("u", { moneda: "USD" }), deuda("a", {}), deuda("b", {})];
    expect(totalesPorMoneda(deudas)).toEqual([
      { moneda: "ARS", montoCentavos: 20000, pagadoCentavos: 5000, restanteCentavos: 15000 },
      { moneda: "USD", montoCentavos: 10000, pagadoCentavos: 2500, restanteCentavos: 7500 },
    ]);
    const nodo = montar(<TablaDeudasPendientes deudas={deudas} />);
    expect([...nodo.querySelectorAll("tfoot tr")].map((tr) => tr.querySelector("th")!.textContent)).toEqual([
      expect.stringMatching(/^Total(?! USD)/),
      expect.stringMatching(/^Total USD/),
    ]);
  });

  it("pendiente: registrar pago a la vista; al abrir, pagos, saldar y pedido", () => {
    const nodo = montar(<TablaDeudasPendientes deudas={[deuda("a", { loteId: "l1" } as Partial<DeudaConSaldo>)]} />);
    expect(nodo.querySelector('a[href="/plata/deudas/a/pago"]')).toBeTruthy();
    abrirTodo(nodo);
    expect(limpio(nodo)).toContain("pagos de la deuda");
    expect(boton(nodo, "Marcar saldada sin pago")).toBeTruthy();
    expect(limpio(nodo)).toContain("pedido");
  });

  it("saldada: al abrir se puede volver a deber", () => {
    const nodo = montar(
      <TablaDeudasSaldadas deudas={[deuda("s", { saldadaEn: "2026-04-05", pagadoCentavos: 0 })]} />,
    );
    expect(limpio(nodo)).toContain("5 abr");
    abrirTodo(nodo);
    expect(limpio(nodo)).toContain("pagos de la deuda");
    expect(boton(nodo, "Volver a deber")).toBeTruthy();
  });
});

describe("De qué pedido es y lo que no está en manos de nadie", () => {
  it("el Total suma las líneas más otros movimientos", () => {
    const desglose = {
      lineas: [
        { loteId: "l1", fecha: "2026-03-04", pendienteCentavos: 1000 },
        { loteId: "l2", fecha: "2026-03-09", pendienteCentavos: 2000 },
      ],
      otrosMovimientosCentavos: -300,
    } as unknown as Parameters<typeof totalDesglose>[0];
    expect(totalDesglose(desglose)).toBe(2700);
    const nodo = montar(<DesgloseLotes desglose={desglose} />);
    expect(limpio(nodo.querySelector("tfoot")!)).toContain("27,00");
  });

  it("sin desglose avisa", () => {
    const nodo = montar(<DesgloseLotes desglose={null} />);
    expect(limpio(nodo)).toContain("No se pudo calcular de qué pedido es.");
    expect(nodo.querySelector("table")).toBeNull();
  });

  it("efectivo sin dueño solo con las dos lecturas", () => {
    expect(efectivoSinDuenoCentavos(5000, 3000)).toBe(2000);
    expect(efectivoSinDuenoCentavos(null, 3000)).toBeNull();
    expect(efectivoSinDuenoCentavos(5000, null)).toBeNull();
  });
});
