// @vitest-environment jsdom
// Formularios: avisos sin cifras inventadas, el foco después de un "Guardar
// igual" que falla y botones libres ante una excepción. Datos inventados.
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Resp = { data?: unknown; error: { message: string; details?: string; code?: string } | null };
const rpc = vi.fn<() => Promise<Resp>>();
const sinRed = async () => {
  throw new Error("sin red");
};
const llamar = vi.fn<() => Promise<Resp>>();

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
  listarRecetas: async () => ({ data: [] }),
  listarInsumosActivos: async () => ({ data: [] }),
}));
vi.mock("@/lib/lotes", async (original) => ({
  ...(await original<typeof import("@/lib/lotes")>()), crearLote: () => llamar(), registrarPagoLote: () => llamar() }));
vi.mock("@/lib/ferias", async (original) => ({
  ...(await original<typeof import("@/lib/ferias")>()),
  feriaCrear: () => llamar(),
  feriaEditar: () => llamar(),
  feriaCerrarParticipacion: () => llamar(),
}));

import { ClienteForm } from "@/components/cliente-form";
import { CobroForm } from "@/components/cobros/cobro-form";
import { PagoDeudaForm } from "@/components/deudas/pago-deuda-form";
import { FeriaForm } from "@/components/ferias/feria-form";
import { EditarVentaForm } from "@/components/mi/editar-venta-form";
import { DepositarForm } from "@/components/plata/depositar-form";
import { LoteForm } from "@/components/stock/lote-form";
import { PagoLoteForm } from "@/components/stock/pago-lote-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;

beforeEach(() => {
  window.scrollTo = () => {};
  rpc.mockReset();
  llamar.mockReset();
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
const guardar = () => document.querySelector<HTMLButtonElement>("form button[type=submit]")!;
const clic = (destino: () => HTMLButtonElement) => act(async () => destino().click());
async function escribir(selector: string, valor: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const depositar = (
  <DepositarForm personas={[{ id: "p1", nombre: "Ana" }]} montosPorPersona={{ p1: 500000 }} tenedorInicial="p1" />
);
const lote = <LoteForm productos={[{ id: "p1", nombre: "Aceite 500", presentacion_ml: 500 }]} />;
const saldo: Resp = { error: { message: "SALDO_INSUFICIENTE", code: "P0001" } };
const insumo: Resp = {
  data: null,
  error: {
    message: "INSUMO_INSUFICIENTE",
    code: "P0001",
    details: JSON.stringify({ insumo: "Etiqueta", insumo_id: "desconocido", disponible: 3 }),
  },
};

async function llegarAlAviso(formulario: ReactElement) {
  await montar(formulario);
  if (formulario === depositar) await clic(() => boton("Mercado Pago"));
  else await clic(() => document.querySelector<HTMLButtonElement>("button[aria-label^='Sumar una unidad']")!);
  await clic(guardar);
}

describe("aviso sin números en el detalle: no se inventan", () => {
  it("depósito", async () => {
    rpc.mockResolvedValue(saldo);
    await llegarAlAviso(depositar);
    expect(document.body.textContent).toContain("No le alcanza lo que tiene en mano");
    expect(document.body.textContent).not.toContain("Tiene $");
    expect(boton("Guardar igual")).toBeDefined();
  });

  it("pedido con un insumo que no está en el consumo", async () => {
    llamar.mockResolvedValue(insumo);
    await llegarAlAviso(lote);
    expect(document.body.textContent).toContain("No alcanza Etiqueta para este pedido");
    expect(document.body.textContent).not.toContain("Este pedido necesita");
    expect(boton("Guardar igual")).toBeDefined();
  });
});

describe("foco cuando falla 'Guardar igual'", () => {
  it.each([
    ["depósito", depositar, () => rpc, saldo],
    ["pedido", lote, () => llamar, insumo],
  ] as const)("%s: va al botón de guardar", async (_, formulario, mock, aviso) => {
    mock().mockResolvedValueOnce(aviso).mockResolvedValue({ error: { message: "OTRA", code: "XX000" } });
    await llegarAlAviso(formulario);
    boton("Guardar igual").focus();
    await clic(() => boton("Guardar igual"));
    expect(document.activeElement).toBe(guardar());
  });
});

describe("una excepción no deja el formulario trabado", () => {
  const venta = (
    <EditarVentaForm
      ventaId="v1"
      grupoId="g1"
      producto="Aceite"
      cantidad={1}
      medioPago="efectivo"
      precioVentaCentavos={1000}
      fecha="2020-01-05"
      nota={null}
    />
  );
  const casos: [string, ReactElement, () => Promise<void>, string][] = [
    [
      "cliente",
      <ClienteForm key="c" mode="crear" />,
      () => escribir("#cliente-nombre", "Alguien"),
      "No se pudo guardar. Probá de nuevo.",
    ],
    [
      "cobro",
      <CobroForm key="co" comprobanteId="c1" deudaCentavos={1000} volverA="/x" />,
      () => clic(() => boton("Efectivo")),
      "No se pudo registrar el cobro. Probá de nuevo.",
    ],
    [
      "pago de deuda",
      <PagoDeudaForm key="d" deudaId="d1" moneda="ARS" restanteCentavos={1000} dolarCentavos={null} />,
      () => clic(() => boton("Efectivo")),
      "No se pudo registrar el pago. Probá de nuevo.",
    ],
    [
      "pago de pedido",
      <PagoLoteForm key="pl" loteId="l1" pendienteCentavos={1000} conceptos={[]} pagadoSinConceptoCentavos={0} />,
      async () => {
        await escribir("form input[inputmode]", "10");
        await clic(() => boton("Efectivo"));
      },
      "",
    ],
    [
      "feria",
      <FeriaForm key="f" productos={[]} />,
      () => escribir("#feria-nombre", "Feria inventada"),
      "",
    ],
    ["edición de venta", venta, async () => {}, "No se pudo guardar la venta. Probá de nuevo."],
  ];

  it.each(casos)("%s", async (_, formulario, completar, mensaje) => {
    rpc.mockImplementation(sinRed);
    llamar.mockImplementation(sinRed);
    await montar(formulario);
    await completar();
    await clic(guardar);
    expect(rpc.mock.calls.length + llamar.mock.calls.length).toBe(1);
    expect(guardar().disabled).toBe(false);
    const alerta = document.querySelector('[role="alert"]');
    expect(alerta?.textContent).toBeTruthy();
    expect(alerta?.textContent).toContain(mensaje);
  });
});
