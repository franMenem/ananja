// @vitest-environment jsdom
// Clave contra duplicados y corte sin resolver. Datos inventados.
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado, type ClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useFotoSubida } from "@/components/ui/use-foto-subida";
import { EN_VENTAS, MENSAJE_CORTE_EDITADO, MENSAJE_CORTE_REINTENTAR } from "@/lib/dominio/corte";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Envio = { cantidad: number };
type Api = ClaveGuardado<Envio, string>;

const CORTE = { code: "", message: "TypeError" };
const YA = { code: "P0001", message: "OPERACION_YA_GUARDADA" };

let root: Root | null = null;
const ultimo: { api: Api | null } = { api: null };
function Arnes({ alRenderizar }: { alRenderizar: (a: Api) => void }) {
  const a = useClaveGuardado<Envio, string>();
  useEffect(() => alRenderizar(a));
  return null;
}
const c = () => ultimo.api!;
function montar() {
  root = createRoot(document.createElement("div"));
  act(() => root!.render(createElement(Arnes, { alRenderizar: (a: Api) => { ultimo.api = a; } })));
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function mandar(error: { code: string; message: string } | null, envio: Envio = { cantidad: 1 }) {
  let clave = "";
  act(() => {
    clave = c().clave();
    c().recibir(error, envio, EN_VENTAS);
  });
  return clave;
}

describe("useClaveGuardado", () => {
  it("la clave es estable hasta un éxito", () => {
    montar();
    let a = "", b = "";
    act(() => {
      a = c().clave();
      c().editar();
      b = c().clave();
    });
    expect(a).toBe(b);
    mandar(null);
    act(() => {
      b = c().clave();
    });
    expect(b).not.toBe(a);
  });

  it("corte: reintenta exactamente lo enviado, con la misma clave", () => {
    montar();
    const envio = { cantidad: 3 };
    const clave = mandar(CORTE, envio);
    expect(c().envioAReintentar()).toBe(envio);
    expect(c().reintentar).toBe(true);
    expect(c().ofrecerCargarOtro).toBe(true);
    expect(c().error).toEqual({ mensaje: MENSAJE_CORTE_REINTENTAR, lugar: EN_VENTAS });
    expect(c().clave()).toBe(clave);
  });

  it("editar tras un corte: se arma de nuevo y el corte sigue", () => {
    montar();
    const clave = mandar(CORTE);
    act(() => c().editar());
    expect(c().envioAReintentar()).toBeNull();
    expect(c().reintentar).toBe(false);
    expect(c().cortePendiente).toBe(true);
    expect(c().error?.mensaje).toBe(MENSAJE_CORTE_EDITADO);
    expect(c().clave()).toBe(clave);
  });

  it.each(["42501", "PGRST301"])("un %s tras un corte lo deja pendiente", (code) => {
    montar();
    mandar(CORTE);
    mandar({ code, message: "x" }, { cantidad: 9 });
    expect(c().envioAReintentar()).toEqual({ cantidad: 1 });
  });

  it("un error de negocio resuelve el corte sin cambiar la clave", () => {
    montar();
    const clave = mandar(CORTE);
    mandar({ code: "P0001", message: "STOCK_INSUFICIENTE" });
    expect(c().cortePendiente).toBe(false);
    expect(c().error).toBeNull();
    expect(c().clave()).toBe(clave);
  });

  it("cerrar y reabrir: con corte conserva todo; sin corte limpia", () => {
    montar();
    act(() => c().guardarBorrador("cuatro"));
    const clave = mandar(CORTE);
    let limpio = true;
    act(() => {
      limpio = c().cerrar();
    });
    expect(limpio).toBe(false);
    expect(c().borrador).toBe("cuatro");
    expect(c().clave()).toBe(clave);
    mandar({ code: "P0001", message: "OTRO" });
    act(() => {
      limpio = c().cerrar();
    });
    expect(limpio).toBe(true);
    expect(c().borrador).toBeNull();
    expect(c().estado.clave).toBeNull();
  });

  it("Cargar otro tras un corte vacía y renueva", () => {
    montar();
    const vaciar = vi.fn();
    const clave = mandar(CORTE);
    act(() => c().cargarOtro(vaciar));
    expect(vaciar).toHaveBeenCalledTimes(1);
    expect(c().cortePendiente).toBe(false);
    act(() => void expect(c().clave()).not.toBe(clave));
  });

  it("ya guardada: la clave queda hasta Cargar otro, que deja lo escrito", () => {
    montar();
    const vaciar = vi.fn();
    act(() => c().guardarBorrador("cinco"));
    mandar(CORTE);
    const clave = mandar(YA);
    expect(c().cortePendiente).toBe(false);
    expect(c().error?.mensaje).toBe(
      "El primer intento sí se había guardado, con lo que habías puesto antes. Abrí Ventas para corregirlo.",
    );
    expect(c().clave()).toBe(clave);
    act(() => c().cargarOtro(vaciar));
    expect(vaciar).not.toHaveBeenCalled();
    expect(c().borrador).toBe("cinco");
    expect(c().error).toBeNull();
    act(() => void expect(c().clave()).not.toBe(clave));
  });

  it("fijar: el valor armado al primer envío no cambia hasta renovar", () => {
    montar();
    act(() => void c().clave());
    expect(c().fijar("cuando", () => 1)).toBe(1);
    expect(c().fijar("cuando", () => 2)).toBe(1);
    act(() => c().renovar());
    expect(c().fijar("cuando", () => 2)).toBe(2);
  });
});

describe("ErrorDeGuardado con clave", () => {
  async function dibujar(props: Parameters<typeof ErrorDeGuardado>[0]) {
    const el = document.createElement("div");
    const r = createRoot(el);
    act(() => r.render(<ErrorDeGuardado {...props} />));
    return el;
  }
  const guardado = { error: { mensaje: "corte", lugar: EN_VENTAS }, ofrecerCargarOtro: true };

  it("muestra el corte, el link y Cargar otro", async () => {
    const otro = vi.fn();
    const el = await dibujar({ error: null, guardado, onCargarOtro: otro });
    expect(el.textContent).toContain("corte");
    expect(el.querySelector("a")!.getAttribute("href")).toBe("/comprobantes");
    act(() => el.querySelector("button")!.click());
    expect(otro).toHaveBeenCalled();
  });

  it("una validación tapa el mensaje pero conserva el link y el botón", async () => {
    const el = await dibujar({ error: { mensaje: "Revisá el monto." }, guardado, onCargarOtro: () => {} });
    expect(el.textContent).toContain("Revisá el monto.");
    expect(el.textContent).not.toContain("corte");
    expect(el.querySelector("a")).not.toBeNull();
    expect(el.querySelector("button")).not.toBeNull();
  });

  it("mientras envía no muestra nada del corte", async () => {
    const el = await dibujar({ error: null, guardado, ocupado: true, onCargarOtro: () => {} });
    expect(el.innerHTML).toBe("");
  });
});

describe("useFotoSubida", () => {
  it("el mismo archivo no se sube dos veces", async () => {
    let subir!: ReturnType<typeof useFotoSubida>;
    function Foto({ listo }: { listo: (s: typeof subir) => void }) {
      const s = useFotoSubida();
      useEffect(() => listo(s));
      return null;
    }
    root = createRoot(document.createElement("div"));
    act(() => root!.render(<Foto listo={(s) => { subir = s; }} />));
    const subida = vi.fn(async () => `ruta-${subida.mock.calls.length}`);
    const archivo = new File(["x"], "a.png");
    expect(await subir(archivo, subida)).toBe("ruta-1");
    expect(await subir(archivo, subida)).toBe("ruta-1");
    expect(await subir(new File(["y"], "b.png"), subida)).toBe("ruta-2");
  });
});
