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

import { HeroeRevendedora } from "@/components/revendedores/ficha/heroe";
import { AccionesFicha, hrefsAcciones } from "@/components/revendedores/ficha/acciones";
import type { MovimientoEntrega } from "@/lib/dominio/movimientos-revendedor";
import type { MovimientoPago } from "@/lib/dominio/pagos-revendedor";
import {
  armarLineaDeTiempo,
  botellasVendidasEnMes,
  estadoDeudaDeFila,
  iniciales,
  ordenarPorDeuda,
  textoDeudaDeFila,
  totalesDeLista,
  type FilaRevendedora,
  sinAcentos,
} from "@/lib/dominio/personas";

describe("ordenarPorDeuda", () => {
  it("pone primero al que más debe y desempata por nombre", () => {
    const filas = [
      { nombre: "Zoe", debeCentavos: 0 },
      { nombre: "Ana", debeCentavos: 0 },
      { nombre: "Beto", debeCentavos: 5000 },
      { nombre: "Cora", debeCentavos: 90000 },
      { nombre: "Dani", debeCentavos: -300 },
    ];
    expect(ordenarPorDeuda(filas).map((f) => f.nombre)).toEqual(["Cora", "Beto", "Ana", "Dani", "Zoe"]);
  });
});

describe("estadoDeudaDeFila", () => {
  it("con deuda: la muestra, con lo pendiente al lado si lo hay", () => {
    expect(estadoDeudaDeFila(150000, 0)).toEqual({ tipo: "debe", debeCentavos: 150000, porConfirmarCentavos: null });
    expect(textoDeudaDeFila(estadoDeudaDeFila(150000, 40000))).toMatch(/^debe .*1\.500.* por confirmar$/);
  });
  it("sin deuda y con pago pendiente: por confirmar, nunca al día", () => {
    expect(estadoDeudaDeFila(0, 40000)).toEqual({ tipo: "confirmar", porConfirmarCentavos: 40000 });
    expect(estadoDeudaDeFila(-500, 40000).tipo).toBe("confirmar");
  });
  it("sin deuda ni pendientes, o con saldo a favor: al día", () => {
    expect(estadoDeudaDeFila(0, 0)).toEqual({ tipo: "al-dia" });
    expect(estadoDeudaDeFila(-500, 0)).toEqual({ tipo: "al-dia" });
  });
  it("si no se leyeron los pendientes no dice al día; sin deuda conocida va '—'", () => {
    expect(textoDeudaDeFila(estadoDeudaDeFila(0, null))).toContain("por confirmar: no se pudo leer");
    expect(textoDeudaDeFila(estadoDeudaDeFila(null, 0))).toBe("—");
  });
});

describe("helpers", () => {
  const fila = (debeCentavos: number | null, total: number) =>
    ({ debeCentavos, total, botellas: { p: total } }) as unknown as FilaRevendedora;

  it("totalesDeLista suma solo deudas positivas; lo que no se leyó es null", () => {
    const filas = [fila(100, 2), fila(-50, 3), fila(null, 1)];
    expect(totalesDeLista(filas, true, true)).toEqual({ porProducto: { p: 6 }, total: 6, debeCentavos: 100 });
    expect(totalesDeLista(filas, false, false)).toEqual({ porProducto: null, total: null, debeCentavos: null });
  });
  it("sinAcentos e iniciales", () => {
    expect(sinAcentos("Martín Domínguez")).toBe("martin dominguez");
    expect(iniciales("laura pérez gómez")).toBe("LP");
    expect(iniciales("Tamara")).toBe("T");
  });
  it("botellasVendidasEnMes cuenta solo el mes de hoy", () => {
    const ventas = [
      { fecha: "2026-10-03", cantidad: 4 },
      { fecha: "2026-10-20", cantidad: 6 },
      { fecha: "2026-09-30", cantidad: 9 },
    ];
    expect(botellasVendidasEnMes(ventas, "2026-10-26")).toBe(10);
  });
  it("armarLineaDeTiempo intercala por fecha, movimiento primero a igual fecha", () => {
    const mov = (fecha: string): MovimientoEntrega => ({
      tipo: "entrega",
      automatica: false,
      id: fecha,
      fecha,
      createdAt: fecha,
      items: [],
    });
    const pago = (fecha: string): MovimientoPago => ({
      id: "p" + fecha,
      origen: "pago",
      montoCentavos: 1,
      medioPago: "efectivo",
      fecha,
      estado: "confirmado",
      motivoRechazo: null,
      rendicionId: null,
      destino: { tipo: "cuenta" },
      destinoTexto: null,
    });
    const linea = armarLineaDeTiempo([mov("2026-10-20"), mov("2026-10-01")], [pago("2026-10-20"), pago("2026-10-10")]);
    expect(linea.map((i) => (i.clase === "movimiento" ? "m" + i.movimiento.fecha : "p" + i.pago.fecha))).toEqual([
      "m2026-10-20",
      "p2026-10-20",
      "p2026-10-10",
      "m2026-10-01",
    ]);
  });
});

describe("ficha de revendedora", () => {
  it("con deuda: número en rojo y sin 'Al día'", () => {
    const html = renderToStaticMarkup(<HeroeRevendedora debeCentavos={150000} pendienteCentavos={0} rendidoCentavos={0} />);
    expect(html).toContain("text-accent");
    expect(html).not.toContain("Al día");
  });
  it("deuda 0: no es roja y dice 'Al día'", () => {
    const html = renderToStaticMarkup(<HeroeRevendedora debeCentavos={0} pendienteCentavos={0} rendidoCentavos={0} />);
    expect(html).not.toContain("text-accent");
    expect(html).toContain("Al día");
  });
  it("muestra lo que está por confirmar", () => {
    const html = renderToStaticMarkup(<HeroeRevendedora debeCentavos={0} pendienteCentavos={40000} rendidoCentavos={0} />);
    expect(html).toContain("por confirmar");
  });
  it("los botones llevan a la sección correcta", () => {
    expect(hrefsAcciones("abc")).toEqual({
      entregar: "/revendedores/abc/carga?seccion=entrega",
      pago: "/revendedores/abc/carga?seccion=pago",
      venta: "/revendedores/abc/carga?seccion=ventas",
      devolucion: "/revendedores/abc/devolucion",
    });
    const html = renderToStaticMarkup(<AccionesFicha vendedorId="abc" />);
    for (const h of Object.values(hrefsAcciones("abc"))) expect(html).toContain(`href="${h}"`);
  });
});
