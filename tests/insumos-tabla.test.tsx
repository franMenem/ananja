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
vi.mock("@/components/stock/eliminar-ajuste-insumo-accion", () => ({
  EliminarAjusteInsumoAccion: () => <button>ELIMINAR-AJUSTE</button>,
}));

import { TablaHistorialInsumo } from "@/components/stock/insumos/tabla-historial-insumo";
import { TablaInsumos, type FilaTablaInsumo } from "@/components/stock/insumos/tabla-insumos";
import { historialConSaldo, type MovimientoParaHistorial } from "@/lib/dominio/insumos";

/** Solo el texto que ve la persona. */
function textoVisible(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}

const fila = (o: Partial<FilaTablaInsumo>): FilaTablaInsumo => ({
  id: "i1",
  nombre: "Insumo",
  tipoNombre: "Etiquetas",
  stock: 50,
  unidad: "unidad",
  umbralMinimo: 0,
  bajoUmbral: false,
  alcance: [],
  ultimaCompra: null,
  ...o,
});

describe("tabla de insumos (lista)", () => {
  it("sin receta, sin stock, queda poco, bien y última compra", () => {
    const html = renderToStaticMarkup(
      <TablaInsumos
        filas={[
          fila({ id: "a", nombre: "Aceite", stock: 1000.9, unidad: "litro", alcance: [{ presentacionMl: 500, unidades: 2001 }, { presentacionMl: 250, unidades: 4003 }] }),
          fila({ id: "b", nombre: "Envase 250", stock: 0 }),
          fila({ id: "c", nombre: "Etiqueta", stock: 4, bajoUmbral: true, umbralMinimo: 100, alcance: [{ presentacionMl: 250, unidades: 4 }], ultimaCompra: { fecha: "2026-05-06", cantidad: 800 } }),
        ]}
      />,
    );
    const t = textoVisible(html);
    expect(t).toContain("1.000,9 L");
    expect(t).toContain("2.001 de 500 ml");
    expect(t).toContain("4.003 de 250 ml");
    expect(t).toContain("Sin receta");
    expect(t).toContain("Sin stock");
    expect(t).toContain("Queda poco");
    expect(t).toContain("6 may 800");
    expect(html).toContain('href="/stock/insumos/a"');
    // Sin compras: "—".
    expect(t).toContain("—");
  });
  it("ninguna celda mezcla px-3 con p-0", () => {
    const html = renderToStaticMarkup(<TablaInsumos filas={[fila({})]} />);
    for (const m of html.matchAll(/class="([^"]*)"/g)) {
      expect(/\bp-0\b/.test(m[1]) && /\bpx-\d/.test(m[1])).toBe(false);
    }
  });
});

describe("tabla del historial de un insumo", () => {
  const base = { nota: null, gasto_id: null, lote_id: null, vendedores: null } as const;
  const movs: MovimientoParaHistorial[] = [
    { ...base, id: "1", tipo: "ingreso", cantidad: 1250.9, created_at: "2026-09-02T20:00:00Z", nota: "Carga inicial de ejemplo" },
    { ...base, id: "2", tipo: "egreso", cantidad: 20, lote_id: "L1", created_at: "2026-09-03T15:00:00Z" },
    { ...base, id: "3", tipo: "egreso", cantidad: 80, lote_id: "L1", created_at: "2026-09-03T15:00:00Z" },
    { ...base, id: "4", tipo: "ingreso", cantidad: 800, gasto_id: "g1", created_at: "2026-09-04T15:00:00Z", gastos: { fecha: "2026-05-06" } },
  ];
  const render = (esMateriaPrima: boolean, aceite = { L1: { dolar_centavos: 140000, precio_litro_aceite_usd_centavos: 350 } }) =>
    renderToStaticMarkup(
      <TablaHistorialInsumo
        renglones={historialConSaldo(movs).renglones}
        unidad="litro"
        nombreInsumo="Aceite"
        aceitePorPedido={aceite}
        mostrarSaldo
        esMateriaPrima={esMateriaPrima}
      />,
    );

  it("costo por litro solo en 'Uso en pedido' del aceite; compras y ajustes con —", () => {
    const html = render(true);
    const t = textoVisible(html);
    expect(t).toContain("Costo por litro");
    expect(t).toContain("USD 3,50 · dólar $ 1.400");
    expect(t).toContain("$ 4.900 por litro");
    // El uso se junta en una fila: −125 L.
    expect(t).toContain("−100 L");
    expect(t).toContain("compra del 6 may");
    expect(html.match(/USD 3,50/g)).toHaveLength(1);
  });
  it("sin columna de costos si no es materia prima", () => {
    expect(textoVisible(render(false))).not.toContain("Costo por litro");
  });
  it("Eliminar solo en ajustes manuales y 'Queda después' desde el saldo corrido", () => {
    const html = render(true);
    expect(html.match(/ELIMINAR-AJUSTE/g)).toHaveLength(1);
    const t = textoVisible(html);
    expect(t).toContain("Queda después");
    expect(t).toContain("1.950,9 L");
    expect(html).toContain('href="/gastos/g1"');
    expect(html).toContain('href="/stock/lotes/L1"');
  });
  it("si no cierra con el stock se oculta 'Queda después'", () => {
    const html = renderToStaticMarkup(
      <TablaHistorialInsumo
        renglones={historialConSaldo(movs).renglones}
        unidad="litro"
        nombreInsumo="Aceite"
        aceitePorPedido={{}}
        mostrarSaldo={false}
        esMateriaPrima
      />,
    );
    expect(textoVisible(html)).not.toContain("Queda después");
  });
});
