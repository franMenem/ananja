// Toda tabla con primera columna fija va dentro de un contenedor `isolate`: sin
// eso, su `z-10` se pinta encima del encabezado sticky de la app al bajar.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const archivos = ["app", "components"].flatMap((carpeta) =>
  readdirSync(carpeta, { recursive: true, encoding: "utf8" })
    .filter((ruta) => ruta.endsWith(".tsx"))
    .map((ruta) => join(carpeta, ruta)),
);

/** Divs con scroll horizontal que envuelven directamente una tabla (no los gráficos). */
const CONTENEDOR = /<div className="[^"\n]*overflow-x-auto[^"\n]*">\s*(?:\{children\}|<table)/g;

describe("primera columna fija", () => {
  it("cada scroll horizontal de tabla está aislado", () => {
    const sinAislar = archivos.filter((ruta) =>
      (readFileSync(ruta, "utf8").match(CONTENEDOR) ?? []).some((c) => !c.includes("isolate")),
    );
    expect(sinAislar).toEqual([]);
  });

  it("el contenedor común también", () => {
    expect(readFileSync("components/ui/tabla.tsx", "utf8")).toContain('className="isolate -mx-4 overflow-x-auto');
  });
});
