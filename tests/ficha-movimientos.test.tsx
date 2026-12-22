// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoQuePasoFicha, type LoQuePasoProps } from "@/components/revendedores/ficha/lo-que-paso";
import { IrAPrecioPendiente } from "@/components/revendedores/ir-a-precio-pendiente";
import type { MovimientoEntrega, MovimientoVenta } from "@/lib/dominio/movimientos-revendedor";
import type { MovimientoPago } from "@/lib/dominio/pagos-revendedor";
import type { ItemLineaDeTiempo } from "@/lib/dominio/personas";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/components/mi/eliminar-venta-button", () => ({ EliminarVentaButton: () => <button>Borrar venta</button> }));
vi.mock("@/components/caja/eliminar-movimiento-accion", () => ({
  EliminarMovimientoAccion: () => <button>Eliminar</button>,
}));
vi.mock("@/components/revendedores/cargar-precio-venta", () => ({
  CargarPrecioVenta: () => <input aria-label="Precio" />,
}));

const venta = (n: number, precio: number | null = 1000): ItemLineaDeTiempo => ({
  clase: "movimiento",
  movimiento: {
    tipo: "venta",
    id: `v${n}`,
    grupoId: `g${n}`,
    productoId: "p",
    cantidad: 2,
    precioVentaCentavos: precio,
    medioPago: null,
    fecha: "2026-03-01",
    createdAt: "2026-03-01T00:00:00Z",
    primeroDelGrupo: true,
    cargadaPorAdmin: true,
    lotes: [{ loteId: "L1", cantidad: 2 }],
  } as unknown as MovimientoVenta,
});

const entrega: ItemLineaDeTiempo = {
  clase: "movimiento",
  movimiento: {
    tipo: "entrega",
    automatica: false,
    id: "e1",
    fecha: "2026-03-02",
    createdAt: "2026-03-02",
    items: [
      { productoId: "p", cantidad: 6, loteId: "L1", loteFecha: "2026-01-10", costoCentavos: 500, costoLoteCentavos: 300 },
    ],
  } as unknown as MovimientoEntrega,
};

const pago = (over: Partial<MovimientoPago> = {}): ItemLineaDeTiempo => ({
  clase: "pago",
  pago: {
    id: "pg",
    origen: "pago",
    montoCentavos: 5000,
    medioPago: "banco",
    fecha: "2026-03-03",
    estado: "rechazado",
    motivoRechazo: "no llegó",
    rendicionId: null,
    destino: { tipo: "cuenta" },
    destinoTexto: "Cuenta de prueba",
    ...over,
  },
});

const base: LoQuePasoProps = {
  vendedorId: "r",
  gruposConRendicion: [],
  items: [],
  productos: [{ id: "p", nombre: "Botella 500 ml", etiqueta: "500 ml" }],
  fechaPorLote: new Map([["L1", "2026-01-10"]]),
  primerGrupoSinPrecio: null,
  eliminarRendicion: {},
  tiene: new Map([["p", 4]]),
  anioActual: "2026",
};

let caja: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  caja = document.createElement("div");
  document.body.append(caja);
  root = createRoot(caja);
});
afterEach(() => {
  act(() => root.unmount());
  caja.remove();
});

const pintar = (over: Partial<LoQuePasoProps>, extra: React.ReactNode = null) =>
  act(() =>
    root.render(
      <>
        {extra}
        <LoQuePasoFicha {...base} {...over} />
      </>,
    ),
  );
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.startsWith(texto))!;
const visibles = () => [...caja.querySelectorAll("tbody tr:not([hidden])")];

describe("LoQuePasoFicha", () => {
  it("filas, detalles y acciones de cada tipo", () => {
    pintar({ items: [pago(), entrega, venta(1)] });
    const texto = caja.textContent!;
    for (const t of [
      "Pagó",
      "Se lo pagó a:",
      "Motivo: no llegó",
      "Ver pago",
      "Entrega",
      "+6",
      "le cobrás",
      "costo Ananja",
      "Vendió",
      "Cargada por un admin",
      "Editar",
      "Borrar venta",
      "Hoy",
      "Tiene",
    ]) {
      expect(texto).toContain(t);
    }
    // Los detalles arrancan cerrados y "Detalle" los abre.
    expect(visibles()).toHaveLength(3);
    const detalle = boton("Detalle");
    act(() => detalle.click());
    expect(detalle.getAttribute("aria-expanded")).toBe("true");
    expect(visibles()).toHaveLength(4);
  });

  it("las acciones están en su columna (ancho) y en la fila abierta (angosto), una oculta por ancho", () => {
    pintar({ items: [venta(1)] });
    const botones = [...caja.querySelectorAll("button")].filter((b) => b.textContent === "Borrar venta");
    expect(botones).toHaveLength(2);
    expect(botones[0].closest("td")!.className).toContain("hidden @3xl:table-cell");
    expect(botones[1].closest("div")!.className).toContain("@3xl:hidden");
  });

  it("en angosto, los tamaños van en la fila abierta y en el pie debajo de 'Tiene'", () => {
    pintar({ items: [entrega] });
    expect(caja.querySelector("tbody tr:nth-child(2)")!.textContent).toContain("500 ml +6");
    expect(caja.querySelector("tfoot")!.textContent).toContain("500 ml: 4");
  });

  it("un pago registrado que no se puede eliminar dice por qué", () => {
    pintar({
      items: [pago({ origen: "rendicion", rendicionId: "x", estado: "confirmado" })],
      eliminarRendicion: { x: { puede: false, motivo: "Se corrige desde la venta" } },
    });
    expect(caja.textContent).toContain("Se corrige desde la venta");
    expect(boton("Eliminar")).toBeUndefined();
  });

  it("muestra 10 y 'Ver todo (N más)' trae el resto", () => {
    pintar({ items: Array.from({ length: 13 }, (_, i) => venta(i)) });
    expect(visibles()).toHaveLength(10);
    act(() => boton("Ver todo (3 más)").click());
    expect(visibles()).toHaveLength(13);
  });

  it("'Cargar precios' muestra una venta de la posición 15 y le da el foco en el mismo click", () => {
    const items = Array.from({ length: 16 }, (_, i) => venta(i, i === 14 ? null : 1000));
    pintar({ items, primerGrupoSinPrecio: "g14" }, <IrAPrecioPendiente destinoId="sin-precio">Cargar precios</IrAPrecioPendiente>);
    const destino = document.getElementById("sin-precio")!;
    expect(destino.hidden).toBe(true);
    act(() => boton("Cargar precios").click());
    expect(destino.hidden).toBe(false);
    expect(document.activeElement).toBe(destino.querySelector("input"));
  });

  it("sin movimientos, y sin decirlo si faltó una lectura", () => {
    pintar({});
    expect(caja.textContent).toContain("Todavía no hay movimientos.");
    pintar({ incompleto: true });
    expect(caja.textContent).not.toContain("Todavía no hay movimientos.");
    expect(caja.querySelector('[role="alert"]')!.textContent).toContain("No se pudieron cargar todos");
  });

  it("sin los productos de las entregas no muestra cantidades", () => {
    pintar({ items: [entrega], itemsIlegibles: true, tiene: null });
    expect(caja.textContent).not.toContain("+6");
    expect(caja.querySelector("tfoot")!.textContent).toContain("—");
  });
});

describe("LoQuePasoFicha: corregir y eliminar entregas", () => {
  const de = (over: Record<string, unknown>, item: Record<string, unknown> = {}): ItemLineaDeTiempo => ({
    clase: "movimiento",
    movimiento: {
      ...(entrega.clase === "movimiento" ? entrega.movimiento : {}),
      items: [{ productoId: "p", cantidad: 6, loteId: "L1", loteFecha: null, costoCentavos: null, costoLoteCentavos: null, id: "i1", vendidas: 0, vendidasEnFeria: 0, ...item }],
      ...over,
    } as MovimientoEntrega,
  });
  const corregir = () => caja.querySelector('a[href="/revendedores/r/entregas/e1/corregir"]');

  it("entrega manual sin ventas: Corregir y Eliminar", () => {
    pintar({ items: [de({})] });
    expect(corregir()).not.toBeNull();
    expect(boton("Eliminar")).toBeDefined();
  });
  it("con ventas: solo Corregir, y dice cuántas", () => {
    pintar({ items: [de({}, { vendidas: 2 })] });
    expect(corregir()).not.toBeNull();
    expect(boton("Eliminar")).toBeUndefined();
    expect(caja.textContent).toContain("Ya se vendieron 2: para eliminarla, borrá primero esas ventas.");
  });
  it("vendida en el cierre de una feria", () => {
    pintar({ items: [de({}, { vendidas: 2, vendidasEnFeria: 1 })] });
    expect(caja.textContent).toContain("Parte se vendió en el cierre de una feria");
  });
  it("devolución manual: solo Eliminar", () => {
    pintar({ items: [de({ tipo: "devolucion" })] });
    expect(corregir()).toBeNull();
    expect(boton("Eliminar")).toBeDefined();
  });
  it("automática: nada, y dice por qué", () => {
    pintar({ items: [de({ automatica: true })] });
    expect(corregir()).toBeNull();
    expect(boton("Eliminar")).toBeUndefined();
    expect(caja.textContent).toContain("Se anotó sola con una venta.");
  });
  it.each([
    ["sin ventas leídas", { items: [de({}, { vendidas: undefined })] }],
    ["sin los productos leídos", { items: [de({})], itemsIlegibles: true }],
  ])("%s no ofrece nada", (_n, props) => {
    pintar(props);
    expect(corregir()).toBeNull();
    expect(boton("Eliminar")).toBeUndefined();
    expect(caja.textContent).toContain("No se pudo comprobar si se puede cambiar.");
  });
});
