// Una consulta que falla al armar "De qué pedido es" devuelve error, no una
// lista vacía. Datos inventados.
import { describe, expect, it, vi } from "vitest";

import { leerLineasPorLote } from "@/lib/data/plata-por-lote";

function falso(respuestas: Record<string, { data: unknown; error: { message: string } | null }>) {
  return {
    from(tabla: string) {
      const respuesta = respuestas[tabla] ?? { data: [], error: null };
      const consulta: unknown = new Proxy(
        {},
        {
          get: (_, clave) =>
            clave === "then"
              ? (ok: (v: unknown) => unknown) => Promise.resolve(respuesta).then(ok)
              : () => consulta,
        },
      );
      return consulta;
    },
    rpc: async () => ({ data: [], error: null }),
  } as never;
}

describe("leerLineasPorLote", () => {
  it("sin rendiciones es una lista vacía sin error", async () => {
    await expect(leerLineasPorLote(falso({}), "p1")).resolves.toEqual({ data: [], error: null });
  });

  it("si falla una consulta devuelve data null y el aviso", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const supabase = falso({ rendiciones: { data: null, error: { message: "falla" } } });
    await expect(leerLineasPorLote(supabase, "p1")).resolves.toEqual({
      data: null,
      error: "No se pudo calcular de qué pedido es.",
    });
  });
});
