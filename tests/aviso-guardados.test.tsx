// @vitest-environment jsdom
// Aviso de guardados sin confirmar, con las pantallas de verdad que guardan.
// Datos inventados.
import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ErrorRpc = { message: string; code: string } | null;
type Pedido = { p_clave: string; p_operacion: string; p_args: Record<string, unknown> };
const rpc = vi.fn<(funcion: string, pedido: Pedido) => Promise<{ data: unknown; error: ErrorRpc }>>();
type Carga = { vendedorId: string; clave: string; pedido: { p_entrega: unknown } };
const registrarCarga = vi.fn<(s: unknown, a: Carga) => Promise<{ error: ErrorRpc }>>();
const refresh = vi.fn();
type Sesion = { data: { session: { user: { id: string } } | null }; error: unknown };
const getSession = vi.fn<() => Promise<Sesion>>();
const sesionDe = (id: string | null, error: unknown = null): Sesion => ({
  data: { session: id ? { user: { id } } : null },
  error,
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh }), usePathname: () => "/" }));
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
vi.mock("@/components/app/form-header-desktop", () => ({ FormHeaderDesktop: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc, auth: { getSession } }) }));
vi.mock("@/lib/vendedor-actual", () => ({
  useVendedorActual: () => ({ vendedor: { id: "v1", nombre: "Persona Inventada" }, loading: false }),
}));
vi.mock("@/lib/revendedores", () => ({
  registrarCargaRevendedor: (s: unknown, a: Carga) => registrarCarga(s, a),
  buscarCargasParecidas: async () => [],
}));
vi.mock("@/lib/data/clientes", () => ({
  listarClientesActivosCompletos: async () => ({
    data: [{ id: "c1", nombre: "Persona Inventada" }],
    error: null,
  }),
  obtenerCliente: async () => null,
}));

import { BottomSheet } from "@/components/bottom-sheet";
import { AjustarSaldoButton } from "@/components/caja/ajustar-saldo-button";
import { ClienteForm } from "@/components/cliente-form";
import { ClienteSelect } from "@/components/cliente-select";
import { GuardadosPendientes } from "@/components/guardados-pendientes";
import { DepositarRapido } from "@/components/tareas/depositar-rapido";
import { CargaForm } from "@/components/revendedores/carga-form";
import { conLibreta, leerPendientes, type Envio } from "@/lib/guardados-pendientes";
import { recordarPersona } from "@/lib/sesion-vencida";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CORTE = { data: null, error: { message: "sin red", code: "" } };
const OK = { data: { id: "n1" }, error: null };
const YA = { data: null, error: { message: "OPERACION_YA_GUARDADA", code: "P0001" } };

let root: Root | null = null;
beforeEach(() => {
  window.localStorage.clear();
  recordarPersona({ userId: "u1", email: null });
  rpc.mockReset().mockResolvedValue(CORTE);
  registrarCarga.mockReset();
  refresh.mockReset();
  getSession.mockReset().mockResolvedValue(sesionDe("u1"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

/** El aviso arriba y la pantalla abajo, que se puede "dejar". */
function Marco({ pantalla }: { pantalla?: ReactElement }) {
  const [adentro, setAdentro] = useState(true);
  return (
    <>
      <GuardadosPendientes />
      {adentro && pantalla}
      <button type="button" onClick={() => setAdentro(false)}>
        Salir de la pantalla
      </button>
    </>
  );
}
async function montar(pantalla?: ReactElement) {
  const el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
  await act(async () => root!.render(createElement(Marco, { pantalla })));
}
const aviso = () => document.querySelector('[aria-label="Guardados sin confirmar"]');
const texto = () => aviso()?.textContent ?? "";
const boton = (t: string, donde: ParentNode = document) =>
  [...donde.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(t))!;
const clic = (t: string, donde?: ParentNode) => act(async () => boton(t, donde).click());
async function escribir(selector: string, valor: string) {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
/** Deja en la libreta un guardado cortado, como si fuera de antes. */
const cortado = (envio: Envio) => act(async () => void (await conLibreta(envio, async () => CORTE)));
const gasto = (clave: string): Envio => ({ clave, operacion: "crear_gasto", args: { p_monto_centavos: 100 } });

describe("aviso de guardados sin confirmar", () => {
  it("oculto con el formulario a la vista; al salir aparece, y Reintentar manda lo mismo", async () => {
    await montar(<ClienteForm mode="crear" />);
    await escribir("#cliente-nombre", "Nombre inventado");
    await clic("Guardar cliente");
    expect(aviso()).toBeNull();
    expect(document.body.textContent).toContain("Si salís, te queda un aviso para reintentar.");

    await clic("Salir de la pantalla");
    expect(texto()).toContain("Quedó sin confirmar: un cliente, hoy");
    expect(texto()).toContain("Reintentar no lo carga dos veces.");

    rpc.mockResolvedValue(OK);
    await clic("Reintentar");
    const [[, primero], [, segundo]] = rpc.mock.calls;
    expect(segundo).toEqual(primero);
    expect(texto()).toContain("Listo, quedó guardado.");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(leerPendientes("u1")).toEqual([]);
    await clic("Cerrar", aviso()!);
    expect(aviso()).toBeNull();
  });

  it.each([
    ["ya guardada", YA, "Ya estaba guardado, con lo que habías puesto antes."],
    [
      "rechazo",
      { data: null, error: { message: "algo", code: "P0001" } },
      "No se había guardado. Cargalo de nuevo.",
    ],
  ])("Reintentar: %s", async (_, respuesta, mensaje) => {
    await montar();
    await cortado(gasto("k1"));
    rpc.mockResolvedValue(respuesta);
    await clic("Reintentar");
    expect(texto()).toContain(mensaje);
    expect(boton("Reintentar", aviso()!)).toBeUndefined();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("Reintentar con otro corte deja el texto de antes; con 401 dice que no se pudo comprobar", async () => {
    await montar();
    await cortado(gasto("k1"));
    await clic("Reintentar");
    expect(texto()).toContain("No sabemos si se guardó.");
    rpc.mockResolvedValue({ data: null, error: { message: "JWT expired", code: "PGRST301" } });
    await clic("Reintentar");
    expect(texto()).toContain("No se pudo comprobar. Probá de nuevo o fijate antes de cargarlo otra vez.");
    expect(boton("Reintentar", aviso()!)).toBeDefined();
    expect(leerPendientes("u1")).toHaveLength(1);
  });

  it("dos cortes de la misma clase, una línea cada uno; al guardar otro, lo dice", async () => {
    await montar();
    await cortado(gasto("k1"));
    await cortado(gasto("k2"));
    expect(aviso()!.querySelectorAll('[role="status"]')).toHaveLength(2);
    expect(texto()).not.toContain("Después guardaste");
    await new Promise((r) => setTimeout(r, 5));
    await act(async () => void (await conLibreta(gasto("k3"), async () => ({ error: null }))));
    expect(texto()).toContain("Después guardaste otro gasto. Si era el mismo, descartá este.");
  });

  it("actualizar el costo no ofrece Reintentar: lleva al pedido", async () => {
    await montar();
    await cortado({ clave: "k1", operacion: "actualizar_costo_lote_vigente", args: { p_lote_id: "l1" } });
    expect(texto()).toContain("Abrí el pedido y fijate qué costo quedó.");
    expect(boton("Reintentar", aviso()!)).toBeUndefined();
    expect(aviso()!.querySelector("a")!.getAttribute("href")).toBe("/stock/lotes/l1");
    expect(boton("Descartar", aviso()!)).toBeDefined();
  });

  it("lo que falta se dice con el resultado", async () => {
    await montar();
    await cortado({ ...gasto("k1"), falta: "La degustación no se cargó: cargala desde la feria." });
    rpc.mockResolvedValue(OK);
    await clic("Reintentar");
    expect(texto()).toContain("Listo, quedó guardado. La degustación no se cargó: cargala desde la feria.");
  });

  it("descartar pide confirmar", async () => {
    await montar();
    await cortado(gasto("k1"));
    await clic("Descartar");
    expect(document.body.textContent).toContain("Si no se había guardado, se pierde.");
    await clic("Cancelar");
    expect(leerPendientes("u1")).toHaveLength(1);
    await clic("Descartar");
    await clic("Sí, descartar");
    expect(leerPendientes("u1")).toEqual([]);
    expect(aviso()).toBeNull();
  });

  it("de otra persona no muestra nada", async () => {
    await montar();
    await cortado(gasto("k1"));
    await act(async () => recordarPersona({ userId: "u2", email: null }));
    expect(aviso()).toBeNull();
  });

  it("un «enviado» de 10 s aparece solo a los 30", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2020-03-01T12:00:00Z"));
    await montar();
    await act(async () => void conLibreta(gasto("k1"), () => new Promise<{ error: null }>(() => {})));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(aviso()).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(21_000)));
    expect(texto()).toContain("Quedó sin confirmar: un gasto");
  });

  it("al volver a primer plano mira de nuevo", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2020-03-01T12:00:00Z"));
    await montar();
    await act(async () => void conLibreta(gasto("k1"), () => new Promise<{ error: null }>(() => {})));
    vi.setSystemTime(new Date("2020-03-01T12:01:00Z"));
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(aviso()).not.toBeNull();
  });

  it.each(["enviado", "corte"])("un «%s» con la hora en el futuro (reloj corrido) se ve ya y no arma esperas largas", async (estado) => {
    const reloj = vi.spyOn(globalThis, "setTimeout");
    const futuro = Date.now() + 30 * 86_400_000;
    window.localStorage.setItem(
      "ananja.guardados-pendientes.u1",
      JSON.stringify([
        { clave: "k1", operacion: "crear_gasto", args: {}, userId: "u1", desde: futuro, ultimoEnvio: futuro, estado, dudoso: false, huboOtro: false },
      ]),
    );
    await montar();
    expect(texto()).toContain("Quedó sin confirmar: un gasto");
    expect(reloj.mock.calls.filter(([, ms]) => (ms ?? 0) > 30_050)).toEqual([]);
    reloj.mockRestore();
  });

  it("se entera de lo que anota otra pestaña", async () => {
    await montar();
    window.localStorage.setItem(
      "ananja.guardados-pendientes.u1",
      JSON.stringify([
        { clave: "k9", operacion: "crear_gasto", args: {}, userId: "u1", desde: 1, ultimoEnvio: 1, estado: "corte" },
      ]),
    );
    await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: "ananja.guardados-pendientes.u1" })));
    expect(aviso()).not.toBeNull();
  });

  it.each([
    ["anotado", "u1", true],
    ["sin persona conocida (no se anota)", null, false],
  ])("el error del formulario, %s", async (_, userId, anotado) => {
    recordarPersona(userId ? { userId, email: null } : null);
    await montar(<AjustarSaldoButton />);
    await clic("Ajustar saldo");
    await escribir('input[inputmode="decimal"]', "100");
    await escribir("textarea", "Nota inventada");
    await act(async () => {
      document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    const hoja = document.querySelector('[role="dialog"]')!.textContent ?? "";
    expect(hoja.includes("Si salís, te queda un aviso para reintentar.")).toBe(anotado);
    expect(hoja.includes("Si salís de esta pantalla, lo que cargaste se pierde.")).toBe(!anotado);
  });

  it("hoja en el padre cerrada con corte: aparece; reabierta, se oculta", async () => {
    await montar(<AjustarSaldoButton />);
    await clic("Ajustar saldo");
    await escribir('input[inputmode="decimal"]', "100");
    await escribir("textarea", "Nota inventada");
    await act(async () => {
      document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(aviso()).toBeNull();

    await clic("Cerrar");
    expect(texto()).toContain("un ajuste de saldo");

    await clic("Ajustar saldo");
    expect(aviso()).toBeNull();
  });

  it("hoja rápida de monto cerrada con corte: aparece; reabierta, se oculta", async () => {
    await montar(<DepositarRapido tenedorId="v1" montoCentavos={1000} medioInicial="mercado_pago" />);
    const hoja = () => document.querySelector('[role="dialog"]')!;
    await clic("Pasar a la cuenta");
    await clic("Guardar", hoja());
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(aviso()).toBeNull();

    await clic("Cancelar", hoja());
    expect(texto()).toContain("un depósito");

    await clic("Pasar a la cuenta");
    expect(aviso()).toBeNull();
  });

  it("elegir el cliente de la lista tras un corte da el alta por resuelta", async () => {
    await montar(<ClienteSelect value={null} onChange={() => {}} />);
    await clic("Sin cliente");
    await clic("+ Nuevo cliente");
    await escribir('input[placeholder="Nombre o empresa"]', "Nombre inventado");
    await clic("Crear y usar");
    expect(leerPendientes("u1")).toHaveLength(1);
    await clic("Persona Inventada");
    expect(leerPendientes("u1")).toEqual([]);
    expect(aviso()).toBeNull();
  });

  const venta = (clave: string): Envio => ({ clave, operacion: "crear_comprobante", args: {} });

  it("los textos concuerdan con lo femenino", async () => {
    await montar();
    await cortado(venta("k1"));
    expect(texto()).toContain("Reintentar no la carga dos veces.");
    rpc.mockResolvedValue({ data: null, error: { message: "JWT expired", code: "PGRST301" } });
    await clic("Reintentar");
    expect(texto()).toContain("fijate antes de cargarla otra vez.");
    rpc.mockResolvedValue({ data: null, error: { message: "algo", code: "P0001" } });
    await clic("Reintentar");
    expect(texto()).toContain("No se había guardado. Cargala de nuevo.");
  });

  it.each([
    ["éxito", OK, "Listo, quedó guardada."],
    ["ya guardada", YA, "Ya estaba guardada, con lo que habías puesto antes."],
  ])("femenino, %s", async (_, respuesta, mensaje) => {
    await montar();
    await cortado(venta("k1"));
    rpc.mockResolvedValue(respuesta);
    await clic("Reintentar");
    expect(texto()).toContain(mensaje);
  });

  it("una línea con resultado no tapa lo que se anota después con la misma clave, ni vuelve", async () => {
    await montar();
    await cortado(gasto("k1"));
    rpc.mockResolvedValue({ data: null, error: { message: "algo", code: "P0001" } });
    await clic("Reintentar");
    expect(texto()).toContain("No se había guardado.");

    // El formulario vuelve a mandar esa clave y se corta.
    await cortado(gasto("k1"));
    expect(texto()).not.toContain("No se había guardado.");
    expect(texto()).toContain("No sabemos si se guardó.");
    expect(boton("Reintentar", aviso()!)).toBeDefined();

    // Y cuando se resuelve, el resultado viejo no reaparece.
    await act(async () => void (await conLibreta(gasto("k1"), async () => ({ error: null }))));
    expect(aviso()).toBeNull();
  });

  it("con otra cuenta en las cookies Reintentar no manda nada; con la suya, sí", async () => {
    await montar();
    await cortado(gasto("k1"));
    getSession.mockResolvedValue(sesionDe("u2"));
    await clic("Reintentar");
    expect(rpc).not.toHaveBeenCalled();
    expect(texto()).toContain("Entraste con otra cuenta. Para reintentar, entrá con la que lo cargó.");
    expect(leerPendientes("u1")).toHaveLength(1);
    getSession.mockResolvedValue(sesionDe("u1"));
    rpc.mockResolvedValue(OK);
    await clic("Reintentar");
    expect(texto()).toContain("Listo, quedó guardado.");
  });

  it("si no se puede saber quién es, no manda", async () => {
    await montar();
    await cortado(gasto("k1"));
    getSession.mockResolvedValue(sesionDe(null, { message: "sin red" }));
    await clic("Reintentar");
    getSession.mockRejectedValue(new TypeError("Failed to fetch"));
    await clic("Reintentar");
    expect(rpc).not.toHaveBeenCalled();
    expect(texto()).toContain("No se pudo comprobar.");
    expect(leerPendientes("u1")).toHaveLength(1);
  });

  it("sin sesión el pedido sale igual, para que actúe la detección", async () => {
    await montar();
    await cortado(gasto("k1"));
    getSession.mockResolvedValue(sesionDe(null));
    await clic("Reintentar");
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("la hoja de descartar no se reabre con otra entrada cuando la suya desaparece", async () => {
    await montar();
    await cortado(gasto("k1"));
    await clic("Descartar");
    const hoja = () => document.querySelector('[role="dialog"][aria-label="Descartar el aviso"]');
    expect(hoja()).not.toBeNull();
    // Se resuelve sola (por ejemplo, desde su formulario).
    await act(async () => void (await conLibreta(gasto("k1"), async () => ({ error: null }))));
    expect(aviso()).toBeNull();
    await cortado(gasto("k2"));
    expect(hoja()).toBeNull();
  });

  it("una devolución no cuenta como otra entrega, y se nombra como en el título", async () => {
    await montar();
    const entrega = (clave: string, tipo: string): Envio => ({
      clave,
      operacion: "registrar_entrega_revendedor",
      args: { p_vendedor_id: "r1", p_tipo: tipo },
    });
    const bien = (envio: Envio) => act(async () => void (await conLibreta(envio, async () => ({ error: null }))));
    await cortado(entrega("k1", "entrega"));
    await new Promise((r) => setTimeout(r, 5));
    await bien(entrega("k2", "devolucion"));
    expect(texto()).not.toContain("Después guardaste");
    await bien(gasto("x"));
    await cortado(entrega("k3", "devolucion"));
    await new Promise((r) => setTimeout(r, 5));
    await bien(entrega("k4", "devolucion"));
    expect(texto()).toContain("Después guardaste otra devolución. Si era la misma, descartá esta.");
  });

  it("«Cargar movimiento»: oculto con el formulario; al salir, Reintentar manda la misma clave y pedido", async () => {
    window.scrollTo = () => {};
    registrarCarga.mockResolvedValue({ error: CORTE.error });
    await montar(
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
    );
    await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label^="Sumar una"]')!.click());
    await clic("Revisar antes de guardar");
    await clic("Confirmar y guardar");
    expect(aviso()).toBeNull();

    await clic("Salir de la pantalla");
    expect(texto()).toContain("un movimiento");
    registrarCarga.mockResolvedValue({ error: { message: "CARGA_YA_GUARDADA", code: "P0001" } });
    await clic("Reintentar");
    const [primero, segundo] = registrarCarga.mock.calls.map((c) => c[1]);
    expect(segundo.clave).toBe(primero.clave);
    expect(segundo.vendedorId).toBe("v1");
    expect(segundo.pedido).toEqual(primero.pedido);
    expect(texto()).toContain("Ya estaba guardado");
  });
});

describe("el aviso que aparece fuera de la pantalla se trae a la vista", () => {
  const traer = vi.fn<(opciones: ScrollIntoViewOptions) => void>();
  let arriba = -1138;
  const esperar = () => act(() => new Promise<void>((r) => setTimeout(r, 150)));

  beforeEach(() => {
    arriba = -1138;
    traer.mockReset();
    Element.prototype.scrollIntoView = traer as Element["scrollIntoView"];
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ top: arriba, bottom: arriba + 100 }) as DOMRect,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("una sola vez por aparición: no al cambiar el estado de la línea", async () => {
    await montar();
    await cortado(gasto("k1"));
    await esperar();
    expect(traer).toHaveBeenCalledTimes(1);
    expect(traer).toHaveBeenLastCalledWith({ block: "start", behavior: "smooth" });

    await clic("Reintentar"); // otro corte
    await clic("Descartar");
    await clic("Cancelar");
    rpc.mockResolvedValue(OK);
    await clic("Reintentar"); // resultado
    await esperar();
    expect(traer).toHaveBeenCalledTimes(1);

    await cortado(gasto("k2"));
    await esperar();
    expect(traer).toHaveBeenCalledTimes(2);
  });

  it("si ya se ve entero no se mueve", async () => {
    arriba = 100;
    await montar();
    await cortado(gasto("k1"));
    await esperar();
    expect(traer).not.toHaveBeenCalled();
  });

  it("con «reducir movimiento» salta sin animar", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    await montar();
    await cortado(gasto("k1"));
    await esperar();
    expect(traer).toHaveBeenLastCalledWith({ block: "start", behavior: "auto" });
  });

  it.each(["input", "textarea", "select", "div"])("mientras se escribe en un %s no se mueve", async (tipo) => {
    await montar();
    const campo = document.body.appendChild(document.createElement(tipo));
    if (tipo === "div") {
      campo.setAttribute("contenteditable", "true");
      campo.tabIndex = 0;
    }
    campo.focus();
    await cortado(gasto("k1"));
    await esperar();
    expect(traer).not.toHaveBeenCalled();
  });

  it("al cerrar la hoja que dejó el corte; con la hoja abierta, no", async () => {
    await montar(<AjustarSaldoButton />);
    await clic("Ajustar saldo");
    await escribir('input[inputmode="decimal"]', "100");
    await escribir("textarea", "Nota inventada");
    await act(async () => {
      document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    // Otra entrada aparece con la hoja puesta: espera.
    await cortado(gasto("k9"));
    await esperar();
    expect(traer).not.toHaveBeenCalled();
    await clic("Cerrar");
    await esperar();
    expect(traer).toHaveBeenCalledTimes(1);
  });

  it("lo que apareció detrás de una hoja se trae al cerrarla", async () => {
    function ConHoja() {
      const [abierta, setAbierta] = useState(true);
      return (
        <BottomSheet open={abierta} ariaLabel="Otra cosa">
          <button type="button" onClick={() => setAbierta(false)}>
            Listo
          </button>
        </BottomSheet>
      );
    }
    await montar(<ConHoja />);
    await cortado(gasto("k1"));
    await esperar();
    expect(traer).not.toHaveBeenCalled();
    await clic("Listo");
    await esperar();
    expect(traer).toHaveBeenCalledTimes(1);
  });

  it("un «enviado» que cumple los 30 s", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2020-03-01T12:00:00Z"));
    await montar();
    await act(async () => void conLibreta(gasto("k1"), () => new Promise<{ error: null }>(() => {})));
    await act(async () => void (await vi.advanceTimersByTimeAsync(31_000)));
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    expect(traer).toHaveBeenCalledTimes(1);
  });
});
