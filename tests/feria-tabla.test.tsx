// @vitest-environment jsdom
// Totales de las tablas de feria y el aviso de la hoja "Sumar participante". Datos inventados.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => "/ferias" }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

import { DetalleFeria } from "@/components/ferias/detalle-feria";
import { declaradoCentavos, sumaONull, totalesProductosFeria, totalesTablaFeria } from "@/lib/dominio/feria-tabla";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fila = { entregadas: 4, vendidas: 2, devueltas: 1, degustadas: 0, faltan: 1, total_vendido_centavos: 500 };

describe("totales de feria", () => {
  it("un dato desconocido deja ese total desconocido, no en 0", () => {
    expect(sumaONull([])).toBe(0);
    expect(sumaONull([1, null])).toBeNull();
    const t = totalesTablaFeria([fila, { ...fila, vendidas: null }]);
    expect(t.entregadas).toBe(8);
    expect(t.vendidas).toBeNull();
    expect(declaradoCentavos({ efectivo_centavos: 1, mercado_pago_centavos: null, banco_centavos: 2 })).toBeNull();
  });

  it("suma los productos de mi feria", () => {
    const p = { entregadas: 3, vendidas: 1, devueltas: 1, degustadasCarga: 2, degustadasCierre: 1 };
    expect(totalesProductosFeria([p, p])).toEqual({
      entregadas: 6,
      vendidas: 2,
      devueltas: 2,
      degustadasCarga: 4,
      degustadasCierre: 2,
    });
  });
});

describe("Sumar participante sin la lista de revendedoras", () => {
  it("avisa dentro de la hoja y no dice que no hay más", async () => {
    const contenedor = document.body.appendChild(document.createElement("div"));
    const root = createRoot(contenedor);
    act(() =>
      root.render(
        createElement(DetalleFeria, {
          feria: { id: "f1", admin_id: null, created_at: "", nota: null, lugar: null, nombre: "Feria X", estado: "abierta", fecha: "2026-11-01" },
          participantes: [],
          productosPorPersona: {},
          cuentas: null,
          revendedoras: null,
        }),
      ),
    );
    const sumar = [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("+ Sumar"))!;
    await act(async () => sumar.click());
    const hoja = document.querySelector('[role="dialog"]')!;
    expect(hoja.querySelector('[role="alert"]')?.textContent).toContain("No se pudo cargar la lista de revendedoras.");
    expect(hoja.textContent).not.toContain("No hay más revendedoras");
    act(() => root.unmount());
    contenedor.remove();
  });
});
