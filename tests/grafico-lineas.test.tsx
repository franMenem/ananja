// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { GraficoLineas, type SerieLinea } from "@/components/graficos/grafico-lineas";
import { formatCentavos } from "@/lib/money";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** `matchMedia` simulado (el eje X lo usa): entiende solo `max-width`. */
function conViewport(ancho: number) {
  window.matchMedia = ((consulta: string) => ({
    matches: ancho <= Number(/max-width:\s*([\d.]+)px/.exec(consulta)?.[1]),
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

// Los 12 meses con monto distinto en cada año; el máximo es mayo.
const serie = (anio: number, base: number): SerieLinea => ({
  etiqueta: String(anio),
  valores: Array.from({ length: 12 }, (_, m) => base + (m === 4 ? 5000 : m) * 100),
  color: "#000",
});
const SERIES = [serie(2026, 30_000_00), serie(2025, 20_000_00), serie(2024, 10_000_00)];

let raiz: Root | null = null;
let caja: HTMLDivElement;

function montar(ancho: number, compacto = false, leyenda?: string) {
  conViewport(ancho);
  caja = document.body.appendChild(document.createElement("div"));
  raiz = createRoot(caja);
  act(() =>
    raiz!.render(
      <GraficoLineas series={SERIES} compacto={compacto} leyenda={leyenda} anioActual={2026} mesActual={11} />,
    ),
  );
  return caja;
}

afterEach(() => {
  act(() => raiz?.unmount());
  raiz = null;
  document.body.innerHTML = "";
});

const etiquetas = () =>
  [...caja.querySelectorAll("[data-etiqueta-valor]")].map((e) => Number(e.getAttribute("data-etiqueta-valor")));

describe("GraficoLineas: tabla por año", () => {
  it("todos los montos de todos los años están, en columna y debajo del más reciente", () => {
    montar(390);
    const filas = [...caja.querySelectorAll("tbody tr")];
    expect(filas).toHaveLength(12);
    filas.forEach((fila, mes) => {
      const celdas = [...fila.querySelectorAll("td")];
      SERIES.forEach((s, i) => expect(celdas[i].textContent).toContain(formatCentavos(s.valores[mes])));
      const debajo = [...celdas[0].querySelectorAll("span")];
      expect(debajo.map((e) => e.textContent)).toEqual(
        SERIES.slice(1).map((s) => `${s.etiqueta} ${formatCentavos(s.valores[mes])}`),
      );
      // Una sola de las dos copias se muestra según el ancho del contenedor.
      debajo.forEach((e) => expect(e.className).toContain("@xl:hidden"));
      celdas.slice(1).forEach((c) => expect(c.className).toContain("hidden pl-3 @xl:table-cell"));
      celdas.forEach((c) => expect(c.className).toContain("whitespace-nowrap"));
    });
  });

  it("sin ancho mínimo, y el caption es la leyenda", () => {
    montar(390, false, "Ganancia por mes.");
    expect(caja.innerHTML).not.toContain("min-w-[480px]");
    expect(caja.querySelector("caption")?.textContent).toBe("Ganancia por mes.");
  });

  it("en compacto la tabla queda como estaba: sr-only, todas las columnas y sin sublíneas", () => {
    montar(390, true);
    expect(caja.querySelector("table")?.parentElement?.className).toBe("sr-only");
    expect(caja.querySelectorAll("tbody td span")).toHaveLength(0);
    expect(caja.querySelectorAll("tbody td")).toHaveLength(36);
  });
});

describe("GraficoLineas: etiquetas", () => {
  it("las de valor y las del eje X no parten renglón", () => {
    montar(1280);
    const textos = [...caja.querySelectorAll<HTMLElement>("[data-etiqueta-valor]")];
    const ejeX = [...caja.querySelectorAll("span.absolute")].filter((e) => e.textContent === "mar");
    expect(ejeX).toHaveLength(1);
    [...textos, ...ejeX].forEach((e) => expect(e.className).toContain("whitespace-nowrap"));
  });

  it.each([
    [390, false],
    [1280, false],
    [1920, false],
    [390, true],
    [1920, true],
  ])("a %i (compacto: %s) rotula solo el máximo y el último", (ancho, compacto) => {
    montar(ancho, compacto);
    expect(etiquetas()).toEqual([4, 11]);
  });

  it("febrero se ancla como enero y noviembre como diciembre", () => {
    conViewport(390);
    const valores = Array.from({ length: 12 }, () => 0);
    valores[1] = 900_000_00;
    valores[10] = 100_000_00;
    caja = document.body.appendChild(document.createElement("div"));
    raiz = createRoot(caja);
    act(() =>
      raiz!.render(
        <GraficoLineas series={[{ etiqueta: "2026", valores, color: "#000" }]} anioActual={2026} mesActual={11} />,
      ),
    );
    const [feb, nov] = [...caja.querySelectorAll<HTMLElement>("[data-etiqueta-valor]")];
    expect(feb.style.transform).toContain("translateX(0)");
    expect(nov.style.transform).toContain("translateX(-100%)");
  });
});
