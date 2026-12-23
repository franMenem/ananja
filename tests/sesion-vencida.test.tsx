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
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { getSession, getUser, signInWithPassword: signIn, signOut } }),
}));
const leerVendedor = vi.fn<() => Promise<{ id: string; nombre: string } | null>>();
vi.mock("@/lib/rol-vendedor", () => ({ obtenerVendedorPorUserId: () => leerVendedor() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, refresh: () => {} }) }));
vi.mock("@/lib/push-client", () => ({ olvidarReenlacePush: () => {} }));

import { SesionVencida } from "@/components/auth/sesion-vencida";
import { useCerrarSesion } from "@/components/auth/usar-cerrar-sesion";
import { BottomSheet } from "@/components/bottom-sheet";
import { useCarga, type ResultadoCarga } from "@/components/ui/use-carga";
import { MENSAJE_SIN_CONEXION } from "@/components/ui/use-confirmacion";
import { conLibreta, leerPendientes } from "@/lib/guardados-pendientes";
import { avisarSesionRecuperada, avisarSesionVencida, recordarPersona } from "@/lib/sesion-vencida";
import { resetVendedorActualCache, useVendedorActual } from "@/lib/vendedor-actual";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const irA = vi.fn();
let root: Root | null = null;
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
  vi.stubGlobal("location", { assign: irA });
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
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

  async function montarHoja() {
    const el = document.body.appendChild(document.createElement("div"));
    const otra = createRoot(el);
    await act(async () => otra.render(createElement(SesionVencida)));
  }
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

  it("si la sesión sigue después de salir, no se borra nada", async () => {
    signOut.mockResolvedValue({ error: { message: "sin red" } });
    await montar(<Marco />);
    await anotar();
    await act(async () => apretar());
    await clic("Cerrar sesión");
    expect(leerPendientes("u1")).toHaveLength(1);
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
