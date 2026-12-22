import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

import { AccionesFicha, hrefsAcciones } from "@/components/revendedores/ficha/acciones";
import { LoteLink } from "@/components/revendedores/ficha/lote-link";
import { ParaProducir } from "@/components/stock/deposito/para-producir";
import {
  alcancePorPresentacion,
  litrosDeAceite,
  repartoPorTamano,
  totalBotellas,
} from "@/lib/dominio/botellas";
import { mensajeErrorLote } from "@/lib/dominio/lotes";
import { rotuloLoteVenta } from "@/lib/dominio/venta-coordinador";

/** Solo el texto que ve la persona: sin etiquetas ni atributos (los href llevan /stock/lotes/…). */
function textoVisible(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}
const LOTE = /\blotes?\b/i;

describe("total de botellas", () => {
  it("es depósito + en manos de revendedoras", () => {
    const t = totalBotellas(
      [{ stock: 120 }, { stock: 30 }, { stock: null }],
      [{ en_poder: 40 }, { en_poder: 10 }, { en_poder: null }],
    );
    expect(t).toEqual({ deposito: 150, revendedoras: 50, total: 200 });
  });
  it("sin nada es 0", () => {
    expect(totalBotellas([], []).total).toBe(0);
  });
});

describe("litros de aceite", () => {
  const insumos = [
    { tipo: "materia_prima", stock: 12.5 },
    { tipo: "materia_prima", stock: null },
    { tipo: "etiqueta", stock: 900 },
  ];
  it("manda el tanque, también si está en 0", () => {
    expect(litrosDeAceite([{ litros_restantes: 40 }], insumos)).toBe(40);
    expect(litrosDeAceite([{ litros_restantes: 0 }], insumos)).toBe(0);
  });
  it("sin tanque o sin dato suma la materia prima", () => {
    expect(litrosDeAceite([], insumos)).toBe(12.5);
    expect(litrosDeAceite([{ litros_restantes: null }], insumos)).toBe(12.5);
  });
});

describe("reparto por tamaño", () => {
  const deposito = [
    { producto_id: "a", nombre: "Botella 250 ml", presentacion_ml: 250, stock: 3, umbral_minimo: 10, bajo_umbral: true },
    { producto_id: "b", nombre: "Botella 500 ml", presentacion_ml: 500, stock: 80, umbral_minimo: 20, bajo_umbral: false },
  ];
  const enManos = [
    { producto_id: "a", en_poder: 4 },
    { producto_id: "a", en_poder: 6 },
    { producto_id: "b", en_poder: 25 },
  ];
  it("suma lo de las revendedoras por presentación", () => {
    const p = repartoPorTamano(deposito, enManos);
    expect(p.map((x) => [x.productoId, x.deposito, x.revendedoras, x.quedanPocas])).toEqual([
      ["a", 3, 10, true],
      ["b", 80, 25, false],
    ]);
  });
});

describe("para producir", () => {
  const stockPorInsumo = new Map([
    ["ace", 10],
    ["eti", 100],
  ]);
  const productos = [
    { id: "a", presentacion_ml: 250 },
    { id: "b", presentacion_ml: 500 },
  ];
  const recetas = [
    { producto_id: "a", insumo_id: "ace", cantidad: 0.25, tipoInsumo: "materia_prima" },
    { producto_id: "b", insumo_id: "ace", cantidad: 0.5, tipoInsumo: "materia_prima" },
    { producto_id: "b", insumo_id: "eti", cantidad: 2, tipoInsumo: "etiqueta" },
  ];
  it("calcula para cuántas alcanza cada insumo", () => {
    expect(alcancePorPresentacion({ productos, recetas, stockPorInsumo, tipo: "materia_prima" })).toEqual([
      { presentacionMl: 250, unidades: 40 },
      { presentacionMl: 500, unidades: 20 },
    ]);
    expect(alcancePorPresentacion({ productos, recetas, stockPorInsumo, tipo: "etiqueta" })).toEqual([
      { presentacionMl: 500, unidades: 50 },
    ]);
  });
  it("muestra el aceite, las etiquetas y el link a insumos", () => {
    const html = renderToStaticMarkup(
      <ParaProducir
        proveedorEn="en el proveedor"
        aceiteLitros={10}
        alcanceAceite={[{ presentacionMl: 500, unidades: 20 }]}
        aceiteValorCentavos={null}
        etiquetasRestantes={100}
        alcanceEtiqueta={[]}
      />,
    );
    const texto = textoVisible(html);
    expect(texto).toContain("10 L");
    expect(texto).toContain("alcanza para 20 ×");
    expect(texto).toContain("Ver insumos");
    expect(html).toContain('href="/stock/insumos"');
  });
});

describe("la palabra 'lote' no se ve", () => {
  it("en las vistas del sector", () => {
    const vistas = [
      renderToStaticMarkup(<LoteLink loteId="x" fecha="2026-10-21" />),
      renderToStaticMarkup(<LoteLink loteId="x" fecha={null} />),
      renderToStaticMarkup(<LoteLink loteId={null} fecha={null} />),
    ];
    for (const html of vistas) expect(textoVisible(html)).not.toMatch(LOTE);
  });
  it("en los mensajes que ve el usuario", () => {
    expect(rotuloLoteVenta({ loteId: "a", fecha: "2026-09-05", quedan: 12 } as never)).not.toMatch(LOTE);
    for (const msg of ["P0001", "LOTE_INVALIDO", "STOCK_LOTE_INSUFICIENTE"].map((m) => mensajeErrorLote(m, null))) {
      expect(String(msg)).not.toMatch(LOTE);
    }
  });
  it("el rótulo de un pedido se arma con la fecha", () => {
    expect(textoVisible(renderToStaticMarkup(<LoteLink loteId="x" fecha="2026-10-21" />))).toContain("Pedido del 21/10");
  });
});

describe("botones de la ficha de revendedora", () => {
  it("llevan al mismo destino de siempre", () => {
    expect(hrefsAcciones("abc")).toEqual({
      entregar: "/revendedores/abc/carga?seccion=entrega",
      pago: "/revendedores/abc/carga?seccion=pago",
      venta: "/revendedores/abc/carga?seccion=ventas",
      devolucion: "/revendedores/abc/devolucion",
    });
  });
  it("son cuatro botones (2×2 en celular) con entregar de principal", () => {
    const html = renderToStaticMarkup(<AccionesFicha vendedorId="abc" />);
    const href = hrefsAcciones("abc");
    for (const h of Object.values(href)) expect(html).toContain(`href="${h}"`);
    expect(html).toContain("grid-cols-2");
    expect(html).not.toContain("grid-cols-3");
    // Sin `nowrap`: a 320 el texto baja de línea antes de salirse.
    expect(html).not.toContain("whitespace-nowrap");
    // Entregar va primero; Devolución ya es un botón más, de 44px o más.
    expect(html.indexOf(`href="${href.entregar}"`)).toBeLessThan(html.indexOf(`href="${href.venta}"`));
    const devolucion = html.slice(html.indexOf(`href="${href.devolucion}"`));
    expect(devolucion).toContain("border ");
  });
});
