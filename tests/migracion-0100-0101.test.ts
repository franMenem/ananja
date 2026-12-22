import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Guardas de texto; el comportamiento se prueba con scripts/sql/probar.sh.
const leer = (nombre: string) =>
  readFileSync(join(process.cwd(), "supabase/migrations", nombre), "utf8")
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");

const reabrir = leer("0100_feria_reabrir_controla_deposito.sql");
const egreso = leer("0101_egreso_manual_nombra_pedidos.sql");
const candado = "perform pg_advisory_xact_lock(hashtext('ananja:deposito'));";

describe.each([
  ["0100", reabrir, "feria_reabrir_participacion", "(uuid, uuid)", "authenticated, service_role"],
  ["0101", egreso, "registrar_egreso_manual", "(uuid, text, jsonb, text, boolean)", "authenticated"],
])("migración %s (redefine sin cambiar firma ni permisos)", (_, sql, nombre, firma, roles) => {
  it(`${nombre}: create or replace, candado una vez y mismos permisos`, () => {
    expect(sql).toContain(`create or replace function public.${nombre}(`);
    expect(sql).not.toMatch(/\bdrop\b/i);
    expect(sql.split(candado)).toHaveLength(2);
    expect(sql).toContain("security definer\n set search_path = public\n");
    expect(sql).toContain(`revoke all on function public.${nombre}${firma} from public, anon;`);
    expect(sql).toContain(`grant execute on function public.${nombre}${firma} to ${roles};`);
  });
});

describe("migración 0100 (reabrir la feria controla el depósito)", () => {
  it("mide después del candado y antes de escribir, y controla al final", () => {
    const antes = reabrir.indexOf("into v_antes");
    const control = reabrir.indexOf("raise exception 'DEPOSITO_SIN_BOTELLAS'");
    expect(reabrir.indexOf(candado)).toBeLessThan(antes);
    expect(antes).toBeLessThan(reabrir.indexOf("delete from ventas_revendedor"));
    expect(reabrir.indexOf("raise exception 'STOCK_REVENDEDOR_INSUFICIENTE'")).toBeLessThan(control);
    expect(reabrir.indexOf("insert into movimientos_stock (")).toBeLessThan(control);
  });
});

describe("migración 0101 (la salida manual nombra todos los pedidos)", () => {
  it("suma faltantes al detalle sin sacar las claves de antes", () => {
    for (const clave of ["'lote_id'", "'producto_id'", "'disponible'", "'faltantes'"]) {
      expect(egreso).toContain(clave);
    }
    expect(egreso.indexOf("end loop;\n\n    if jsonb_array_length(v_faltantes) > 0")).toBeGreaterThan(-1);
  });
});
