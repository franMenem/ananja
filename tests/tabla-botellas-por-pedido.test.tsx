import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { TablaBotellasPorPedido } from "@/components/stock/tabla-botellas-por-pedido";
import { armarTablaPorPedido } from "@/lib/dominio/botellas-por-pedido";

const tabla = armarTablaPorPedido({
  presentaciones: [
    { productoId: "a", nombre: "Botella 250 ml", presentacionMl: 250, deposito: 3, revendedoras: 4, umbralMinimo: 10, quedanPocas: true },
    { productoId: "b", nombre: "Botella 500 ml", presentacionMl: 500, deposito: 40, revendedoras: 0, umbralMinimo: 20, quedanPocas: false },
  ],
  porLote: [
    { loteId: "l1", productoId: "a", fecha: "2026-12-02", quedan: 3, producido: 24 },
    { loteId: "l1", productoId: "b", fecha: "2026-12-02", quedan: 40, producido: 60 },
  ],
  enManos: [{ vendedorId: "v1", loteId: "l1", productoId: "a", enPoder: 4 }],
  nombres: new Map([["v1", "Ana"]]),
});

function texto(html: string) {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}

describe("TablaBotellasPorPedido (sin selección)", () => {
  const html = renderToStaticMarkup(<TablaBotellasPorPedido tabla={tabla} hayDetalleRevendedoras />);
  it("es una tabla real con encabezados de fila y de columna", () => {
    expect(html).toContain("<table");
    expect(html).toContain('scope="row"');
    expect(texto(html)).toContain("Pedido 2 dic");
    expect(texto(html)).toContain("En revendedoras");
  });
  it("explica cómo leerla y no muestra panel de detalle", () => {
    expect(texto(html)).toContain("Tocá un número para ver quién tiene el resto");
    expect(html).not.toContain("detalle-botellas");
  });
  it("la celda de un pedido dice 'X de Y' y es un botón con aria-pressed", () => {
    expect(texto(html)).toContain("40 de 60");
    expect(html).toContain('aria-pressed="false"');
  });
  it("el tamaño con pocas lleva el aviso y el fondo ámbar", () => {
    expect(html).toContain("Quedan pocas");
    expect(html).toContain("bg-warning-tint");
  });
  it("la palabra 'lote' no se ve", () => {
    expect(texto(html)).not.toMatch(/\blotes?\b/i);
  });
  it("si no se pudo leer quién tiene cada una, 'En revendedoras' no es un botón", () => {
    const sin = renderToStaticMarkup(<TablaBotellasPorPedido tabla={tabla} hayDetalleRevendedoras={false} />);
    expect(sin).not.toContain("ver</span>");
  });
});
