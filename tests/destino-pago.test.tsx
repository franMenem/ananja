import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HistorialPagos } from "@/components/mi/historial-pagos";
import { DetallePago } from "@/components/revendedores/ficha/lo-que-paso";
import type { MovimientoPago } from "@/lib/dominio/pagos-revendedor";

const BASE: MovimientoPago = {
  id: "p1",
  origen: "pago",
  montoCentavos: 100000,
  medioPago: "banco",
  fecha: "2026-10-01",
  estado: "pendiente",
  motivoRechazo: null,
  rendicionId: null,
  destino: { tipo: "cuenta" },
  destinoTexto: null,
};

describe("HistorialPagos (/mi): a quién se lo diste", () => {
  it("muestra 'Se lo diste a:' con el texto armado", () => {
    const html = renderToStaticMarkup(
      <HistorialPagos movimientos={[{ ...BASE, destinoTexto: "Marcela" }]} vacio="nada" />,
    );
    expect(html).toContain("Se lo diste a:");
    expect(html).toContain("Marcela");
  });

  it("con destino desconocido (sin texto) no muestra la línea", () => {
    const html = renderToStaticMarkup(
      <HistorialPagos movimientos={[{ ...BASE, destino: { tipo: "desconocido" } }]} vacio="nada" />,
    );
    expect(html).not.toContain("Se lo diste a:");
  });
});

describe("DetallePago (ficha de admin): a quién se lo pagó", () => {
  it("muestra 'Se lo pagó a:' con el nombre", () => {
    const html = renderToStaticMarkup(
      <DetallePago pago={{ ...BASE, destinoTexto: "Marcela" }} eliminar={undefined} />,
    );
    expect(html).toContain("Se lo pagó a:");
    expect(html).toContain("Marcela");
  });

  it("con destino desconocido no muestra la línea", () => {
    const html = renderToStaticMarkup(
      <DetallePago pago={{ ...BASE, destino: { tipo: "desconocido" } }} eliminar={undefined} />,
    );
    expect(html).not.toContain("Se lo pagó a:");
  });
});
