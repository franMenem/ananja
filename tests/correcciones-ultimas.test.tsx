// @vitest-environment jsdom
// Foco que no se roba, formularios libres ante una excepción, botón bloqueado
// hasta navegar y números que no se inventan. Datos inventados.
import { act, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const llamar = vi.fn<() => Promise<{ data?: unknown; error: { message: string; details?: string; code?: string } | null }>>();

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
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: llamar }) }));
vi.mock("@/lib/material", () => ({ actualizarMaterial: () => llamar(), crearMaterial: () => llamar() }));
vi.mock("@/lib/revendedores", () => ({
  informarPagoRevendedor: () => llamar(),
  registrarVentaRevendedor: () => llamar(),
}));
vi.mock("@/lib/storage", () => ({ ArchivoInvalidoError: class extends Error {}, subirComprobantePagoRevendedor: vi.fn() }));
vi.mock("@/lib/ferias", async (original) => ({
  ...(await original<typeof import("@/lib/ferias")>()), feriaCerrarParticipacion: () => llamar(), feriaCrear: () => llamar() }));

import { ClienteForm } from "@/components/cliente-form";
import { CierreFeriaForm, textosCierreFeriaAdmin } from "@/components/ferias/cierre-feria-form";
import { FeriaForm } from "@/components/ferias/feria-form";
import { MaterialForm } from "@/components/material/material-form";
import { PagoForm } from "@/components/mi/pago-form";
import { VentaForm } from "@/components/mi/venta-form";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  document.body.innerHTML = "";
  llamar.mockReset();
});

async function montar(nodo: ReactElement) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(nodo));
}
const boton = (texto: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(texto))!;
const clic = (destino: () => HTMLButtonElement) => act(async () => destino().click());
const guardar = () => document.querySelector<HTMLButtonElement>("form button[type=submit]")!;
async function escribir(selector: string, valor: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const venta = (
  <VentaForm
    productos={[
      { producto: { id: "p1", nombre: "Aceite 500", presentacion_ml: 500 }, enPoder: 3, tramos: [], precioManualCentavos: null, ultimoPrecioVentaCentavos: 1000 },
    ] as never}
  />
);

describe("foco: si la persona ya se movió no se lo saca", () => {
  it("queda donde lo dejó", async () => {
    let terminar!: () => void;
    function Prueba() {
      const [bloqueado, setBloqueado] = useState(false);
      const recordar = useDevolverFoco(bloqueado);
      terminar = () => setBloqueado(false);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              recordar();
              setBloqueado(true);
            }}
          >
            Guardar
          </button>
          <input />
        </>
      );
    }
    await montar(<Prueba />);
    boton("Guardar").focus();
    await clic(() => boton("Guardar"));
    const otro = document.querySelector("input")!;
    otro.focus();
    await act(async () => terminar());
    expect(document.activeElement).toBe(otro);
  });
});

describe("una excepción no deja el formulario trabado", () => {
  const casos: [string, ReactElement, () => Promise<void>][] = [
    [
      "cierre de feria",
      <CierreFeriaForm
        key="c"
        feriaId="f1"
        vendedorId="v1"
        productos={[{ productoId: "a", nombre: "Aceite", entregadas: 2, yaVendidas: 0, precioCentavos: 1000 }]}
        volverHref="/x"
        textos={textosCierreFeriaAdmin("Persona")}
      />,
      async () => {},
    ],
    ["material", <MaterialForm key="m" />, () => escribir("form input[type=text]", "Un título")],
    [
      "avisar un pago",
      <PagoForm key="p" vendedorId="v1" encargado={null} debeCentavos={1000} pendienteCentavos={0} sugeridoCentavos={1000} />,
      async () => {
        await clic(() => boton("Efectivo") ?? boton("Mercado Pago"));
        const archivo = document.querySelector<HTMLInputElement>("input[type=file]");
        if (archivo) {
          Object.defineProperty(archivo, "files", { value: [new File(["x"], "c.jpg", { type: "image/jpeg" })] });
          await act(async () => void archivo.dispatchEvent(new Event("change", { bubbles: true })));
        }
      },
    ],
    ["venta propia", venta, () => clic(() => boton("Efectivo"))],
  ];

  it.each(casos)("%s", async (_, formulario, completar) => {
    llamar.mockImplementation(async () => {
      throw new Error("sin red");
    });
    await montar(formulario);
    await completar();
    await clic(guardar);
    expect(llamar).toHaveBeenCalledTimes(1);
    expect(guardar().disabled).toBe(false);
    expect(document.querySelector('[role="alert"]')?.textContent).toBeTruthy();
  });
});

describe("después de guardar bien, bloqueado hasta navegar", () => {
  it.each([
    ["cliente", <ClienteForm key="c" mode="crear" />, "#cliente-nombre"],
    ["feria", <FeriaForm key="f" productos={[]} />, "#feria-nombre"],
  ] as const)("%s", async (_, formulario, campo) => {
    llamar.mockResolvedValue({ data: { id: "x1", feria_id: "f1" }, error: null });
    await montar(formulario);
    await escribir(campo, "Nombre inventado");
    await clic(guardar);
    expect(guardar().disabled).toBe(true);
    await clic(guardar);
    expect(llamar).toHaveBeenCalledTimes(1);
  });
});

describe("venta propia sin botellas suficientes", () => {
  it.each([
    ["sin dato no dice cuántas tiene", {}, null],
    ["nunca muestra un negativo", { disponible: -2 }, "Tenés 0."],
  ])("%s", async (_, detalle, esperado) => {
    llamar.mockResolvedValue({
      error: { message: "STOCK_REVENDEDOR_INSUFICIENTE", code: "P0001", details: JSON.stringify(detalle) },
    });
    await montar(venta);
    await clic(() => boton("Efectivo"));
    await clic(guardar);
    const hoja = document.querySelector('[role="dialog"]')!.textContent!;
    expect(hoja).toContain("de un producto.");
    if (esperado) expect(hoja).toContain(esperado);
    else expect(hoja).not.toContain("Tenés 0");
  });
});
