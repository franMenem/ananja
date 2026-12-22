import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Guardas de texto; el comportamiento se prueba con scripts/sql/probar.sh.
const leer = (nombre: string) =>
  readFileSync(join(process.cwd(), "supabase/migrations", nombre), "utf8")
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");

const entregas = leer("0096_entregas_eliminar_corregir.sql");
const venta = leer("0097_editar_venta_conserva_vendedor.sql");

describe("migración 0096 (eliminar y corregir entregas)", () => {
  it("es aditiva y no usa placeholders", () => {
    expect(entregas).not.toMatch(/create or replace|\bdrop\b|__SCHEMA__/);
    expect(entregas).not.toContain("search_path = 'public'");
  });

  for (const [nombre, firma] of [
    ["eliminar_entrega_revendedor", "(uuid)"],
    ["corregir_entrega_revendedor", "(uuid, date, jsonb, jsonb)"],
  ]) {
    it(`${nombre}: solo admin, security definer, sin acceso anónimo`, () => {
      const inicio = entregas.indexOf(`create function public.${nombre}(`);
      const cuerpo = entregas.slice(inicio, entregas.indexOf("$$;", inicio));
      expect(cuerpo).toContain("security definer");
      expect(cuerpo).toMatch(/if not public\.es_admin\(\) then\s+raise exception 'NO_AUTORIZADO';/);
      expect(entregas).toContain(`revoke all on function public.${nombre}${firma} from public, anon;`);
      expect(entregas).toContain(`grant execute on function public.${nombre}${firma} to authenticated;`);
    });
  }

  it("la ayuda interna y la tabla de archivo quedan cerradas", () => {
    expect(entregas).toContain("revoke all on function public.entrega_saldos(uuid, jsonb) from public, anon, authenticated;");
    expect(entregas).toContain("alter table public.entregas_borradas enable row level security;");
    expect(entregas).toContain("revoke all on table public.entregas_borradas from anon, authenticated;");
    expect(entregas).toContain("grant select on table public.entregas_borradas to authenticated;");
  });
});

describe("migración 0097 (editar venta conserva vendedor)", () => {
  it("misma firma y no reasigna el vendedor de la venta", () => {
    expect(venta).toContain("CREATE OR REPLACE FUNCTION public.actualizar_comprobante(");
    expect(venta).not.toMatch(/\b(grant|revoke|drop)\b/i);
    const update = venta.slice(venta.indexOf("update comprobantes set"), venta.indexOf("where id = p_comprobante_id;", venta.indexOf("update comprobantes set")));
    expect(update).not.toContain("vendedor_id");
  });
});
