// Toda acción de una hoja de `useConfirmacion` tiene que LANZAR ante un corte
// (`lanzarSiEsCorte`): si lo traduce, la hoja dice "No se pudo" cuando no se
// sabe si se hizo. Se mira el texto de cada llamada `.confirmar(...)`.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const RAIZ = process.cwd();

/** La tiene otro cambio en curso; sumar acá solo con un motivo. */
const SIN_REVISAR = new Set(["components/revendedores/corregir-entrega-form.tsx"]);

function archivos(carpeta: string): string[] {
  return readdirSync(join(RAIZ, carpeta), { withFileTypes: true }).flatMap((entrada) => {
    const ruta = `${carpeta}/${entrada.name}`;
    if (entrada.isDirectory()) return archivos(ruta);
    return /\.tsx?$/.test(entrada.name) ? [ruta] : [];
  });
}

/** El texto de cada `.confirmar(` hasta su paréntesis de cierre. */
function llamadasAConfirmar(texto: string): string[] {
  return [...texto.matchAll(/\.confirmar\(/g)].map((m) => {
    let abiertos = 0;
    let fin = m.index + m[0].length - 1;
    do {
      if (texto[fin] === "(") abiertos += 1;
      if (texto[fin] === ")") abiertos -= 1;
      fin += 1;
    } while (abiertos > 0 && fin < texto.length);
    return texto.slice(m.index, fin);
  });
}

/** La acción puede estar escrita ahí mismo o ser una función del componente. */
function trataElCorte(llamada: string, texto = ""): boolean {
  if (/\blanzarSiEsCorte\(/.test(llamada)) return true;
  const nombre = llamada.match(/^\.confirmar\((\w+)\s*[,)]/)?.[1];
  const cuerpo = nombre && texto.match(new RegExp(`\\n( *)async function ${nombre}\\(.*?\\n\\1}`, "s"))?.[0];
  return !!cuerpo && /\blanzarSiEsCorte\(/.test(cuerpo);
}

describe("hojas de useConfirmacion ante un corte", () => {
  it("la búsqueda distingue la que lo trata de la que no", () => {
    const [con, sin] = llamadasAConfirmar(
      'a.confirmar(async () => { lanzarSiEsCorte(f(x)); return null; }); b.confirmar(async () => g("(x)"));',
    );
    expect(trataElCorte(con)).toBe(true);
    expect(trataElCorte(sin)).toBe(false);

    const funcion = (cuerpo: string) => `\n  async function borrar() {\n    ${cuerpo}\n  }\n  function otra() { lanzarSiEsCorte(e); }`;
    expect(trataElCorte(".confirmar(borrar)", funcion("lanzarSiEsCorte(e);"))).toBe(true);
    expect(trataElCorte(".confirmar(borrar)", funcion("return null;"))).toBe(false);
  });

  it("todas las acciones lanzan ante un corte", () => {
    const usan = ["app", "components"]
      .flatMap(archivos)
      .filter((ruta) => !SIN_REVISAR.has(ruta) && ruta !== "components/ui/use-confirmacion.ts")
      .map((ruta) => ({ ruta, texto: readFileSync(join(RAIZ, ruta), "utf8") }))
      .filter(({ texto }) => /\buseConfirmacion\(\)/.test(texto));

    expect(usan.length).toBeGreaterThan(10);
    const sinTratar = usan
      .filter(({ texto }) => {
        const llamadas = llamadasAConfirmar(texto);
        return llamadas.length === 0 || !llamadas.every((llamada) => trataElCorte(llamada, texto));
      })
      .map(({ ruta }) => ruta);
    expect(sinTratar).toEqual([]);
  });
});
