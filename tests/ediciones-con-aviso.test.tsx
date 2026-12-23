// @vitest-environment jsdom
// Ediciones que antes podían quedar mudas: muestran el error, liberan el
// botón, frenan el doble toque y vencen a los 20 s. Datos inventados.
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const signIn = vi.fn();
const reset = vi.fn();
const passwordNueva = vi.fn();
const darDeAlta = vi.fn();
const reenviar = vi.fn();
const cancelar = vi.fn();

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
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/",
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ rpc, auth: { signInWithPassword: signIn, resetPasswordForEmail: reset } }),
}));
vi.mock("@/app/(auth)/cambiar-password/actions", () => ({ guardarPasswordNueva: (...a: unknown[]) => passwordNueva(...a) }));
vi.mock("@/app/(app)/revendedores/invitar/actions", () => ({
  darDeAlta: (...a: unknown[]) => darDeAlta(...a),
  reenviarInvitacion: (...a: unknown[]) => reenviar(...a),
  cancelarInvitacion: (...a: unknown[]) => cancelar(...a),
  cancelarCuentaTemporal: (...a: unknown[]) => cancelar(...a),
  nuevaPasswordTemporal: vi.fn(),
}));

import { LoginForm } from "@/components/auth/login-form";
import { PasswordForm } from "@/components/auth/password-form";
import { ClienteBajaButton } from "@/components/cliente-baja-button";
import { AltaForm } from "@/components/invitaciones/alta-form";
import { InvitacionesPendientes } from "@/components/invitaciones/invitaciones-pendientes";
import { MaterialLista } from "@/components/material/material-lista";
import { CargarPrecioVenta } from "@/components/revendedores/cargar-precio-venta";
import { EncargadoRevendedor } from "@/components/revendedores/encargado-revendedor";
import { PrecioRevendedorRow } from "@/components/revendedores/precio-revendedor-row";
import { InsumoUmbral } from "@/components/stock/insumo-umbral";
import { ProveedorForm } from "@/components/stock/proveedor-form";
import { UmbralEditable } from "@/components/stock/umbral-editable";
import { MENSAJE_SIN_CONEXION } from "@/components/ui/use-confirmacion";
import { MENSAJE_NO_SABEMOS_RECARGA } from "@/lib/dominio/corte";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;
beforeEach(() => {
  for (const m of [rpc, signIn, reset, passwordNueva, darDeAlta, reenviar, cancelar]) m.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

async function montar(nodo: ReactElement) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(nodo));
}
const boton = (texto: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto))!;
const clic = (texto: string) => act(async () => boton(texto).click());
async function escribir(selector: string, valor: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function elegir(valor: string) {
  const select = document.querySelector("select")!;
  await act(async () => {
    select.value = valor;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const alerta = () => document.querySelector('[role="alert"]')?.textContent;

type Caso = { nombre: string; nodo: ReactElement; preparar?: () => Promise<void>; accion: () => HTMLButtonElement };

const CASOS: Caso[] = [
  {
    nombre: "precio de una venta",
    nodo: <CargarPrecioVenta grupoId="g1" persona="vos" />,
    preparar: () => escribir("input", "10"),
    accion: () => boton("Cargar precio"),
  },
  {
    nombre: "encargado",
    nodo: <EncargadoRevendedor vendedorId="v1" revendedorNombre="Persona" encargadoActualId={null} coordinadores={[{ id: "a1", nombre: "Otra" }]} />,
    preparar: async () => {
      await clic("Asignar");
      await elegir("a1");
    },
    accion: () => boton("Sí, confirmar"),
  },
  {
    nombre: "precio revendedor",
    nodo: (
      <PrecioRevendedorRow vendedorId="v1" productoId="p1" productoNombre="Aceite" enPoder={1} valorEnPoderCentavos={null} precioActualCentavos={1000} precioMayoristaCentavos={null} />
    ),
    preparar: () => clic("Editar"),
    accion: () => boton("Ok"),
  },
  {
    nombre: "baja de cliente",
    nodo: <ClienteBajaButton clienteId="c1" nombre="Persona" activo />,
    preparar: () => clic("Dar de baja"),
    accion: () => boton("Sí, dar de baja"),
  },
  {
    nombre: "mínimo de producto",
    nodo: <UmbralEditable productoId="p1" umbralMinimo={3} />,
    preparar: () => clic("3"),
    accion: () => boton("Guardar"),
  },
  {
    nombre: "mínimo de insumo",
    nodo: <InsumoUmbral insumoId="i1" umbralMinimo={3} />,
    preparar: () => clic("3"),
    accion: () => boton("Ok"),
  },
  {
    nombre: "orden del material",
    nodo: (
      <MaterialLista
        materiales={[
          { id: "m1", titulo: "Uno", cuerpo: "", publicado: true, orden: 1 },
          { id: "m2", titulo: "Dos", cuerpo: "", publicado: true, orden: 2 },
        ] as never}
      />
    ),
    accion: () => document.querySelector<HTMLButtonElement>('button[aria-label^="Bajar"]')!,
  },
  {
    nombre: "nombre del proveedor",
    nodo: <ProveedorForm nombreInicial={null} />,
    preparar: () => escribir("#proveedor-nombre", "Inventado"),
    accion: () => boton("Guardar nombre"),
  },
];

describe.each(CASOS)("$nombre", ({ nodo, preparar, accion }) => {
  async function listo() {
    await montar(nodo);
    await preparar?.();
  }

  it.each([
    ["la base rechaza", () => Promise.resolve({ data: null, error: { message: "x", code: "XX000" } })],
    ["se cae la red", () => Promise.reject(new Error("sin red"))],
  ])("%s: muestra el error y libera el botón", async (_, respuesta) => {
    rpc.mockImplementation(respuesta);
    await listo();
    await act(async () => accion().click());
    expect(alerta()).toBeTruthy();
    expect(accion().disabled).toBe(false);
  });

  it("doble toque manda un pedido y a los 20 s se libera con aviso", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    rpc.mockImplementation(() => new Promise(() => {}));
    await listo();
    const b = accion();
    await act(async () => {
      b.click();
      b.click();
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTime(20_000));
    expect(alerta()).toBeTruthy();
    expect(accion().disabled).toBe(false);
  });
});

describe("ingreso", () => {
  async function ingresar(respuesta: unknown) {
    signIn.mockResolvedValue(respuesta);
    await montar(<LoginForm aviso={null} />);
    await escribir("#email", "alguien@ejemplo.test");
    await escribir("#password", "inventada");
    await clic("Ingresar");
  }

  it("credenciales inválidas lo dice", async () => {
    await ingresar({ error: { code: "invalid_credentials", status: 400 } });
    expect(alerta()).toBe("Email o contraseña incorrectos.");
  });

  it("sin conexión no habla de la contraseña", async () => {
    await ingresar({ error: { name: "AuthRetryableFetchError", status: 0 } });
    expect(alerta()).toBe(MENSAJE_SIN_CONEXION);
    expect(boton("Ingresar").disabled).toBe(false);
  });

  it("recuperar sin conexión no dice que salió el mail", async () => {
    reset.mockResolvedValue({ error: { name: "AuthRetryableFetchError", status: 0 } });
    await montar(<LoginForm aviso={null} />);
    await clic("¿Olvidaste");
    await escribir("#email", "alguien@ejemplo.test");
    await clic("Mandarme el link");
    expect(alerta()).toBe(MENSAJE_SIN_CONEXION);
    expect(document.body.textContent).not.toContain("te llega un mail");
  });
});

describe("Server Actions que no contestan", () => {
  const nuncaContesta = () => new Promise(() => {});
  const vencer = () => act(async () => vi.advanceTimersByTimeAsync(20_000));
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));

  it("contraseña: pide recargar y no deja repetir", async () => {
    passwordNueva.mockImplementation(nuncaContesta);
    await montar(<PasswordForm etiqueta="Contraseña nueva" textoBoton="Guardar" destino="/" />);
    await escribir("#password", "inventada-123");
    await escribir("#confirmacion", "inventada-123");
    await clic("Guardar");
    await vencer();
    expect(alerta()).toBe(MENSAJE_NO_SABEMOS_RECARGA);
    expect(boton("Recargar")).toBeDefined();
    expect(boton("Guardar").disabled).toBe(true);
  });

  it("alta de una persona: pide recargar y no deja repetir", async () => {
    darDeAlta.mockImplementation(nuncaContesta);
    await montar(<AltaForm coordinadores={[]} />);
    await act(async () => document.querySelector("form")!.requestSubmit());
    await escribir('input[name="nombre"]', "Persona");
    await escribir('input[name="email"]', "alguien@ejemplo.test");
    await clic("Crear cuenta");
    await vencer();
    expect(alerta()).toContain(MENSAJE_NO_SABEMOS_RECARGA);
    expect(boton("Crear cuenta").disabled).toBe(true);
    expect(darDeAlta).toHaveBeenCalledTimes(1);
  });

  const pendiente = {
    userId: "u1",
    tipo: "mail" as const,
    nombre: "Persona",
    email: "alguien@ejemplo.test",
    rol: "revendedor",
    invitadaEn: "hoy",
    puedeCancelar: true,
  };

  it.each([
    ["Reenviar", reenviar, async () => {}, "Reenviar"],
    ["cancelar", cancelar, () => clic("Cancelar invitación"), "Sí, cancelar"],
  ])("invitación, %s: un solo pedido y pide recargar", async (_, accion, abrir, texto) => {
    accion.mockImplementation(nuncaContesta);
    await montar(<InvitacionesPendientes invitaciones={[pendiente]} />);
    await abrir();
    const b = boton(texto);
    await act(async () => {
      b.click();
      b.click();
    });
    await vencer();
    expect(accion).toHaveBeenCalledTimes(1);
    expect(alerta()).toBe(MENSAJE_NO_SABEMOS_RECARGA);
    expect(boton(texto).disabled).toBe(true);
  });
});
