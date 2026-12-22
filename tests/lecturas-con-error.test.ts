// Las lecturas que usan la ficha, la lista de revendedoras y `/mi` tienen que
// distinguir "no se pudo leer" de "no hay". Datos inventados.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  leerDeudaVendedor,
  leerVendedorPorId,
  listarPersonasPorIds,
  obtenerDeudaVendedor,
  obtenerVendedorPorId,
} from "@/lib/data/revendedores";
import { leerMiEncargado, obtenerMiEncargado, obtenerResumenRevendedor } from "@/lib/revendedores";
import type { Database } from "@/lib/types";

type Respuesta = { data: unknown; error: { message: string } | null };

/** Cliente falso: toda consulta o RPC devuelve la misma respuesta. */
function clienteCon(respuesta: Respuesta) {
  const q = {
    select: () => q,
    eq: () => q,
    in: () => q,
    maybeSingle: () => q,
    then: (ok: (r: Respuesta) => unknown) => Promise.resolve(respuesta).then(ok),
  };
  return { from: () => q, rpc: () => q } as unknown as SupabaseClient<Database>;
}

const conError = clienteCon({ data: null, error: { message: "falló" } });
const sinFila = clienteCon({ data: null, error: null });

const lecturas: [string, (s: SupabaseClient<Database>) => Promise<{ data: unknown; error: string | null }>, unknown][] = [
  ["leerVendedorPorId", (s) => leerVendedorPorId(s, "p1"), null],
  ["leerDeudaVendedor", (s) => leerDeudaVendedor(s, "p1"), null],
  ["listarPersonasPorIds", (s) => listarPersonasPorIds(s, ["p1"]), []],
  ["obtenerResumenRevendedor", (s) => obtenerResumenRevendedor(s, "p1"), null],
  ["leerMiEncargado", (s) => leerMiEncargado(s), null],
];

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(lecturas)("%s", (_nombre, leer, vacio) => {
  it("si la consulta falla, devuelve un error con texto", async () => {
    const r = await leer(conError);
    expect(r.data).toEqual(vacio);
    expect(r.error).toMatch(/No se pudo/);
  });
  it("sin filas no es un error", async () => {
    expect(await leer(sinFila)).toEqual({ data: vacio, error: null });
  });
});

describe("las variantes sin error conservan su firma", () => {
  it("devuelven null si la consulta falla", async () => {
    expect(await obtenerVendedorPorId(conError, "p1")).toBeNull();
    expect(await obtenerDeudaVendedor(conError, "p1")).toBeNull();
    expect(await obtenerMiEncargado(conError)).toBeNull();
  });
  it("devuelven el dato si se leyó", async () => {
    const fila = clienteCon({ data: { saldo_centavos: 1234 }, error: null });
    expect(await obtenerDeudaVendedor(fila, "p1")).toBe(1234);
    const encargado = { id: "e1", nombre: "Persona Inventada" };
    expect(await obtenerMiEncargado(clienteCon({ data: [encargado], error: null }))).toEqual(encargado);
  });
});

describe("listarPersonasPorIds", () => {
  it("sin ids no consulta", async () => {
    const noUsar = {
      from: () => {
        throw new Error("no tenía que consultar");
      },
    } as unknown as SupabaseClient<Database>;
    expect(await listarPersonasPorIds(noUsar, [])).toEqual({ data: [], error: null });
  });
});
