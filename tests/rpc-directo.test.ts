// Las operaciones de `guardar_una_vez` no se llaman directo con `.rpc(`: sin la
// clave, repetir tras un corte carga dos veces.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { OPERACIONES_UNA_VEZ } from "@/lib/guardar-una-vez";

const RAIZ = process.cwd();
const LLAMADA = new RegExp(
  `\\brpc\\s*(?:<[^()]*>)?\\s*\\(\\s*["'\`](${OPERACIONES_UNA_VEZ.join("|")})["'\`]`,
  "g",
);

function archivos(carpeta: string): string[] {
  return readdirSync(join(RAIZ, carpeta), { withFileTypes: true }).flatMap((entrada) => {
    const ruta = `${carpeta}/${entrada.name}`;
    if (entrada.isDirectory()) return archivos(ruta);
    return /\.(ts|tsx)$/.test(entrada.name) ? [ruta] : [];
  });
}

const llamadas = (texto: string) => [...texto.matchAll(LLAMADA)].map((m) => m[1]);

describe("rpc directo de las operaciones con clave", () => {
  it("la búsqueda ve el nombre en otra línea", () => {
    expect(llamadas('supabase.rpc(\n  "crear_gasto",\n  datos)')).toEqual(["crear_gasto"]);
  });

  it("no queda ninguna", () => {
    const encontradas = ["app", "components", "lib"]
      .flatMap(archivos)
      .flatMap((ruta) => llamadas(readFileSync(join(RAIZ, ruta), "utf8")).map((op) => `${ruta} ${op}`));
    expect(encontradas).toEqual([]);
  });
});
