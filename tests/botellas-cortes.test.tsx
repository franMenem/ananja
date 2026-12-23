// @vitest-environment jsdom
// Cortes en lo que no lleva clave (feria) y avisos con varios faltantes en la
// carga unificada. Datos inventados.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { traducirErrorCarga } from "@/lib/dominio/carga-revendedor";

const reabrir = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh }), usePathname: () => "/ferias" }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/ferias", async (original) => ({
  ...(await original<typeof import("@/lib/ferias")>()),
  feriaReabrirParticipacion: () => reabrir(),
}));

import { ParticipanteFeria } from "@/components/ferias/participante-feria";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLTableElement | null = null;
beforeEach(async () => {
  vi.useFakeTimers();
  reabrir.mockReset();
  refresh.mockClear();
  el = document.createElement("table");
  document.body.appendChild(el);
  root = createRoot(el.appendChild(document.createElement("tbody")));
  await act(async () =>
    root!.render(
      <ParticipanteFeria
        feriaId="f1"
        feriaAbierta
        participante={
          {
            feria_id: "f1", vendedor_id: "v1", vendedor_nombre: "Persona", estado: "cerrada", entregadas: 1,
            devueltas: 0, degustadas: 0, degustadas_carga: 0, degustadas_cierre: 0, vendidas: 1, faltan: 0,
            total_vendido_centavos: 100, costo_centavos: 0, efectivo_centavos: 100, mercado_pago_centavos: 0,
            banco_centavos: 0,
          } as never
        }
        productos={[] as never}
        productosActivos={[]}
      />,
    ),
  );
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  vi.useRealTimers();
});

const botones = (texto: string) =>
  Array.from(document.querySelectorAll("button")).filter((b) => b.textContent?.startsWith(texto));

describe("feria sin clave: un corte no queda colgado", () => {
  it("a los 20 s libera la hoja, dice que no se sabe y no se manda dos veces", async () => {
    reabrir.mockReturnValue(new Promise(() => {}));
    await act(async () => botones("Reabrir")[0].click());
    const confirmar = botones("Sí, reabrir")[0];
    await act(async () => {
      confirmar.click();
      confirmar.click();
    });
    expect(reabrir).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(20_000));
    expect(document.body.textContent).toContain("No sabemos si se hizo.");
    expect(confirmar.disabled).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("carga unificada: varios faltantes", () => {
  const textos = { nombres: { p1: "Botella 500 ml", p2: "Botella 250 ml" }, formatFecha: (f: string) => f };
  const detalle = JSON.stringify({
    detalle: JSON.stringify({
      producto_id: "p1",
      disponible: 0,
      faltantes: [
        { tipo: "total", producto_id: "p1", disponible: 0 },
        { tipo: "total", producto_id: "p2", disponible: -2 },
      ],
    }),
  });
  const contexto = {
    items: [
      { producto_id: "p1", cantidad: 3 },
      { producto_id: "p2", cantidad: 1 },
    ],
    productos: [
      { id: "p1", nombre: "Botella 500 ml" },
      { id: "p2", nombre: "Botella 250 ml" },
    ],
    lotes: [],
  };

  it("una línea por cada uno", () => {
    const error = traducirErrorCarga("entrega:STOCK_INSUFICIENTE", detalle, textos, "P0001", contexto);
    expect(error.lineas).toHaveLength(2);
    expect(error.lineas!.join(" ")).toContain("Botella 250 ml");
    expect(error.permiteGuardarIgual).toBe(true);
  });
});
