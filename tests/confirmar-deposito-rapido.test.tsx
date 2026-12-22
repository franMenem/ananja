// @vitest-environment jsdom
// Cerrar con Escape en el paso "Rechazar" deja la hoja en el primer paso.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

import { ConfirmarDepositoRapido } from "@/components/tareas/confirmar-deposito-rapido";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const boton = (texto: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith(texto)) as HTMLButtonElement;
const tocar = (texto: string) => act(async () => boton(texto).click());

it("reabrir después de Escape arranca en 'Llegó / Rechazar'", async () => {
  const contenedor = document.body.appendChild(document.createElement("div"));
  const raiz = createRoot(contenedor);
  await act(async () =>
    raiz.render(
      <ConfirmarDepositoRapido
        depositoInformadoId="d1"
        montoCentavos={1_000}
        medioPago="banco"
        tenedorNombre="Persona de prueba"
        comprobanteUrl={null}
        tieneComprobante={false}
      />,
    ),
  );

  await tocar("Confirmar");
  await tocar("Rechazar");
  expect(document.querySelector("textarea")).not.toBeNull();

  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(document.querySelector('[role="dialog"]')).toBeNull();

  await tocar("Confirmar");
  expect(document.querySelector("textarea")).toBeNull();
  expect(boton("Llegó")).toBeDefined();
  act(() => raiz.unmount());
});
