// @vitest-environment jsdom
//
// Snapshot-diff de la tanda 4 (extracción de useAccionRapidaMonto): captura el HTML real de
// DepositarRapido (montado con react-dom/client + act(), y con la hoja
// abierta — click en el botón disparador) ANTES de moverlo a
// useAccionRapidaMonto. `npm test` lo corre con `toMatchSnapshot()`: la
// primera corrida escribe tests/__snapshots__/…, las siguientes comparan
// contra ese archivo — si el HTML cambia un solo carácter, el test falla y
// hay que revisar el diff a conciencia (nunca actualizar el snapshot a
// ciegas, ver instrucciones de la tanda).
//
// No se prueba el estado "excede" (dispara un RPC real vía Supabase, fuera
// de alcance para este snapshot estructural). DepositarRapido muestra la
// fecha ya formateada ("Fecha: 16/09/2026.", vía `formatFecha(hoyISO())`) —
// se fija el reloj del sistema a esa fecha (huso Argentina, UTC-3) para que
// el snapshot sea determinista.
//
// PagarDiferenciaRapido se borró junto con `lib/diferencia-encargado.ts`
// (rama sin-diferencia-encargado) — su caso y el `replaceAll(hoyISO(), …)`
// que solo él necesitaba se sacaron con él.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const rpc = vi.fn(async () => ({ error: null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));

import { DepositarRapido } from "@/components/tareas/depositar-rapido";

let mounted: { root: Root; container: HTMLDivElement }[] = [];

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-16T12:00:00-03:00"));
});

afterAll(() => {
  vi.useRealTimers();
});

afterEach(() => {
  for (const { root, container } of mounted) {
    act(() => root.unmount());
    container.remove();
  }
  mounted = [];
});

function montarYAbrir(node: React.ReactElement): string {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  const boton = container.querySelector("button");
  if (!boton) throw new Error("No se encontró el botón disparador");
  act(() => {
    boton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  mounted.push({ root, container });
  // La hoja se dibuja con un portal en `body`: se suma al HTML del contenedor.
  return container.innerHTML + (document.querySelector('[role="dialog"]')?.outerHTML ?? "");
}

describe("DepositarRapido / PagarDiferenciaRapido — snapshot antes de useAccionRapidaMonto", () => {
  it("DepositarRapido (mi propia plata) — hoja abierta", () => {
    const html = montarYAbrir(
      <DepositarRapido tenedorId="tenedor-1" montoCentavos={150000} medioInicial="mercado_pago" />,
    );
    expect(html).toMatchSnapshot();
  });

  it("DepositarRapido (plata de otro admin) — hoja abierta", () => {
    const html = montarYAbrir(
      <DepositarRapido
        tenedorId="tenedor-2"
        montoCentavos={50000}
        tenedorNombre="Marcela"
        medioInicial="banco"
      />,
    );
    expect(html).toMatchSnapshot();
  });
});

describe("DepositarRapido sin poder leer la cuenta del efectivo", () => {
  it("no marca ninguna, avisa y no guarda hasta elegir", () => {
    montarYAbrir(<DepositarRapido tenedorId="tenedor-3" montoCentavos={150000} medioInicial={null} />);
    const hoja = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(hoja.textContent).toContain("No pudimos leer la cuenta del efectivo. Elegí dónde la pasaste.");
    expect(hoja.querySelectorAll('[aria-pressed="false"]')).toHaveLength(2);
    expect(hoja.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);

    const guardar = [...hoja.querySelectorAll("button")].find((b) => b.textContent?.includes("Guardar depósito"))!;
    act(() => {
      guardar.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(hoja.textContent).toContain("Elegí Mercado Pago o Banco.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("con la cuenta leída no hay aviso", () => {
    montarYAbrir(<DepositarRapido tenedorId="tenedor-4" montoCentavos={150000} medioInicial="banco" />);
    expect(document.querySelector('[role="dialog"]')!.textContent).not.toContain("No pudimos leer");
  });
});
