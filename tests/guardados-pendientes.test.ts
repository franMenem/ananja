// @vitest-environment jsdom
// La libreta de guardados sin confirmar: cada transición. Datos inventados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { conLibreta, leerPendientes, type Envio } from "@/lib/guardados-pendientes";
import { guardarUnaVez } from "@/lib/guardar-una-vez";
import { recordarPersona } from "@/lib/sesion-vencida";

const OK = null;
const CORTE = { code: "", message: "TypeError" };
const NEGOCIO_ERR = { code: "P0001", message: "STOCK_INSUFICIENTE" };
const SESION = { code: "PGRST301", message: "JWT expired" };
const YA = { code: "P0001", message: "OPERACION_YA_GUARDADA" };

type Error = { code: string; message: string } | null;

const gasto = (clave: string): Envio => ({ clave, operacion: "crear_gasto", args: { p_monto_centavos: 100 } });
const mandar = (envio: Envio, error: Error) => conLibreta(envio, async () => ({ error }));
const entradas = () => leerPendientes("u1");
const de = (clave: string) => entradas().find((e) => e.clave === clave);

beforeEach(() => {
  window.localStorage.clear();
  recordarPersona({ userId: "u1", email: null });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2020-03-01T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("libreta", () => {
  it("anota como enviado antes de mandar", async () => {
    let antes: unknown;
    await conLibreta({ ...gasto("k1"), falta: "Falta algo." }, async () => {
      antes = structuredClone(entradas());
      return { error: null };
    });
    expect(antes).toEqual([
      {
        clave: "k1",
        operacion: "crear_gasto",
        args: { p_monto_centavos: 100 },
        userId: "u1",
        desde: Date.now(),
        ultimoEnvio: Date.now(),
        estado: "enviado",
        envio: expect.any(String),
        dudoso: false,
        huboOtro: false,
        falta: "Falta algo.",
      },
    ]);
  });

  it.each([
    ["éxito", OK],
    ["ya guardada", YA],
    ["carga ya guardada", { code: "P0001", message: "CARGA_YA_GUARDADA" }],
    ["error de negocio", NEGOCIO_ERR],
    ["primer envío con la sesión vencida", SESION],
  ])("se borra: %s", async (_, error) => {
    await mandar(gasto("k1"), error);
    expect(entradas()).toEqual([]);
  });

  it.each([
    ["sin código", CORTE],
    ["cancelada por tiempo", { code: "57014", message: "canceling" }],
  ])("corte (%s): queda", async (_, error) => {
    await mandar(gasto("k1"), error);
    expect(de("k1")?.estado).toBe("corte");
  });

  it("un envío que lanza queda como corte", async () => {
    await expect(conLibreta(gasto("k1"), () => Promise.reject(new TypeError("x")))).rejects.toThrow("x");
    expect(de("k1")?.estado).toBe("corte");
  });

  it("corte y reintento con 401/42501: sigue como corte, con la hora del primero y los últimos args", async () => {
    await mandar(gasto("k1"), CORTE);
    const primero = Date.now();
    vi.advanceTimersByTime(60_000);
    await mandar({ ...gasto("k1"), args: { p_monto_centavos: 200 } }, { code: "42501", message: "permiso" });
    expect(de("k1")).toMatchObject({
      estado: "corte",
      dudoso: true,
      desde: primero,
      ultimoEnvio: Date.now(),
      args: { p_monto_centavos: 200 },
    });
  });

  it("un enviado viejo (app cerrada a mitad) + 401 sigue", async () => {
    window.localStorage.setItem(
      "ananja.guardados-pendientes.u1",
      JSON.stringify([
        { clave: "k1", operacion: "crear_gasto", args: {}, userId: "u1", desde: 1, ultimoEnvio: 1, estado: "enviado" },
      ]),
    );
    await mandar(gasto("k1"), SESION);
    expect(de("k1")?.estado).toBe("corte");
  });

  it("corte → reintento interrumpido → 401 sigue", async () => {
    await mandar(gasto("k1"), CORTE);
    // El segundo intento nunca vuelve (se cerró la app).
    void conLibreta(gasto("k1"), () => new Promise<{ error: null }>(() => {}));
    expect(de("k1")).toMatchObject({ estado: "enviado", dudoso: true });
    await mandar(gasto("k1"), SESION);
    expect(de("k1")?.estado).toBe("corte");
  });

  it("tras un error de negocio, la misma clave cuenta como primer envío", async () => {
    await mandar(gasto("k1"), NEGOCIO_ERR);
    await mandar(gasto("k1"), SESION);
    expect(entradas()).toEqual([]);
  });

  it("descartada mientras viajaba: no revive", async () => {
    await conLibreta(gasto("k1"), async () => {
      window.localStorage.clear();
      return { error: CORTE };
    });
    expect(entradas()).toEqual([]);
  });

  describe("dos envíos de la misma clave a la vez", () => {
    /** Un envío que contesta recién cuando se le dice. */
    function pendiente(clave = "k1") {
      let responder!: (error: Error) => void;
      const fin = conLibreta(gasto(clave), () => new Promise<{ error: Error }>((r) => (responder = (error) => r({ error }))));
      return async (error: Error) => {
        responder(error);
        await fin;
      };
    }

    it.each([
      ["rechazo", NEGOCIO_ERR],
      ["sesión vencida", SESION],
      ["corte", CORTE],
    ])("del viejo, %s: no toca la entrada del último", async (_, error) => {
      const viejo = pendiente();
      const nuevo = pendiente();
      const antes = structuredClone(de("k1"));
      await viejo(error);
      expect(de("k1")).toEqual(antes);
      await nuevo(CORTE);
      expect(de("k1")?.estado).toBe("corte");
    });

    it.each([
      ["éxito", OK],
      ["ya guardada", YA],
    ])("del viejo, %s: la borra, y la respuesta del último no la revive", async (_, error) => {
      const viejo = pendiente();
      const nuevo = pendiente();
      await viejo(error);
      expect(entradas()).toEqual([]);
      await nuevo(CORTE);
      expect(entradas()).toEqual([]);
    });

    it("al revés: cortado el último, el rechazo del viejo que llega después no la borra", async () => {
      const viejo = pendiente();
      const nuevo = pendiente();
      await nuevo(CORTE);
      await viejo(NEGOCIO_ERR);
      expect(de("k1")?.estado).toBe("corte");
    });

    it("el rechazo del último sí decide", async () => {
      const viejo = pendiente();
      const nuevo = pendiente();
      await nuevo(NEGOCIO_ERR);
      expect(entradas()).toEqual([]);
      await viejo(CORTE);
      expect(entradas()).toEqual([]);
    });

    it("desde otra pestaña: la respuesta vieja no pisa lo que aquella anotó", async () => {
      const viejo = pendiente();
      const deLaOtra = { ...de("k1")!, envio: "de-otra-pestania" };
      window.localStorage.setItem("ananja.guardados-pendientes.u1", JSON.stringify([deLaOtra]));
      await viejo(NEGOCIO_ERR);
      expect(de("k1")).toEqual(deLaOtra);
    });
  });

  it("una devolución y una entrega no son la misma clase", async () => {
    const entrega = (clave: string, p_tipo: string): Envio => ({
      clave,
      operacion: "registrar_entrega_revendedor",
      args: { p_vendedor_id: "r1", p_tipo },
    });
    await mandar(entrega("e1", "entrega"), CORTE);
    await mandar(entrega("d1", "devolucion"), CORTE);
    vi.advanceTimersByTime(1000);
    await mandar(entrega("d2", "devolucion"), OK);
    expect(de("e1")?.huboOtro).toBe(false);
    expect(de("d1")?.huboOtro).toBe(true);
  });

  it("huboOtro: solo en las más viejas de la misma clase", async () => {
    await mandar(gasto("k1"), CORTE);
    await mandar({ clave: "c1", operacion: "crear_cliente", args: {} }, CORTE);
    vi.advanceTimersByTime(1000);
    const lento = vi.fn();
    let responder!: (r: { error: null }) => void;
    const enCurso = conLibreta(gasto("k2"), () => new Promise<{ error: null }>((r) => (responder = r))).then(lento);
    vi.advanceTimersByTime(1000);
    await mandar(gasto("k3"), CORTE);
    responder({ error: null });
    await enCurso;
    expect(de("k1")?.huboOtro).toBe(true);
    expect(de("c1")?.huboOtro).toBe(false);
    expect(de("k3")?.huboOtro).toBe(false);
  });

  it("ya guardada de otra clave también marca", async () => {
    await mandar(gasto("k1"), CORTE);
    vi.advanceTimersByTime(1000);
    await mandar(gasto("k2"), YA);
    expect(de("k1")?.huboOtro).toBe(true);
  });

  it("Cargar movimiento cuenta como venta, entrega o pago según sus partes, por revendedora", async () => {
    const venta = (clave: string, p_vendedor_id: string): Envio => ({
      clave,
      operacion: "registrar_entrega_revendedor",
      args: { p_vendedor_id },
    });
    await mandar(venta("e1", "r1"), CORTE);
    await mandar(venta("e2", "r2"), CORTE);
    await mandar({ clave: "p1", operacion: "informar_pago_revendedor", args: {} }, CORTE);
    vi.advanceTimersByTime(1000);
    await mandar(
      {
        clave: "carga",
        operacion: "registrar_carga_revendedor",
        args: { p_vendedor_id: "r1", p_entrega: { items: [] }, p_ventas: null, p_pago: null },
      },
      OK,
    );
    expect(de("e1")?.huboOtro).toBe(true);
    expect(de("e2")?.huboOtro).toBe(false);
    expect(de("p1")?.huboOtro).toBe(false);
  });

  it("guardarUnaVez anota con el texto de lo que falta", async () => {
    const rpc = vi.fn(() => Promise.resolve({ data: null, error: CORTE }));
    const r = await guardarUnaVez(
      { rpc } as never,
      "k1",
      "registrar_entrega_revendedor",
      { p_vendedor_id: "r1", p_fecha: "2020-03-01", p_tipo: "entrega" },
      "Falta la degustación.",
    );
    expect(r.error?.code).toBe("");
    expect(de("k1")).toMatchObject({ estado: "corte", falta: "Falta la degustación." });
  });

  it("sin persona conocida no anota", async () => {
    recordarPersona(null);
    await mandar(gasto("k1"), CORTE);
    expect(window.localStorage.length).toBe(0);
  });

  it("cada persona ve lo suyo", async () => {
    await mandar(gasto("k1"), CORTE);
    recordarPersona({ userId: "u2", email: null });
    await mandar(gasto("k2"), CORTE);
    expect(entradas().map((e) => e.clave)).toEqual(["k1"]);
    expect(leerPendientes("u2").map((e) => e.clave)).toEqual(["k2"]);
  });

  it("una entrada ajena dentro de lo guardado no se muestra", () => {
    window.localStorage.setItem(
      "ananja.guardados-pendientes.u1",
      JSON.stringify([
        { clave: "k9", operacion: "crear_gasto", args: {}, userId: "u2", desde: 1, ultimoEnvio: 1, estado: "corte" },
      ]),
    );
    expect(entradas()).toEqual([]);
  });

  it("sin localStorage el guardado sigue", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("bloqueado");
    });
    const enviar = vi.fn(async () => ({ error: CORTE }));
    await expect(conLibreta(gasto("k1"), enviar)).resolves.toEqual({ error: CORTE });
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("sin lugar para escribir el guardado sigue", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("lleno");
    });
    await expect(mandar(gasto("k1"), CORTE)).resolves.toEqual({ error: CORTE });
  });

  it.each(["no es json", '{"a":1}', "[1,null,{}]"])("contenido roto (%s): se ignora y se sigue", async (roto) => {
    window.localStorage.setItem("ananja.guardados-pendientes.u1", roto);
    expect(entradas()).toEqual([]);
    await mandar(gasto("k1"), CORTE);
    expect(entradas().map((e) => e.clave)).toEqual(["k1"]);
  });
});
