import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Guardas de texto; el comportamiento se prueba con scripts/sql/probar.sh.
const ruta = (nombre: string) => join(process.cwd(), "supabase/migrations", nombre);
const sinComentarios = (sql: string) =>
  sql
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
const leer = (nombre: string) => sinComentarios(readFileSync(ruta(nombre), "utf8"));
const renderMiel = (nombre: string) =>
  sinComentarios(
    execFileSync(
      "node",
      ["supabase/render.mjs", "--schema", "miel", "--bucket", "comprobantes-miel", ruta(nombre)],
      { encoding: "utf8" },
    ),
  );

const guardar = leer("0102_guardar_una_vez.sql");
const faltantes = leer("0103_faltantes_venta_entrega.sql");

describe("migración 0102 (guardar una vez)", () => {
  it("solo agrega: una tabla y una función", () => {
    expect(guardar.match(/create (or replace )?function [\w.]+/g)).toEqual([
      "create function public.guardar_una_vez",
    ]);
    expect(guardar).not.toMatch(/\b(drop|create or replace)\b/i);
  });

  it("cierra la tabla y deja ejecutar solo a authenticated", () => {
    const firma = "public.guardar_una_vez(uuid, text, jsonb)";
    expect(guardar).toContain("alter table public.operaciones enable row level security;");
    expect(guardar).toContain("revoke all on table public.operaciones from public, anon, authenticated;");
    expect(guardar).not.toContain("create policy");
    expect(guardar).toContain("security definer\n set search_path = public\n");
    expect(guardar).toContain(`revoke all on function ${firma} from public, anon, service_role;`);
    expect(guardar).toContain(`grant execute on function ${firma} to authenticated;`);
  });

  it("la lista fija tiene las 24 operaciones", () => {
    const lista = guardar.match(/c_operaciones constant text\[\] := array\[([\s\S]*?)\];/)![1];
    const nombres = [...lista.matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(new Set(nombres).size).toBe(24);
    expect(nombres).toHaveLength(24);
    expect(nombres).not.toContain("registrar_carga_revendedor");
  });

  it("para otro schema no queda nada atado a public", () => {
    const miel = renderMiel("0102_guardar_una_vez.sql");
    expect(miel).toContain("set search_path = miel\n");
    expect(miel).not.toContain("public.");
    expect(miel).not.toContain("'public'");
  });
});

describe.each([
  ["crear_comprobante", "(bigint, medio_pago, text, date, text, estado_ocr, bigint, jsonb, boolean, uuid, bigint)"],
  [
    "actualizar_comprobante",
    "(uuid, bigint, medio_pago, text, date, text, estado_ocr, bigint, jsonb, boolean, uuid, bigint)",
  ],
  ["registrar_entrega_revendedor", "(uuid, text, date, text, jsonb, boolean, uuid)"],
])("migración 0103: %s", (nombre, firma) => {
  const desde = faltantes.indexOf(`create or replace function public.${nombre}(`);
  const cuerpo = faltantes.slice(desde, faltantes.indexOf("$function$;", desde));

  it("se redefine sin cambiar firma ni permisos", () => {
    expect(desde).toBeGreaterThan(-1);
    expect(faltantes).not.toMatch(/\bdrop\b/i);
    expect(cuerpo).toContain("security definer\n set search_path = public\n");
    expect(cuerpo.split("pg_advisory_xact_lock(hashtext('ananja:deposito'))")).toHaveLength(2);
    expect(faltantes).toContain(`revoke all on function public.${nombre}${firma} from public, anon;`);
    expect(faltantes).toContain(
      `grant execute on function public.${nombre}${firma} to authenticated, service_role;`,
    );
  });

  it("lanza las faltas recién al terminar el bucle", () => {
    const fin = cuerpo.indexOf("end loop;\n\n  if jsonb_array_length(v_faltantes) > 0");
    expect(fin).toBeGreaterThan(-1);
    expect(cuerpo.indexOf("raise exception 'STOCK_LOTE_INSUFICIENTE'")).toBeGreaterThan(fin);
    expect(cuerpo.indexOf("raise exception 'STOCK_INSUFICIENTE'")).toBeGreaterThan(fin);
  });
});
