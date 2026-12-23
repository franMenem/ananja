// Límite de tiempo y llamada a `guardar_una_vez`. Datos inventados.
import { afterEach, describe, expect, it, vi } from "vitest";

import { conLimite, esRespuestaCorte } from "@/lib/con-limite";
import { guardarUnaVez, OPERACIONES_UNA_VEZ, resuelveCorte, resultadoDeGuardar } from "@/lib/guardar-una-vez";

/** Como el constructor de supabase-js: manda un pedido por cada `.then`. */
function constructor(respuesta: () => Promise<unknown>) {
  const envios = { n: 0 };
  const pedido = {
    then(ok: (v: unknown) => unknown, mal?: (e: unknown) => unknown) {
      envios.n += 1;
      return respuesta().then(ok, mal);
    },
  } as PromiseLike<unknown>;
  return { pedido, envios };
}

const cliente = (rpc: unknown) => ({ rpc }) as never;
const ARGS = { p_nombre: "Persona inventada" };

afterEach(() => vi.useRealTimers());

describe("conLimite", () => {
  it("manda una sola vez", async () => {
    const { pedido, envios } = constructor(async () => ({ data: 1, error: null }));
    expect(await conLimite(pedido)).toEqual({ data: 1, error: null });
    expect(envios.n).toBe(1);
  });

  it("si vence devuelve un corte, con un solo envío, e ignora lo que llega tarde", async () => {
    vi.useFakeTimers();
    let llegar!: (v: unknown) => void;
    const { pedido, envios } = constructor(() => new Promise((r) => (llegar = r)));
    const resultado = conLimite(pedido);
    await vi.advanceTimersByTimeAsync(20_000);
    const r = await resultado;
    expect(esRespuestaCorte(r)).toBe(true);
    expect(r).toMatchObject({ data: null, error: { code: "" } });
    llegar({ data: 1, error: null });
    expect(envios.n).toBe(1);
  });

  it("si lanza devuelve un corte", async () => {
    const r = await conLimite(Promise.reject(new Error("red")));
    expect(r).toMatchObject({ data: null, error: { code: "", message: "red" } });
  });
});

describe("guardarUnaVez", () => {
  it("llama al envoltorio con la clave, la operación y los argumentos", async () => {
    const rpc = vi.fn(async () => ({ data: { id: "c1" }, error: null }));
    const r = await guardarUnaVez(cliente(rpc), "clave-1", "crear_cliente", ARGS);
    expect(rpc).toHaveBeenCalledWith("guardar_una_vez", { p_clave: "clave-1", p_operacion: "crear_cliente", p_args: ARGS });
    expect(r).toEqual({ data: { id: "c1" }, error: null });
  });

  it("el error de la base sale tal cual", async () => {
    const error = { message: "MONTO_INVALIDO", code: "P0001", details: "d", hint: "h" };
    const r = await guardarUnaVez(cliente(async () => ({ data: null, error })), "c", "crear_cliente", ARGS);
    expect(r.error).toEqual(error);
  });

  it("57014 se trata como corte", async () => {
    const r = await guardarUnaVez(
      cliente(async () => ({ data: null, error: { message: "canceling", code: "57014" } })),
      "c",
      "crear_cliente",
      ARGS,
    );
    expect(r.error?.code).toBe("");
  });

  it.each([
    ["lanza al llamar", () => { throw new Error("x"); }],
    ["rechaza", () => Promise.reject(new Error("x"))],
  ])("si %s no lanza: es un corte", async (_, rpc) => {
    const r = await guardarUnaVez(cliente(rpc), "c", "crear_cliente", ARGS);
    expect(r.error?.code).toBe("");
  });

  it("vence a los 20 s", async () => {
    vi.useFakeTimers();
    const r = guardarUnaVez(cliente(() => new Promise(() => {})), "c", "crear_cliente", ARGS);
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await r).error?.code).toBe("");
  });

  it("son 24 operaciones distintas", () => {
    expect(new Set(OPERACIONES_UNA_VEZ).size).toBe(24);
  });
});

describe("qué error resuelve un corte", () => {
  it.each(["P0001", "22P02", "22003", "23505", "23514"])("%s prueba que el primero no quedó", (code) => {
    expect(resuelveCorte({ code })).toBe(true);
  });

  it.each(["", "57014", "42501", "PGRST116", "PGRST301", "XX000", "40001"])("«%s» no prueba nada", (code) => {
    expect(resuelveCorte({ code })).toBe(false);
  });

  it("CLAVE_INVALIDA es P0001 y tampoco prueba nada", () => {
    expect(resuelveCorte({ code: "P0001", message: "CLAVE_INVALIDA" })).toBe(false);
  });

  it("clasifica la respuesta", () => {
    expect(resultadoDeGuardar(null)).toBe("exito");
    expect(resultadoDeGuardar({ code: "" })).toBe("corte");
    expect(resultadoDeGuardar({ code: "57014" })).toBe("corte");
    expect(resultadoDeGuardar({ code: "P0001", message: "OPERACION_YA_GUARDADA" })).toBe("ya_guardada");
    expect(resultadoDeGuardar({ code: "42501" })).toBe("error");
  });
});
