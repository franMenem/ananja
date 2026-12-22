import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Guardas de texto; el comportamiento se prueba con scripts/sql/probar.sh.
const leer = (nombre: string) =>
  readFileSync(join(process.cwd(), "supabase/migrations", nombre), "utf8")
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");

const deposito = leer("0098_candado_deposito.sql");
const cobro = leer("0099_cobro_bloquea_venta.sql");
const candado = "perform pg_advisory_xact_lock(hashtext('ananja:deposito'));";

const cuerpo = (nombre: string) => {
  const inicio = deposito.indexOf(`function public.${nombre}(`);
  return deposito.slice(inicio, deposito.indexOf("$function$;", inicio));
};

describe("migración 0098 (candado del depósito)", () => {
  for (const nombre of [
    "registrar_entrega_revendedor",
    "crear_comprobante",
    "actualizar_comprobante",
    "registrar_egreso_manual",
  ]) {
    it(`${nombre}: toma el candado una sola vez`, () => {
      expect(cuerpo(nombre).split(candado)).toHaveLength(2);
      expect(cuerpo(nombre)).toContain("security definer\n set search_path = public\n");
    });
  }

  it("la salida manual cambia de firma sin dejar sobrecarga ni abrir permisos", () => {
    const vieja = "public.registrar_egreso_manual(uuid, text, jsonb, text)";
    const nueva = "public.registrar_egreso_manual(uuid, text, jsonb, text, boolean)";
    expect(deposito).toContain(`drop function ${vieja};`);
    expect(deposito).toContain("p_permitir_negativo boolean DEFAULT true");
    expect(deposito).toContain(`revoke all on function ${nueva} from public, anon;`);
    expect(deposito).toContain(`grant execute on function ${nueva} to authenticated;`);
  });
});

describe("migración 0099 (cobro bloquea la venta)", () => {
  it("bloquea la venta antes de leer la deuda, sin tocar permisos ni el candado", () => {
    const bloqueo = cobro.indexOf("from comprobantes where id = p_comprobante_id for update;");
    expect(bloqueo).toBeGreaterThan(-1);
    expect(bloqueo).toBeLessThan(cobro.indexOf("from v_saldo_comprobante"));
    expect(cobro).not.toMatch(/\b(grant|revoke|drop)\b|ananja:deposito/i);
  });
});
