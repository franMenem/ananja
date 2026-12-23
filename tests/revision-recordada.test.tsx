// @vitest-environment jsdom
// "Volver a editar" en la revisión del pedido no borra lo que el proveedor
// cobró en realidad. Datos inventados.
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Costos = { redondeos?: unknown[] } & Record<string, unknown>;
const fijar = vi.fn<(c: Costos) => Promise<{ error: null }>>(async () => ({ error: null }));
const crear = vi.fn<(args: Record<string, unknown>) => Promise<unknown>>();

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/stock/lotes/l1/costos",
}));
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/components/app/form-header-desktop", () => ({ FormHeaderDesktop: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/vendedor-actual", () => ({
  useVendedorActual: () => ({ vendedor: { id: "v1", nombre: "Persona" }, loading: false }),
}));
vi.mock("@/lib/data/insumos", () => ({
  listarRecetas: async () => ({ data: [] }),
  listarInsumosActivos: async () => ({ data: [] }),
}));
vi.mock("@/lib/lotes", async (original) => ({
  ...(await original<typeof import("@/lib/lotes")>()),
  fijarCostosLote: (_s: unknown, _id: string, c: Costos) => fijar(c),
  crearLote: (_s: unknown, _clave: string, a: Record<string, unknown>) => crear(a),
}));

import { CostosLoteForm } from "@/components/stock/costos-lote-form";
import { LoteForm } from "@/components/stock/lote-form";
import { RevisionPedido } from "@/components/stock/revision-pedido";
import {
  CLAVE_TRANSPORTE,
  calculadosPorClave,
  construirEntradaPedido,
  costosLoteStateVacio,
  revisionAlReabrir,
  type RevisionRecordada,
} from "@/lib/dominio/lotes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CAMBIO = "Cambió la cuenta: volvé a poner lo que te cobraron.";
const ENVASE = "envase:p1";
const ITEMS = [{ productoId: "p1", nombre: "Botella 500 ml", presentacionMl: 500, cantidad: 10 }];
const estado = (precio: string, transportePct = "0") => ({
  ...costosLoteStateVacio(),
  envasePorProducto: { p1: precio },
  transportePct,
});
const entrada = (precio: string, transportePct = "8") =>
  construirEntradaPedido({ state: estado(precio, transportePct), items: ITEMS, recetasEtiqueta: [], etiquetaInsumoIds: [] });

describe("revisionAlReabrir", () => {
  const A = entrada("100");
  const B = entrada("200");
  const memoria = (over: Partial<RevisionRecordada> = {}): RevisionRecordada => ({
    montos: { [ENVASE]: "990", [CLAVE_TRANSPORTE]: "70" },
    abiertos: [ENVASE, CLAVE_TRANSPORTE],
    cerradas: [],
    calculados: calculadosPorClave(A),
    ...over,
  });

  it("lo recordado y vigente manda sobre lo guardado", () => {
    const r = revisionAlReabrir({ entrada: A, montosIniciales: { [ENVASE]: 95000 }, recordada: memoria() });
    expect(r.montos).toEqual({ [ENVASE]: "990", [CLAVE_TRANSPORTE]: "70" });
    expect(r.caidas).toEqual([]);
  });

  it("lo cerrado no revive aunque haya un guardado", () => {
    const r = revisionAlReabrir({
      entrada: A,
      montosIniciales: { [ENVASE]: 95000 },
      recordada: memoria({ montos: {}, abiertos: [], cerradas: [ENVASE] }),
    });
    expect(r).toEqual({ montos: {}, abiertos: [], cerradas: [ENVASE], caidas: [] });
  });

  it("si cambió la cuenta se cae, avisa y vuelve a lo guardado si corresponde", () => {
    const sinGuardado = revisionAlReabrir({ entrada: B, montosIniciales: {}, recordada: memoria() });
    expect(sinGuardado).toMatchObject({ montos: {}, abiertos: [], caidas: [ENVASE, CLAVE_TRANSPORTE] });
    const conGuardado = revisionAlReabrir({ entrada: B, montosIniciales: { [ENVASE]: 95000 }, recordada: memoria() });
    expect(conGuardado.montos).toEqual({ [ENVASE]: "950,00" });
    expect(conGuardado.caidas).toContain(ENVASE);
  });

  it("una clave que ya no existe también se cae, sin avisar: no hay qué volver a poner", () => {
    const r = revisionAlReabrir({ entrada: entrada("100", "0"), montosIniciales: {}, recordada: memoria() });
    expect(Object.keys(r.montos)).not.toContain(CLAVE_TRANSPORTE);
    expect(r.caidas).toEqual([]);
  });

  it("lo caído sigue anotado al volver a abrir, salvo que la clave ya no exista", () => {
    const antes = memoria({ montos: {}, abiertos: [], calculados: calculadosPorClave(B), caidas: [ENVASE, CLAVE_TRANSPORTE] });
    expect(revisionAlReabrir({ entrada: B, montosIniciales: {}, recordada: antes }).caidas).toEqual([ENVASE, CLAVE_TRANSPORTE]);
    const sinTransporte = revisionAlReabrir({ entrada: entrada("200", "0"), montosIniciales: {}, recordada: antes });
    expect(sinTransporte.caidas).toEqual([ENVASE]);
  });

  it("un campo abierto sin monto que se cae no avisa", () => {
    const r = revisionAlReabrir({ entrada: B, montosIniciales: {}, recordada: memoria({ montos: {} }) });
    expect(r).toMatchObject({ abiertos: [], caidas: [] });
  });
});

let root: Root;
let caja: HTMLDivElement;
beforeEach(() => {
  window.scrollTo = () => {};
  fijar.mockClear();
  crear.mockReset();
  caja = document.createElement("div");
  document.body.append(caja);
  root = createRoot(caja);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const montar = (nodo: ReactElement) => act(async () => root.render(nodo));
const boton = (texto: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(texto))!;
const tocar = (texto: string) => act(async () => boton(texto).click());
const real = () => document.querySelector<HTMLInputElement>('input[aria-label="Monto real"]');
const escribir = (input: HTMLInputElement, valor: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const precio = (valor: string) => escribir(document.querySelector<HTMLInputElement>("#precio-envase-p1")!, valor);
const revisar = () => act(async () => document.querySelector<HTMLButtonElement>("form button[type=submit]")!.click());
const volver = () => tocar("Volver a editar");
const avisa = () => caja.textContent!.includes(CAMBIO);

describe("edición de costos: idas y vueltas", () => {
  // Envase a $100 × 10 = $1.000 calculado; lo guardado, $950.
  const formulario = (
    <CostosLoteForm
      loteId="l1"
      titulo="Pedido"
      items={ITEMS}
      recetasEtiqueta={[]}
      etiquetas={[]}
      valorInicial={estado("100")}
      aPagarGuardado={{ [ENVASE]: 95000 }}
    />
  );
  async function abrir() {
    await montar(formulario);
    expect(document.querySelector("#precio-envase-p1")).not.toBeNull();
    await revisar();
  }
  const mandado = async () => {
    await tocar("Confirmar");
    return fijar.mock.calls.at(-1)![0].redondeos ?? [];
  };

  it("lo escrito sobrevive varias vueltas y manda sobre lo guardado", async () => {
    await abrir();
    expect(real()!.value).toBe("950,00");
    await escribir(real()!, "990");
    for (let i = 0; i < 3; i++) {
      await volver();
      await revisar();
      expect(real()!.value).toBe("990");
      expect(avisa()).toBe(false);
    }
    expect(await mandado()).toEqual([expect.objectContaining({ monto_centavos: 99000 })]);
  });

  it("cerrado con «Usar el calculado» no revive, tampoco si la cuenta va y vuelve", async () => {
    await abrir();
    await tocar("Usar el calculado");
    await volver();
    await revisar();
    expect(real()).toBeNull();
    await volver();
    await precio("200");
    await revisar();
    expect(real()).toBeNull();
    await volver();
    await precio("100");
    await revisar();
    expect(real()).toBeNull();
    expect(avisa()).toBe(false);
    expect(await mandado()).toEqual([]);
  });

  it("cerrado, vuelto a abrir sin escribir: sigue sin revivir", async () => {
    await abrir();
    await tocar("Usar el calculado");
    await tocar("me cobró otro número");
    await volver();
    await revisar();
    expect(real()!.value).toBe("1.000,00");
    expect(await mandado()).toEqual([]);
  });

  it("si cambia la cuenta se cae y avisa; al volver a la original aplica lo guardado", async () => {
    await abrir();
    await escribir(real()!, "990");
    await volver();
    await precio("200");
    await revisar();
    expect(avisa()).toBe(true);
    expect(real()).toBeNull();
    await volver();
    await precio("100");
    await revisar();
    expect(real()!.value).toBe("950,00");
    expect(await mandado()).toEqual([expect.objectContaining({ monto_centavos: 95000 })]);
  });

  it("escribir después de cerrar vuelve a recordar lo escrito", async () => {
    await abrir();
    await tocar("Usar el calculado");
    await tocar("me cobró otro número");
    await escribir(real()!, "980");
    await volver();
    await revisar();
    expect(real()!.value).toBe("980");
    // Ya no está cerrado: si la cuenta va y vuelve, aplica lo guardado.
    await volver();
    await precio("200");
    await revisar();
    await volver();
    await precio("100");
    await revisar();
    expect(real()!.value).toBe("950,00");
  });
});

describe("pedido nuevo", () => {
  const formulario = <LoteForm productos={[{ id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 }]} />;
  async function hastaLaRevision() {
    await montar(formulario);
    await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label^="Sumar"]')!.click());
    await precio("100");
    await revisar();
    await tocar("me cobró otro número");
    await escribir(real()!, "90");
  }

  it("volver a editar conserva el monto real, sin contarlo como edición", async () => {
    await hastaLaRevision();
    await volver();
    await revisar();
    expect(real()!.value).toBe("90");
    expect(avisa()).toBe(false);
  });

  it("si cambia la cantidad se cae y avisa", async () => {
    await hastaLaRevision();
    await volver();
    await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label^="Sumar"]')!.click());
    await revisar();
    expect(real()).toBeNull();
    expect(avisa()).toBe(true);
  });

  it("«Revisar cantidades» del aviso de insumo tampoco lo borra", async () => {
    crear.mockResolvedValue({
      data: null,
      error: { message: "INSUMO_INSUFICIENTE", code: "P0001", details: "{}" },
    });
    await hastaLaRevision();
    await tocar("Confirmar");
    await tocar("Revisar cantidades");
    await revisar();
    expect(real()!.value).toBe("90");
  });
});

describe("RevisionPedido", () => {
  it("devolver lo recordado no cuenta como editar", async () => {
    const onEditar = vi.fn();
    const A = entrada("100");
    await montar(
      <RevisionPedido
        entrada={A}
        etiquetaNombres={{}}
        saving={false}
        error={null}
        recordada={{ montos: { [ENVASE]: "990" }, abiertos: [ENVASE], cerradas: [], calculados: calculadosPorClave(A) }}
        onEditar={onEditar}
        onVolver={() => {}}
        onConfirmar={() => {}}
      />,
    );
    expect(real()!.value).toBe("990");
    expect(onEditar).not.toHaveBeenCalled();
  });

  /** Abre la revisión de B con un envase (y transporte) escritos sobre A. */
  async function reabrirConCaidas(recordada: RevisionRecordada) {
    const onVolver = vi.fn<(r: RevisionRecordada) => void>();
    await montar(
      <RevisionPedido
        key={String(Math.random())}
        entrada={entrada("200")}
        etiquetaNombres={{}}
        saving={false}
        error={null}
        recordada={recordada}
        onVolver={onVolver}
        onConfirmar={() => {}}
      />,
    );
    return onVolver;
  }
  const avisa = () => caja.textContent!.includes("Cambió la cuenta");
  const volver = async (onVolver: ReturnType<typeof vi.fn<(r: RevisionRecordada) => void>>) => {
    await act(async () => [...caja.querySelectorAll("button")].find((b) => b.textContent!.includes("Volver"))!.click());
    return onVolver.mock.lastCall![0];
  };
  const deA = (): RevisionRecordada => ({
    montos: { [ENVASE]: "990" },
    abiertos: [ENVASE],
    cerradas: [],
    calculados: calculadosPorClave(entrada("100")),
  });

  it("el aviso de que cambió la cuenta vuelve si no se repuso el monto", async () => {
    const onVolver = await reabrirConCaidas(deA());
    expect(avisa()).toBe(true);
    await reabrirConCaidas(await volver(onVolver));
    expect(avisa()).toBe(true);
  });

  it("escribir un monto lo saca, también al volver a abrir", async () => {
    const recordada = { ...deA(), montos: {}, calculados: calculadosPorClave(entrada("200")), caidas: [ENVASE] };
    const onVolver = await reabrirConCaidas({ ...recordada, abiertos: [ENVASE] });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(real()!, "777");
      real()!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(avisa()).toBe(false);
    await reabrirConCaidas(await volver(onVolver));
    expect(avisa()).toBe(false);
  });

  it("«Usar el calculado» también lo saca", async () => {
    await reabrirConCaidas({ ...deA(), montos: {}, calculados: calculadosPorClave(entrada("200")), caidas: [ENVASE] });
    expect(avisa()).toBe(true);
    await act(async () =>
      [...caja.querySelectorAll("button")].find((b) => b.textContent!.includes("Usar el calculado"))!.click(),
    );
    expect(avisa()).toBe(false);
  });
});
