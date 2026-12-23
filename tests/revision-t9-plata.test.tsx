// @vitest-environment jsdom
// Correcciones de la revisión: Enter en categoría nueva, mensajes de ingreso,
// hojas que no recargan tras un corte, ocupado que no se traba, ediciones cortadas y
// el detalle de un gasto. Datos inventados.
import { readdirSync, readFileSync } from "node:fs";

import { act, createElement, Suspense, startTransition, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Resp = { data?: unknown; error: { message: string; code?: string; status?: number } | null };
const CORTE: Resp = { data: null, error: { message: "TypeError: Failed to fetch", code: "" } };
const OK: Resp = { data: { id: "x" }, error: null };

const rpc = vi.fn<(nombre: string, args?: unknown) => Promise<Resp>>();
const ingresar = vi.fn<() => Promise<Resp>>();
const push = vi.fn();
const refresh = vi.fn();
const leerGasto = vi.fn();
const darDeAlta = vi.fn();
const cancelarInvitacion = vi.fn();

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
  useRouter: () => ({ push, refresh, replace: push }),
  usePathname: () => "/",
}));
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/components/app/form-header-desktop", () => ({ FormHeaderDesktop: () => null }));
vi.mock("@/components/app/form-page", () => ({ FormPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ rpc, auth: { signInWithPassword: ingresar } }),
}));
vi.mock("@/lib/vendedor-actual", () => ({
  useVendedorActual: () => ({ vendedor: { id: "v1", nombre: "Persona", rol: "admin" }, loading: false }),
}));
vi.mock("@/lib/data/gastos", () => ({
  listarCategoriasActivas: async () => ({ data: [{ id: "cat1", nombre: "Varios" }], error: null }),
  obtenerCategoria: async () => null,
  obtenerGasto: () => leerGasto(),
  listarFacturasDeGastos: async () => ({ data: [], error: null }),
}));
vi.mock("@/lib/storage", () => ({
  ArchivoInvalidoError: class extends Error {},
  getSignedUrl: async () => "https://x.test/f.png",
  getSignedUrls: async () => ({}),
  subirComprobantePagoRevendedor: vi.fn(),
}));
vi.mock("@/app/(app)/revendedores/invitar/actions", () => ({
  darDeAlta: (...a: unknown[]) => darDeAlta(...a),
  nuevaPasswordTemporal: vi.fn(),
  reenviarInvitacion: vi.fn(),
  cancelarInvitacion: () => cancelarInvitacion(),
  cancelarCuentaTemporal: () => cancelarInvitacion(),
}));

import GastoDetallePage from "@/app/(app)/gastos/[id]/page";
import { LoginForm } from "@/components/auth/login-form";
import { ClienteBajaButton } from "@/components/cliente-baja-button";
import { ClienteForm } from "@/components/cliente-form";
import { GastoForm } from "@/components/gasto-form";
import { FacturaGastoSeccion } from "@/components/gastos/factura-gasto-seccion";
import { AltaForm } from "@/components/invitaciones/alta-form";
import { InvitacionesPendientes } from "@/components/invitaciones/invitaciones-pendientes";
import { MaterialForm } from "@/components/material/material-form";
import { MaterialLista } from "@/components/material/material-lista";
import { PagoForm } from "@/components/mi/pago-form";
import { InsumoUmbral } from "@/components/stock/insumo-umbral";
import { ProveedorForm } from "@/components/stock/proveedor-form";
import { UmbralEditable } from "@/components/stock/umbral-editable";
import { ConfirmarPagoRapido } from "@/components/tareas/confirmar-pago-rapido";
import { MENSAJE_SIN_CONEXION, useConfirmacion } from "@/components/ui/use-confirmacion";
import { MENSAJE_CORTE_REPETIBLE, MENSAJE_NO_SABEMOS } from "@/lib/dominio/corte";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;

async function montar(nodo: ReactElement) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(nodo));
}
beforeEach(() => {
  rpc.mockResolvedValue(OK);
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.resetAllMocks();
});

const botones = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const boton = (texto: string) => botones().find((b) => b.textContent?.includes(texto))!;
const clic = (texto: string) => act(async () => boton(texto).click());
const enLaHoja = (texto: string) =>
  act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((b) => b.textContent?.includes(texto))!
      .click(),
  );
const texto = () => document.body.textContent ?? "";
const entrada = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
const enviarFormulario = () => act(async () => document.querySelector("form")!.requestSubmit());

async function escribir(elemento: HTMLInputElement | HTMLSelectElement, valor: string, evento = "input") {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(elemento), "value")!.set!.call(elemento, valor);
    elemento.dispatchEvent(new Event(evento, { bubbles: true }));
  });
}
const enter = async (elemento: HTMLElement) => {
  const tecla = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  await act(async () => void elemento.dispatchEvent(tecla));
  return tecla;
};
const enviados = () => rpc.mock.calls.map((c) => (c[1] as { p_operacion?: string })?.p_operacion ?? c[0]);

describe("M1: categoría nueva dentro del gasto", () => {
  async function conAltaAbierta() {
    await montar(<GastoForm />);
    await escribir(entrada("#monto"), "1500");
    await escribir(document.querySelector("select")!, "cat1", "change");
    await clic("Efectivo");
    await escribir(document.querySelector("select")!, "__nueva__", "change");
    return entrada('input[placeholder="Nombre de la categoría"]');
  }

  it("Enter agrega la categoría y no manda el gasto", async () => {
    rpc.mockResolvedValue({ data: { id: "cat2", nombre: "Flete" }, error: null });
    const campo = await conAltaAbierta();
    await escribir(campo, "Flete");
    const tecla = await enter(campo);
    expect(tecla.defaultPrevented).toBe(true);
    expect(enviados()).toEqual(["crear_categoria_gasto"]);
  });

  it("con el campo abierto el gasto no se envía y dice qué falta", async () => {
    await conAltaAbierta();
    await enviarFormulario();
    expect(rpc).not.toHaveBeenCalled();
    expect(texto()).toContain("Terminá de agregar la categoría o tocá Cancelar.");
    await clic("Cancelar");
    expect(texto()).not.toContain("Terminá de agregar la categoría");
    await enviarFormulario();
    expect(enviados()).toEqual(["crear_gasto"]);
  });
});

describe("M2: ingreso", () => {
  it.each<[string, Resp["error"], string]>([
    ["corte", CORTE.error, MENSAJE_SIN_CONEXION],
    ["estado 0", { message: "x", status: 0, code: "x" }, MENSAJE_SIN_CONEXION],
    ["demasiados", { message: "x", status: 429, code: "over_request_rate_limit" }, "Demasiados intentos."],
    ["mal escrito", { message: "x", status: 400, code: "invalid_credentials" }, "Email o contraseña incorrectos."],
    ["otro", { message: "x", status: 500, code: "unexpected_failure" }, "No se pudo ingresar. Probá de nuevo en un rato."],
  ])("%s", async (_, error, esperado) => {
    if (error === CORTE.error) ingresar.mockRejectedValue(new Error("sin red"));
    else ingresar.mockResolvedValue({ error });
    await montar(<LoginForm aviso={null} />);
    await escribir(entrada("#email"), "a@ejemplo.test");
    await escribir(entrada("#password"), "clave-inventada");
    await enviarFormulario();
    expect(document.querySelector('[role="alert"]')!.textContent).toContain(esperado);
  });
});

// Si la red sigue mal, `router.refresh()` recarga la página entera.
describe("M3: cerrar una hoja tras un corte no recarga la página", () => {
  let hoja!: ReturnType<typeof useConfirmacion>;
  function Sonda() {
    hoja = useConfirmacion();
    return null;
  }

  it("useConfirmacion", async () => {
    await montar(<Sonda />);
    act(() => hoja.abrir());
    await act(() => hoja.confirmar(async () => "Un error conocido."));
    act(() => hoja.cancelar());
    expect(refresh).not.toHaveBeenCalled();
    act(() => hoja.abrir());
    await act(() => hoja.confirmar(async () => Promise.reject(new Error("CORTE"))));
    expect(hoja.error).toBe(MENSAJE_NO_SABEMOS);
    act(() => hoja.cancelar());
    expect(refresh).not.toHaveBeenCalled();
  });

  it("hoja de Tareas", async () => {
    rpc.mockResolvedValue(CORTE);
    await montar(
      <ConfirmarPagoRapido
        pagoId="p1"
        montoCentavos={100}
        medioPago="efectivo"
        fecha="2020-01-05"
        vendedorNombre="Persona"
        destino="A vos"
        avisoDestinatario={null}
        comprobanteUrl={null}
        tieneComprobante={false}
      />,
    );
    await clic("Confirmar");
    await clic("Lo recibí");
    expect(refresh).not.toHaveBeenCalled();
    await clic("Cancelar");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("quitar factura: al cerrar se vuelve a leer el gasto", async () => {
    rpc.mockResolvedValue(CORTE);
    const onReleer = vi.fn();
    await montar(
      <FacturaGastoSeccion gastoId="g1" imagenPath="a.png" isAdmin onCambiada={() => {}} onReleer={onReleer} />,
    );
    await clic("Quitar");
    await enLaHoja("Quitar");
    await enLaHoja("Cancelar");
    expect(onReleer).toHaveBeenCalledTimes(1);
  });
});

describe("B3: el mismo archivo se puede volver a elegir", () => {
  it.each([
    ["pago de revendedora", <PagoForm key="p" vendedorId="v1" encargado={null} debeCentavos={100} pendienteCentavos={0} sugeridoCentavos={100} />],
    ["gasto", <GastoForm key="g" />],
  ])("%s vacía el campo de archivo", async (_, nodo) => {
    await montar(nodo);
    const campo = document.querySelector<HTMLInputElement>("input[type=file]")!;
    const vaciar = vi.fn();
    Object.defineProperty(campo, "value", { set: vaciar, get: () => "" });
    Object.defineProperty(campo, "files", { value: [new File(["x"], "a.jpg", { type: "image/jpeg" })] });
    await act(async () => void campo.dispatchEvent(new Event("change", { bubbles: true })));
    expect(vaciar).toHaveBeenCalledWith("");
  });
});

describe("B4: ediciones cortadas no afirman que falló", () => {
  const material = { id: "m1", titulo: "Uno", cuerpo: "", publicado: false, orden: 1, created_at: "2020-01-05" };
  it.each<[string, ReactElement, () => Promise<unknown>]>([
    ["umbral de botellas", <UmbralEditable key="a" productoId="p" umbralMinimo={3} />, async () => { await clic("3"); await clic("Guardar"); }],
    ["umbral de insumo", <InsumoUmbral key="b" insumoId="i" umbralMinimo={3} />, async () => { await clic("3"); await clic("Ok"); }],
    ["editar cliente", <ClienteForm key="c" mode="editar" clienteId="c1" initial={{ nombre: "Uno", telefono: null, direccion: null, email: null, nota: null }} />, enviarFormulario],
    ["baja de cliente", <ClienteBajaButton key="d" clienteId="c1" nombre="Uno" activo />, async () => { await clic("Dar de baja"); await clic("Sí, dar de baja"); }],
    ["editar material", <MaterialForm key="e" material={material as never} />, enviarFormulario],
    ["orden del material", <MaterialLista key="f" materiales={[material, { ...material, id: "m2", orden: 2 }] as never} />, () => act(async () => botones().find((b) => b.getAttribute("aria-label") === 'Bajar "Uno"' && !b.disabled)!.click())],
    ["proveedor", <ProveedorForm key="g" nombreInicial={null} />, async () => { await escribir(entrada("#proveedor-nombre"), "Otro"); await enviarFormulario(); }],
  ])("%s", async (_, nodo, guardar) => {
    rpc.mockResolvedValue(CORTE);
    await montar(nodo);
    await guardar();
    expect(texto()).toContain(MENSAJE_CORTE_REPETIBLE);
  });
});

describe("B5: sumar persona", () => {
  it("si la acción se corta, el nombre y el email quedan", async () => {
    darDeAlta.mockRejectedValue(new Error("sin red"));
    await montar(<AltaForm coordinadores={[]} />);
    await escribir(entrada("#nombre"), "Persona Inventada");
    await escribir(entrada("#email"), "p@ejemplo.test");
    await enviarFormulario();
    expect(entrada("#nombre").value).toBe("Persona Inventada");
    expect(entrada("#email").value).toBe("p@ejemplo.test");
  });
});

describe("B7: detalle de un gasto", () => {
  const gasto = {
    id: "g1", monto_centavos: 100000, categoria_id: "cat1", medio_pago: "efectivo", fecha: "2020-01-05",
    nota: null, imagen_path: null, categorias_gasto: { nombre: "Varios" }, vendedores: { nombre: "Persona" },
    productos: null, movimientos_insumo: [], concepto_pago: null,
  };
  async function montarDetalle() {
    leerGasto.mockResolvedValue({ estado: "listo", gasto });
    const params = Object.assign(Promise.resolve({ id: "g1" }), { status: "fulfilled", value: { id: "g1" } });
    await montar(<Suspense fallback={null}>{createElement(GastoDetallePage, { params })}</Suspense>);
  }

  it("editar: un solo envío con doble toque, y a los 20 s libera sin afirmar que falló", async () => {
    await montarDetalle();
    await clic("Editar gasto");
    vi.useFakeTimers();
    rpc.mockImplementation(() => new Promise<Resp>(() => {}));
    await act(async () => {
      const form = document.querySelector("form")!;
      form.requestSubmit();
      form.requestSubmit();
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    expect(texto()).toContain(MENSAJE_CORTE_REPETIBLE);
    expect(boton("Guardar cambios").disabled).toBe(false);
    await clic("Cancelar");
    expect(leerGasto).toHaveBeenCalledTimes(2);
  });

  it("mientras relee no deja editar lo viejo, y si no puede leer lo dice", async () => {
    await montarDetalle();
    rpc.mockResolvedValue(CORTE);
    await clic("Eliminar gasto");
    await enLaHoja("Eliminar");
    let llegar!: (r: unknown) => void;
    leerGasto.mockImplementation(() => new Promise((r) => (llegar = r)));
    await enLaHoja("Cancelar");
    expect(boton("Editar gasto")).toBeUndefined();
    await act(async () => llegar({ estado: "error" }));
    expect(texto()).toContain("No se pudo cargar el gasto.");
    expect(boton("Editar gasto")).toBeUndefined();
  });

  it("tras guardar, volver a editar arranca de lo guardado", async () => {
    await montarDetalle();
    await clic("Editar gasto");
    await escribir(entrada("#monto"), "777");
    rpc.mockResolvedValue({ data: null, error: null });
    leerGasto.mockResolvedValue({ estado: "listo", gasto: { ...gasto, monto_centavos: 77700 } });
    await enviarFormulario();
    await clic("Editar gasto");
    expect(entrada("#monto").value).toBe("777,00");
  });

  it("corte y después una validación: al cancelar igual vuelve a leer", async () => {
    await montarDetalle();
    await clic("Editar gasto");
    rpc.mockResolvedValue(CORTE);
    await enviarFormulario();
    await escribir(entrada("#monto"), "0");
    await enviarFormulario();
    expect(texto()).toContain("Ingresá un monto válido.");
    await clic("Cancelar");
    expect(leerGasto).toHaveBeenCalledTimes(2);
  });

  it("guardó pero la relectura no contesta: a los 20 s deja de decir Guardando", async () => {
    await montarDetalle();
    await clic("Editar gasto");
    vi.useFakeTimers();
    rpc.mockResolvedValue({ data: null, error: null });
    leerGasto.mockImplementation(() => new Promise(() => {}));
    await enviarFormulario();
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    expect(texto()).toContain("No se pudo cargar el gasto.");
    expect(boton("Probar de nuevo").disabled).toBe(false);
  });

  it("eliminar cortado: dice que no sabemos y al cerrar vuelve a leer", async () => {
    await montarDetalle();
    rpc.mockResolvedValue(CORTE);
    await clic("Eliminar gasto");
    await enLaHoja("Eliminar");
    expect(texto()).toContain(MENSAJE_NO_SABEMOS);
    leerGasto.mockResolvedValue({ estado: "no_encontrado" });
    await enLaHoja("Cancelar");
    expect(texto()).toContain("No encontramos este gasto.");
    expect(push).not.toHaveBeenCalled();
  });
});

// Va último: la transición que no termina queda pendiente en React para el resto del archivo.
describe("B1: invitaciones con la acción sin respuesta", () => {
  it("a los 20 s el botón deja de decir Cancelando y Volver se puede tocar", async () => {
    vi.useFakeTimers();
    // Como en Next: la acción queda dentro de una transición que no termina.
    cancelarInvitacion.mockImplementation(() => {
      const nunca = new Promise<never>(() => {});
      startTransition(() => nunca);
      return nunca;
    });
    await montar(
      <InvitacionesPendientes
        invitaciones={[
          { userId: "u1", nombre: "Persona", email: "p@ejemplo.test", rol: "admin", tipo: "mail", invitadaEn: "05/01", puedeCancelar: true },
        ]}
      />,
    );
    await clic("Cancelar invitación");
    await clic("Sí, cancelar");
    expect(boton("Sí, cancelar").getAttribute("aria-busy")).toBe("true");
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    expect(boton("Sí, cancelar").getAttribute("aria-busy")).toBeNull();
    expect(boton("Volver").disabled).toBe(false);
  });
});

it("«Cargar otro» no llama a router.refresh()", () => {
  const archivos = readdirSync("components", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
  const cuerpos = archivos.flatMap((f) => {
    const cuerpo = readFileSync(`components/${f}`, "utf8").match(/\n( *)function cargarOtro\([\s\S]*?\n\1\}/)?.[0];
    return cuerpo ? [{ f, cuerpo }] : [];
  });
  expect(cuerpos.length).toBeGreaterThan(3);
  expect(cuerpos.filter((c) => /router\.refresh/.test(c.cuerpo)).map((c) => c.f)).toEqual([]);
});
