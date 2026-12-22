// @vitest-environment jsdom
// "Cargar movimiento": el permiso para dejar el stock en negativo vale solo para
// la llamada de «Guardar igual»; no queda prendido. Datos inventados.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

type Pedido = { p_entrega: { permitir_negativo?: boolean } };
const registrar = vi.fn<(s: unknown, a: { pedido: Pedido }) => Promise<{ error: unknown }>>();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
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
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/revendedores", () => ({
  registrarCargaRevendedor: (s: unknown, a: { pedido: Pedido }) => registrar(s, a),
  buscarCargasParecidas: async () => [],
}));

import { CargaForm } from "@/components/revendedores/carga-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
});

const boton = (texto: string) =>
  Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes(texto))!;
const clic = (texto: string) => act(async () => boton(texto).click());

async function montar() {
  window.scrollTo = () => {};
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () =>
    root!.render(
      <CargaForm
        vendedorId="v1"
        vendedorNombre="Persona Inventada"
        seccionInicial="entrega"
        conSeccion
        encargadoNombre={null}
        deudaCentavos={0}
        pagosPendientes={[]}
        productos={[{ id: "p1", nombre: "Botella 500 ml" }]}
        lotes={[
          {
            loteId: "l1",
            productoId: "p1",
            fecha: "2020-01-05",
            quedan: 8,
            costoUnitarioCentavos: 100,
            precioMinoristaSugeridoCentavos: 300,
            costoAnanjaCentavos: 200,
          },
        ]}
        items={[]}
        ventas={[]}
        preciosManuales={{}}
        fechaLotePorId={{ l1: "2020-01-05" }}
        hoy="2020-03-01"
      />,
    ),
  );
  await act(async () => el!.querySelector<HTMLButtonElement>('button[aria-label^="Sumar una"]')!.click());
  await clic("Revisar antes de guardar");
  await clic("Confirmar y guardar");
}

const FALTA_STOCK = {
  error: {
    message: "entrega:STOCK_INSUFICIENTE",
    code: "P0001",
    details: JSON.stringify({ detalle: JSON.stringify({ producto_id: "p1", disponible: 0 }) }),
  },
};

describe("carga: después de una falla se guarda sin permiso", () => {
  it("aviso → Guardar igual → corte → Confirmar y guardar", async () => {
    registrar
      .mockReset()
      .mockResolvedValueOnce(FALTA_STOCK)
      .mockRejectedValueOnce(new Error("sin red"))
      .mockResolvedValue({ error: null });
    await montar();
    await clic("Guardar igual");
    await clic("Confirmar y guardar");
    expect(registrar.mock.calls.map((c) => c[1].pedido.p_entrega.permitir_negativo)).toEqual([false, true, false]);
  });

  it("'Guardar igual' que falla: el error sale una vez y el foco vuelve a confirmar", async () => {
    registrar
      .mockReset()
      .mockResolvedValueOnce(FALTA_STOCK)
      .mockResolvedValue({ error: { message: "algo_nuevo", code: "XX000" } });
    await montar();
    boton("Guardar igual").focus();
    await clic("Guardar igual");
    const alertas = [...document.querySelectorAll('[role="alert"]')].filter((a) =>
      a.textContent?.includes("No se pudo guardar. Probá de nuevo."),
    );
    expect(alertas).toHaveLength(1);
    expect(document.activeElement).toBe(boton("Confirmar y guardar"));
  });
});
