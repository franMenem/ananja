// Lecturas secundarias de Tareas caídas: la lista sigue, con aviso, y el número
// no se informa como total. Datos inventados.
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@/lib/types";

const estado = vi.hoisted(() => ({ fallan: [] as string[] }));

const FILAS: Record<string, unknown[]> = {
  // Alguien debe (para que se lean sus ventas) y alguien tiene plata en mano.
  v_deuda_vendedor: [{ vendedor_id: "r1", nombre: "Revendedora de prueba", saldo_centavos: 5_000, entregado_centavos: 0 }],
  v_plata_en_manos: [{ tenedor_id: "r2", nombre: "Otra de prueba", total_centavos: 1_000 }],
};

function supabaseFalso() {
  return {
    from: (tabla: string) => {
      const respuesta = () =>
        estado.fallan.includes(tabla)
          ? { data: null, error: { message: "falla de prueba" } }
          : { data: FILAS[tabla] ?? [], error: null };
      const consulta: Record<string, unknown> = {
        then: (ok: (r: unknown) => unknown, mal?: (e: unknown) => unknown) =>
          Promise.resolve(respuesta()).then(ok, mal),
      };
      for (const m of ["select", "eq", "gt", "in", "is", "not", "order", "range", "limit"]) {
        consulta[m] = () => consulta;
      }
      return consulta;
    },
  } as unknown as SupabaseClient<Database>;
}

vi.mock("@/lib/sesion-actual", () => ({ sesionActual: async () => ({ userId: "u", vendedor: { id: "yo" } }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => supabaseFalso() }));

import { GET } from "@/app/api/tareas-count/route";
import { cargarFuentesTareas } from "@/lib/data/tareas";

const leer = () => cargarFuentesTareas(supabaseFalso(), { miVendedorId: "yo", hoy: "2026-10-10" });

beforeEach(() => {
  estado.fallan = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cargarFuentesTareas con lecturas secundarias caídas", () => {
  it("todo leído: sin aviso y el globito recibe el número", async () => {
    const fuentes = await leer();
    expect(fuentes.aviso).toBeNull();
    expect(fuentes.completas).toBe(true);
    expect((await GET()).status).toBe(200);
  });

  it.each([
    ["pagos_revendedor", "los pagos por confirmar"],
    ["depositos_informados", "los depósitos avisados"],
    ["ventas_revendedor", "las deudas viejas"],
  ])("%s: aviso, faltan tareas y el globito no informa número", async (tabla, que) => {
    estado.fallan = [tabla];
    const fuentes = await leer();
    expect(fuentes.aviso).toContain(que);
    expect(fuentes.completas).toBe(false);
    expect(fuentes.plataEnManos).toHaveLength(1);
    expect((await GET()).status).toBe(500);
  });

  it("la antigüedad de la plata en mano: aviso, pero el número está completo", async () => {
    estado.fallan = ["cobros"];
    const fuentes = await leer();
    expect(fuentes.aviso).toContain("desde cuándo está la plata en mano");
    expect(fuentes.completas).toBe(true);
    expect((await GET()).status).toBe(200);
  });

  it("varias a la vez se nombran juntas", async () => {
    estado.fallan = ["pagos_revendedor", "depositos_informados"];
    expect((await leer()).aviso).toContain("los pagos por confirmar ni los depósitos avisados");
  });
});
