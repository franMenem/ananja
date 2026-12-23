// @vitest-environment jsdom
// Hoja "Entrá de nuevo", salida voluntaria y relectura al recuperar la sesión.
// Datos inventados.
import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Usuario = { id: string; email: string };
const PERSONA: Usuario = { id: "u1", email: "persona@inventada.test" };

let sesion: { user: Usuario } | null = { user: PERSONA };
const signIn = vi.fn();
const signOut = vi.fn();
const getSession = vi.fn(async () => ({ data: { session: sesion }, error: null as unknown }));
const getUser = vi.fn(async () => ({ data: { user: sesion?.user ?? null } }));
type Escucha = (evento: string, sesion: { user: Usuario } | null) => void;
const escuchas = new Set<Escucha>();
/** Lo que hace auth-js al entrar, salir o enterarse por otra pestaña. */
const emitir = (evento: string, nueva: { user: Usuario } | null) => [...escuchas].forEach((e) => e(evento, nueva));
const onAuthStateChange = (escucha: Escucha) => {
  escuchas.add(escucha);
  return { data: { subscription: { unsubscribe: () => void escuchas.delete(escucha) } } };
};
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { getSession, getUser, signInWithPassword: signIn, signOut, onAuthStateChange } }),
}));
const replace = vi.fn();
const leerVendedor = vi.fn<() => Promise<{ id: string; nombre: string } | null>>();
vi.mock("@/lib/rol-vendedor", () => ({ obtenerVendedorPorUserId: () => leerVendedor() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: () => {} }) }));
vi.mock("@/lib/push-client", () => ({ olvidarReenlacePush: () => {} }));

import { SesionVencida } from "@/components/auth/sesion-vencida";
import { useCerrarSesion } from "@/components/auth/usar-cerrar-sesion";
import { BottomSheet } from "@/components/bottom-sheet";
import { useCarga, type ResultadoCarga } from "@/components/ui/use-carga";
import { MENSAJE_SIN_CONEXION } from "@/components/ui/use-confirmacion";
import { conLibreta, leerPendientes } from "@/lib/guardados-pendientes";
import {
  avisarSesionRecuperada,
  avisarSesionVencida,
  personaActual,
  recordarPersona,
  suscribirSesionRecuperada,
} from "@/lib/sesion-vencida";
import { resetVendedorActualCache, useVendedorActual } from "@/lib/vendedor-actual";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const irA = vi.fn();
let root: Root | null = null;
/** Raíces extra de un test: también se desmontan. */
const otras: Root[] = [];
beforeEach(() => {
  window.localStorage.clear();
  recordarPersona(null);
  resetVendedorActualCache();
  sesion = { user: PERSONA };
  signIn.mockReset().mockResolvedValue({ data: { user: PERSONA }, error: null });
  signOut.mockReset().mockImplementation(async () => {
    sesion = null;
    return { error: null };
  });
  irA.mockReset();
  replace.mockReset();
  getSession.mockClear();
  vi.stubGlobal("location", { assign: irA });
});
afterEach(() => {
  act(() => [root, ...otras.splice(0)].forEach((r) => r?.unmount()));
  root = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function montar(nodo: ReactElement) {
  const el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
  await act(async () => root!.render(nodo));
}
const vencer = () => act(async () => avisarSesionVencida());
const hoja = () => document.querySelector('[role="dialog"][aria-label="Entrá de nuevo"]');
const boton = (texto: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto))!;
const clic = (texto: string) => act(async () => boton(texto).click());
const campo = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
async function escribir(id: string, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo(id), valor);
    campo(id).dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const entrar = async (password = "secreta") => {
  await escribir("sesion-password", password);
  await act(async () => {
    hoja()!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

describe("hoja «Entrá de nuevo»", () => {
  it("misma persona: entra, se cierra y no navega; el email viene precargado", async () => {
    await montar(<SesionVencida />);
    await vencer();
    expect(hoja()!.textContent).toContain("Se cerró tu sesión");
    expect(campo("sesion-email").value).toBe(PERSONA.email);
    await entrar();
    expect(signIn).toHaveBeenCalledWith({ email: PERSONA.email, password: "secreta" });
    expect(hoja()).toBeNull();
    expect(irA).not.toHaveBeenCalled();
  });

  it("otra persona: va al inicio", async () => {
    signIn.mockResolvedValue({ data: { user: { id: "u2", email: "otra@inventada.test" } }, error: null });
    await montar(<SesionVencida />);
    await vencer();
    await entrar();
    expect(irA).toHaveBeenCalledWith("/");
  });

  it("no se sabe quién era: va al inicio", async () => {
    sesion = null;
    await montar(<SesionVencida />);
    await vencer();
    await escribir("sesion-email", PERSONA.email);
    await entrar();
    expect(irA).toHaveBeenCalledWith("/");
  });

  it("contraseña mala y sin red: dice cada cosa y sigue abierta", async () => {
    await montar(<SesionVencida />);
    await vencer();
    signIn.mockResolvedValueOnce({ data: {}, error: { code: "invalid_credentials", status: 400 } });
    await entrar("mala");
    expect(hoja()!.textContent).toContain("Email o contraseña incorrectos.");
    signIn.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await entrar();
    expect(hoja()!.textContent).toContain(MENSAJE_SIN_CONEXION);
  });

  it("«Ahora no» la cierra y vuelve con el próximo pedido sin sesión", async () => {
    await montar(<SesionVencida />);
    await vencer();
    await clic("Ahora no");
    expect(hoja()).toBeNull();
    await vencer();
    expect(hoja()).not.toBeNull();
  });

  it("se dibuja en el body, encima de otra hoja ya abierta", async () => {
    await montar(
      <>
        <BottomSheet open ariaLabel="Otra hoja">
          <p>abierta</p>
        </BottomSheet>
        <SesionVencida />
      </>,
    );
    await vencer();
    const dialogos = [...document.body.querySelectorAll('[role="dialog"]')];
    expect(dialogos).toHaveLength(2);
    expect(dialogos.at(-1)).toBe(hoja());
    expect(hoja()!.parentElement).toBe(document.body);
  });

  it("recuperar la sesión relee al vendedor y los datos, sin pasar por «cargando»", async () => {
    leerVendedor.mockReset().mockResolvedValue({ id: "v1", nombre: "Antes" });
    const cargar = vi.fn<() => Promise<ResultadoCarga<string>>>().mockResolvedValue({ data: "viejo", error: null });
    const vistos: string[] = [];
    function Pantalla() {
      const { vendedor } = useVendedorActual();
      const { estado } = useCarga(cargar);
      vistos.push(estado.tipo);
      return (
        <p>
          {vendedor?.nombre}|{estado.tipo === "listo" ? estado.datos : ""}
        </p>
      );
    }
    await montar(<Pantalla />);
    await montarHoja();
    expect(document.body.textContent).toContain("Antes|viejo");

    leerVendedor.mockResolvedValue({ id: "v1", nombre: "Después" });
    cargar.mockResolvedValue({ data: "nuevo", error: null });
    vistos.length = 0;
    await vencer();
    await entrar();
    expect(document.body.textContent).toContain("Después|nuevo");
    expect(vistos).not.toContain("cargando");
  });

  it("si la relectura falla se queda lo que había, y el null no queda en caché", async () => {
    leerVendedor.mockReset().mockResolvedValue({ id: "v1", nombre: "Antes" });
    const cargar = vi.fn<() => Promise<ResultadoCarga<string>>>().mockResolvedValue({ data: "viejo", error: null });
    function Pantalla() {
      const { vendedor } = useVendedorActual();
      const { estado } = useCarga(cargar);
      return (
        <p>
          {vendedor?.nombre}|{estado.tipo === "listo" ? estado.datos : estado.tipo}
        </p>
      );
    }
    await montar(<Pantalla />);
    leerVendedor.mockResolvedValue(null);
    cargar.mockResolvedValue({ data: "", error: "No se pudo cargar." });
    await act(async () => {
      resetVendedorActualCache();
      avisarSesionRecuperada();
    });
    expect(document.body.textContent).toContain("Antes|viejo");
    const veces = leerVendedor.mock.calls.length;
    leerVendedor.mockResolvedValue({ id: "v1", nombre: "Después" });
    await act(async () => avisarSesionRecuperada());
    expect(leerVendedor.mock.calls.length).toBe(veces + 1);
  });

  const OTRA: Usuario = { id: "u2", email: "otra@inventada.test" };

  it("si entra otra persona en otra pestaña, la libreta pasa a ella y la hoja sigue comparando con la de la pantalla", async () => {
    await montar(<SesionVencida />);
    await act(async () => emitir("SIGNED_IN", { user: OTRA }));
    expect(personaActual()?.userId).toBe("u2");
    await act(async () => void (await conLibreta({ clave: "k1", operacion: "crear_gasto", args: {} }, async () => ({ error: { code: "" } }))));
    expect(leerPendientes("u2")).toHaveLength(1);
    await vencer();
    expect(campo("sesion-email").value).toBe(PERSONA.email);
    signIn.mockResolvedValue({ data: { user: OTRA }, error: null });
    await entrar();
    expect(irA).toHaveBeenCalledWith("/");
  });

  it("un SIGNED_OUT por sesión vencida no borra quién era, ni para la hoja ni para la libreta", async () => {
    await montar(<SesionVencida />);
    sesion = null;
    await act(async () => emitir("SIGNED_OUT", null));
    expect(personaActual()?.userId).toBe("u1");
    await vencer();
    await entrar();
    expect(irA).not.toHaveBeenCalled();
    expect(hoja()).toBeNull();
  });

  it("entrar avisa antes de contestar: si no se sabía quién era, igual va al inicio", async () => {
    sesion = null;
    await montar(<SesionVencida />);
    signIn.mockImplementation(async () => {
      emitir("SIGNED_IN", { user: PERSONA });
      return { data: { user: PERSONA }, error: null };
    });
    await vencer();
    await escribir("sesion-email", PERSONA.email);
    await entrar();
    expect(irA).toHaveBeenCalledWith("/");
  });

  it("vencida sin haber sabido quién era, la que entra en otra pestaña no pasa por dueña", async () => {
    sesion = null;
    await montar(<SesionVencida />);
    await vencer();
    await act(async () => emitir("SIGNED_IN", { user: OTRA }));
    signIn.mockResolvedValue({ data: { user: OTRA }, error: null });
    await escribir("sesion-email", OTRA.email);
    await entrar();
    expect(irA).toHaveBeenCalledWith("/");
  });

  it.each([
    ["al volver la red", () => window.dispatchEvent(new Event("online"))],
    ["al volver a primer plano", () => document.dispatchEvent(new Event("visibilitychange"))],
  ])("si la primera lectura falló, vuelve a leer %s", async (_, disparar) => {
    getSession.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await montar(<SesionVencida />);
    expect(personaActual()).toBeNull();
    await act(async () => void disparar());
    expect(personaActual()?.userId).toBe("u1");
    await vencer();
    await entrar();
    expect(irA).not.toHaveBeenCalled();
    // Ya sabe quién es: no sigue leyendo.
    const veces = getSession.mock.calls.length;
    await act(async () => void disparar());
    expect(getSession.mock.calls.length).toBe(veces);
  });

  it("si la primera lectura falló, la sesión que avisa auth-js alcanza", async () => {
    getSession.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await montar(<SesionVencida />);
    await act(async () => emitir("TOKEN_REFRESHED", { user: PERSONA }));
    await vencer();
    await entrar();
    expect(irA).not.toHaveBeenCalled();
  });

  it("al desmontar deja de escuchar", async () => {
    await montar(<SesionVencida />);
    act(() => root!.unmount());
    root = null;
    expect(escuchas.size).toBe(0);
  });

  async function montarHoja() {
    const el = document.body.appendChild(document.createElement("div"));
    const otra = createRoot(el);
    otras.push(otra);
    await act(async () => otra.render(createElement(SesionVencida)));
  }
});

describe("ingreso que contesta después de los 20 s", () => {
  const OTRA = { id: "u2", email: "otra@inventada.test" };

  /** Cada ingreso queda esperando hasta que se le dice con qué contestar. */
  function ingresoLento() {
    const contestar: ((r: unknown) => void)[] = [];
    signIn.mockImplementation(() => new Promise((resolver) => contestar.push(resolver)));
    return contestar;
  }
  async function intentar() {
    await entrar();
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
  }
  async function preparar() {
    await montar(<SesionVencida />);
    await vencer();
    vi.useFakeTimers();
    return ingresoLento();
  }
  const conUsuario = (user: unknown) => ({ data: { user }, error: null });
  let recuperadas = 0;
  let soltar: () => void;
  beforeEach(() => {
    recuperadas = 0;
    soltar = suscribirSesionRecuperada(() => (recuperadas += 1));
  });
  afterEach(() => soltar());

  it.each([false, true])("otra persona: va al inicio (tocando «Ahora no»: %s)", async (cerrando) => {
    const contestar = await preparar();
    await intentar();
    if (cerrando) await clic("Ahora no");
    await act(async () => contestar[0](conUsuario(OTRA)));
    expect(irA).toHaveBeenCalledWith("/");
    expect(recuperadas).toBe(0);
  });

  it.each([false, true])("la misma: cierra y avisa la recuperación (tocando «Ahora no»: %s)", async (cerrando) => {
    const contestar = await preparar();
    await intentar();
    if (cerrando) await clic("Ahora no");
    await act(async () => contestar[0](conUsuario(PERSONA)));
    expect(hoja()).toBeNull();
    expect(irA).not.toHaveBeenCalled();
    expect(recuperadas).toBe(1);
  });

  it("un error tardío no cambia nada", async () => {
    const contestar = await preparar();
    await intentar();
    await act(async () => contestar[0]({ data: {}, error: { code: "invalid_credentials", status: 400 } }));
    expect(hoja()!.textContent).toContain(MENSAJE_SIN_CONEXION);
    expect(irA).not.toHaveBeenCalled();
    expect(recuperadas).toBe(0);
  });

  it("un intento reemplazado por otro no hace nada", async () => {
    const contestar = await preparar();
    await intentar();
    await intentar();
    await act(async () => contestar[0](conUsuario(OTRA)));
    expect(irA).not.toHaveBeenCalled();
    expect(hoja()).not.toBeNull();
  });

  it("desmontada no hace nada", async () => {
    const contestar = await preparar();
    await intentar();
    act(() => root!.unmount());
    root = null;
    await act(async () => contestar[0](conUsuario(OTRA)));
    expect(irA).not.toHaveBeenCalled();
    expect(recuperadas).toBe(0);
  });
});

describe("cerrar sesión", () => {
  let apretar: () => Promise<void>;
  function Salir() {
    const { cerrarSesion, saliendo, confirmacion } = useCerrarSesion();
    apretar = cerrarSesion;
    return (
      <>
        <button type="button" disabled={saliendo} onClick={() => void cerrarSesion()}>
          Salir
        </button>
        {confirmacion}
      </>
    );
  }
  function Marco() {
    const [hojaPuesta, setHojaPuesta] = useState(true);
    return (
      <>
        <Salir />
        {hojaPuesta && <SesionVencida />}
        <button type="button" onClick={() => setHojaPuesta((v) => !v)}>
          Otro marco
        </button>
      </>
    );
  }
  const anotar = () =>
    conLibreta({ clave: "k1", operacion: "crear_gasto", args: {} }, async () => ({ error: { code: "" } }));

  it("salida voluntaria: los pedidos sin sesión no abren la hoja; al volver a entrar, sí", async () => {
    signOut.mockImplementation(async () => {
      avisarSesionVencida();
      sesion = null;
      return { error: null };
    });
    await montar(<Marco />);
    await act(async () => apretar());
    await vencer();
    expect(hoja()).toBeNull();
    // Entrar sin recargar: el marco se monta de nuevo.
    await clic("Otro marco");
    sesion = { user: PERSONA };
    await clic("Otro marco");
    await vencer();
    expect(hoja()).not.toBeNull();
  });

  it("si la salida falla, el aviso se prende de nuevo y no se borra nada", async () => {
    signOut.mockRejectedValue(new TypeError("Failed to fetch"));
    await montar(<Marco />);
    await anotar();
    await act(async () => apretar());
    await clic("Cerrar sesión");
    await vencer();
    expect(hoja()).not.toBeNull();
    expect(leerPendientes("u1")).toHaveLength(1);
  });

  // Simula el único caso de auth-js 2.112 en que la sesión queda en las
  // cookies: el token venció y el refresco falla por la red. `signOut` devuelve
  // ese error sin borrar nada y `getSession` contesta sin sesión y CON error.
  // (Con un error del servidor de `signOut`, auth-js borra la sesión igual.)
  it("si la sesión sigue después de salir, no se borra nada", async () => {
    const sinRed = { name: "AuthRetryableFetchError", message: "Failed to fetch" };
    signOut.mockResolvedValue({ error: sinRed });
    await montar(<Marco />);
    await anotar();
    getSession.mockResolvedValue({ data: { session: null }, error: sinRed });
    await act(async () => apretar());
    await clic("Cerrar sesión");
    expect(leerPendientes("u1")).toHaveLength(1);
    expect(replace).not.toHaveBeenCalled();
    getSession.mockReset().mockImplementation(async () => ({ data: { session: sesion }, error: null }));
  });

  it.each([
    ["bien", null],
    ["con error", { message: "boom" }],
  ])("una salida que termina después de los 20 s (%s) no borra ni navega", async (_, error) => {
    let terminar!: () => void;
    signOut.mockImplementation(
      () =>
        new Promise((resolver) => {
          terminar = () => {
            sesion = null;
            resolver({ error });
          };
        }),
    );
    await montar(<Marco />);
    vi.useFakeTimers();
    await act(async () => void apretar());
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    expect(boton("Salir").disabled).toBe(false);
    await anotar();
    await act(async () => terminar());
    expect(leerPendientes("u1")).toHaveLength(1);
    expect(replace).not.toHaveBeenCalled();
    await vencer();
    expect(hoja()).not.toBeNull();
  });

  it("con guardados sin confirmar pregunta; cancelar no sale, aceptar borra", async () => {
    await montar(<Marco />);
    await anotar();
    await act(async () => apretar());
    expect(document.body.textContent).toContain("Tenés guardados sin confirmar.");
    await clic("Cancelar");
    expect(signOut).not.toHaveBeenCalled();
    await act(async () => apretar());
    await clic("Cerrar sesión");
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(leerPendientes("u1")).toEqual([]);
  });
});
