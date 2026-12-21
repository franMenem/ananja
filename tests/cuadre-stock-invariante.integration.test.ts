import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

import { leerHistorialStock } from "@/lib/data/movimientos-stock";
import { armarCuadre, prepararFilas, rangoPeriodo } from "@/lib/dominio/cuadre-stock";
import { hoyEnArgentina } from "@/lib/fechas";

/**
 * Integración (solo lectura) contra la base real: "Hay hoy" del cuadre de
 * `/stock/movimientos` == `v_stock_actual.stock` por tamaño, con "Todo" y con
 * "Este mes". Se saltea sin `TEST_USER_EMAIL`/`TEST_USER_PASSWORD` (mismo
 * criterio que `invariantes.integration.test.ts`). Correr con
 * `npm run test:integration`.
 */
function loadEnvLocal() {
  try {
    for (const raw of readFileSync(resolve(process.cwd(), ".env.local"), "utf-8").split("\n")) {
      const line = raw.trim();
      const eq = line.indexOf("=");
      if (!line || line.startsWith("#") || eq === -1) continue;
      const key = line.slice(0, eq).trim();
      if (!(key in process.env)) process.env[key] = line.slice(eq + 1).trim();
    }
  } catch {
    /* sin .env.local */
  }
}
loadEnvLocal();

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const EMAIL = process.env.TEST_USER_EMAIL;
const PASSWORD = process.env.TEST_USER_PASSWORD;
const hayCredenciales = Boolean(URL && KEY && EMAIL && PASSWORD);

describe.skipIf(!hayCredenciales)("Cuadre de stock vs v_stock_actual (integración)", () => {
  let supabase: SupabaseClient;
  beforeAll(async () => {
    supabase = createClient(URL as string, KEY as string);
    const { error } = await supabase.auth.signInWithPassword({ email: EMAIL as string, password: PASSWORD as string });
    if (error) throw new Error(`No se pudo autenticar: ${error.message}`);
  }, 20000);

  for (const periodo of ["todo", "mes", "anio"] as const) {
    it(`"Hay hoy" coincide con v_stock_actual (${periodo})`, async () => {
      const { data, error } = await leerHistorialStock(supabase as never);
      expect(error).toBeNull();
      const h = data!;
      const autos = new Set(h.entregas.filter((e) => e.automatica).map((e) => e.id));
      const cuadre = armarCuadre(
        prepararFilas(h.movimientos, autos),
        h.presentaciones.map((p) => p.productoId),
        rangoPeriodo(periodo, hoyEnArgentina()),
      );
      for (const fila of cuadre.filas) {
        expect(fila.hay).toBe(h.presentaciones.find((p) => p.productoId === fila.productoId)?.stock);
      }
    });
  }
});
