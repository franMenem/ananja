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

import { PastillaEstadoPedido } from "@/components/stock/pedido/estado-pedido";
import { HeroePedido } from "@/components/stock/pedido/heroe-pedido";
import { TablaBotellasTamano } from "@/components/stock/pedido/tabla-botellas-tamano";
import { TablaCostoConcepto } from "@/components/stock/pedido/tabla-costo-concepto";
import { TablaPagos } from "@/components/stock/pedido/tabla-pagos";
import { TablaPedidos } from "@/components/stock/pedido/tabla-pedidos";
import { armarTablaPorPedido, celdasPorPedido } from "@/lib/dominio/botellas-por-pedido";
import { estadoPedido, variacionContraAnterior } from "@/lib/dominio/pedidos-lote";
import {
  armarTablaConceptos,
  armarTablaListaPedidos,
  armarTablaTamanos,
  ivaDeEnvasado,
  textoVariacion,
  tituloPedido,
  usdPendienteCentavos,
  type EntradaConceptos,
  type EntradaListaPedidos,
  type EntradaTamanos,
} from "@/lib/dominio/pedidos-tabla";
import { fechaDeTabla } from "@/lib/fechas";

/** Solo el texto que ve la persona: sin etiquetas ni atributos. */
function textoVisible(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}
const LOTE = /\blotes?\b/i;
const HOY = "2026-12-22";

// ── Datos de ejemplo, en centavos ─────────────────────────
const ESTADO_AGO = "ago";
const ESTADO_SEP = "sep";
const P250 = "p250";
const P500 = "p500";

function entradaLista(over: Partial<EntradaListaPedidos> = {}): EntradaListaPedidos {
  return {
    lotes: [
      {
        lote_id: ESTADO_SEP,
        fecha: "2026-09-08",
        cantidad_total: 500,
        total_costos_centavos: 250_000_000,
        items: [
          { producto_id: P250, presentacion_ml: 250, cantidad: 200 },
          { producto_id: P500, presentacion_ml: 500, cantidad: 300 },
        ],
      },
      {
        lote_id: ESTADO_AGO,
        fecha: "2026-08-04",
        cantidad_total: 300,
        total_costos_centavos: 150_000_000,
        items: [
          { producto_id: P250, presentacion_ml: 250, cantidad: 100 },
          { producto_id: P500, presentacion_ml: 500, cantidad: 200 },
        ],
      },
    ],
    vigente: [ESTADO_SEP, ESTADO_AGO].flatMap((l) =>
      [P250, P500].map((p) => ({
        lote_id: l,
        producto_id: p,
        costo_ananja_centavos: 500_000,
        costo_ananja_calculado_centavos: 500_000,
        tiene_costos: true,
      })),
    ),
    saldos: [
      { lote_id: ESTADO_SEP, a_pagar_centavos: 100_000_000, pagado_centavos: 100_000_000, saldo_centavos: 0 },
      { lote_id: ESTADO_AGO, a_pagar_centavos: 60_000_000, pagado_centavos: 60_000_000, saldo_centavos: 0 },
    ],
    deudas: [
      { lote_id: ESTADO_SEP, saldada_en: "2026-10-10", saldo_usd_centavos: 0 },
      { lote_id: ESTADO_AGO, saldada_en: "2026-10-10", saldo_usd_centavos: 0 },
    ],
    stockPorLote: [
      { lote_id: ESTADO_SEP, producto_id: P250, fecha: "2026-09-08", quedan: 86, producido: 200 },
      { lote_id: ESTADO_SEP, producto_id: P500, fecha: "2026-09-08", quedan: 50, producido: 300 },
      { lote_id: ESTADO_AGO, producto_id: P250, fecha: "2026-08-04", quedan: 0, producido: 100 },
      { lote_id: ESTADO_AGO, producto_id: P500, fecha: "2026-08-04", quedan: 0, producido: 200 },
    ],
    enManos: [],
    stockActual: [
      { producto_id: P250, stock: 86 },
      { producto_id: P500, stock: 50 },
    ],
    stockRevendedor: [],
    enManosError: false,
    ...over,
  };
}

describe("usdPendienteCentavos", () => {
  it("saldada a mano con saldo > 0 no cuenta; sin saldar con saldo > 0 sí; saldo 0 o null no", () => {
    expect(usdPendienteCentavos({ saldada_en: "2026-10-10", saldo_usd_centavos: 8000 })).toBe(0);
    expect(usdPendienteCentavos({ saldada_en: null, saldo_usd_centavos: 8000 })).toBe(8000);
    expect(usdPendienteCentavos({ saldada_en: null, saldo_usd_centavos: 0 })).toBe(0);
    expect(usdPendienteCentavos({ saldada_en: null, saldo_usd_centavos: null })).toBe(0);
    expect(usdPendienteCentavos(null)).toBe(0);
  });
});

describe("fechas de pedido", () => {
  it("el año se muestra solo si no es el actual", () => {
    expect(fechaDeTabla("2025-12-12", HOY)).toBe("12 dic 2025");
    expect(fechaDeTabla("2026-09-08", HOY)).toBe("8 sep");
    expect(tituloPedido("2026-10-02", HOY)).toBe("Pedido del 2 oct");
    expect(tituloPedido(null, HOY)).toBe("Pedido");
  });
});

describe("estado del pedido", () => {
  it("las cuatro combinaciones", () => {
    expect(estadoPedido({ tieneCostos: true, saldoCentavos: 0, usdPendienteCentavos: 8000 })).toEqual({
      tipo: "falta",
      label: "Falta pagar",
    });
    expect(estadoPedido({ tieneCostos: true, saldoCentavos: 0, usdPendienteCentavos: 0 }).tipo).toBe("pagado");
    expect(estadoPedido({ tieneCostos: true, saldoCentavos: 100, usdPendienteCentavos: 0 }).tipo).toBe("falta");
    expect(estadoPedido({ tieneCostos: false, saldoCentavos: 0, usdPendienteCentavos: 8000 }).tipo).toBe("sin-costos");
  });
  it("las pastillas conservan sus colores", () => {
    const html = (e: ReturnType<typeof estadoPedido>) => renderToStaticMarkup(<PastillaEstadoPedido estado={e} />);
    expect(html(estadoPedido({ tieneCostos: true, saldoCentavos: 250_000 }))).toContain("bg-accent-tint");
    expect(html(estadoPedido({ tieneCostos: false, saldoCentavos: 0 }))).toContain("bg-warning-tint");
    expect(html(estadoPedido({ tieneCostos: true, saldoCentavos: 0 }))).toContain("bg-success-tint");
  });
});

describe("lista de pedidos: cuentas", () => {
  it("con números de ejemplo: costo total vs a pagar, quedan, totales", () => {
    const t = armarTablaListaPedidos(entradaLista());
    const [sep, ago] = t.filas;
    expect(sep.costoTotalCentavos).toBe(250_000_000);
    expect(sep.aPagarCentavos).toBe(100_000_000);
    expect(ago.costoTotalCentavos).toBe(150_000_000);
    expect(ago.aPagarCentavos).toBe(60_000_000);
    expect(sep.quedan).toEqual({ total: 136, deposito: 136, revendedoras: 0 });
    expect(ago.quedan).toEqual({ total: 0, deposito: 0, revendedoras: 0 });
    expect(sep.estado.label).toBe("Pagado");
    expect(t.sinPedido).toBeNull();
    expect(t.totales).toMatchObject({
      botellas: 800,
      quedan: 136,
      costoTotalCentavos: 400_000_000,
      pagadoCentavos: 160_000_000,
      faltaCentavos: 0,
      usdPendienteCentavos: 0,
    });
    expect(t.quedanTotal).toEqual({ deposito: 136, revendedoras: 0, total: 136 });
  });
  it("sin costos: sin monto y pastilla 'Sin costos'", () => {
    const e = entradaLista();
    e.vigente = e.vigente.map((v) => (v.lote_id === ESTADO_AGO ? { ...v, tiene_costos: false } : v));
    const t = armarTablaListaPedidos(e);
    expect(t.filas[1].costoTotalCentavos).toBeNull();
    expect(t.filas[1].estado.label).toBe("Sin costos");
    expect(t.totales.costoTotalCentavos).toBe(250_000_000);
  });
  it("USD pendiente: 'Falta pagar' aunque los pesos estén saldados, y la suma va al Total", () => {
    const e = entradaLista();
    e.deudas = [{ lote_id: ESTADO_SEP, saldada_en: null, saldo_usd_centavos: 8000 }, e.deudas[1]];
    const t = armarTablaListaPedidos(e);
    expect(t.filas[0].estado).toEqual({ tipo: "falta", label: "Falta pagar" });
    expect(t.filas[0].usdPendienteCentavos).toBe(8000);
    expect(t.totales.usdPendienteCentavos).toBe(8000);
    const html = renderToStaticMarkup(<TablaPedidos tabla={t} hoy={HOY} enManosError={false} />);
    expect(textoVisible(html)).toContain("+ USD 80,00 de aceite");
  });
  it("un pedido sin fila en v_stock_por_lote muestra '—' en Quedan (no 0)", () => {
    const e = entradaLista();
    e.stockPorLote = e.stockPorLote.filter((s) => s.lote_id !== ESTADO_AGO);
    expect(armarTablaListaPedidos(e).filas[1].quedan).toBeNull();
  });
  it("Sin pedido: aparece si el depósito o las revendedoras no cierran, con esa cifra", () => {
    const dep = armarTablaListaPedidos(entradaLista({ stockActual: [{ producto_id: P250, stock: 92 }, { producto_id: P500, stock: 50 }] }));
    expect(dep.sinPedido).toEqual({ deposito: 6, revendedoras: 0, total: 6 });
    expect(dep.totales.quedan).toBe(142);
    expect(dep.quedanTotal.total).toBe(142);
    const rev = armarTablaListaPedidos(
      entradaLista({
        stockRevendedor: [{ producto_id: P250, en_poder: 4 }],
        enManos: [{ vendedorId: "v1", loteId: null, productoId: P250, enPoder: 4 }],
      }),
    );
    expect(rev.sinPedido).toEqual({ deposito: 0, revendedoras: 4, total: 4 });
    expect(textoVisible(renderToStaticMarkup(<TablaPedidos tabla={rev} hoy={HOY} enManosError={false} />))).toContain("Sin pedido");
  });
  it("revendedoras de un pedido suman a Quedan", () => {
    const t = armarTablaListaPedidos(
      entradaLista({
        stockRevendedor: [{ producto_id: P250, en_poder: 10 }],
        enManos: [{ vendedorId: "v1", loteId: ESTADO_SEP, productoId: P250, enPoder: 10 }],
      }),
    );
    expect(t.filas[0].quedan).toEqual({ total: 146, deposito: 136, revendedoras: 10 });
    expect(t.sinPedido).toBeNull();
  });
  it("si falla la lectura de revendedoras, Quedan es solo el depósito y no hay 'Sin pedido' de revendedoras", () => {
    const t = armarTablaListaPedidos(
      entradaLista({ enManosError: true, enManos: [{ vendedorId: "v1", loteId: ESTADO_SEP, productoId: P250, enPoder: 10 }] }),
    );
    expect(t.filas[0].quedan?.total).toBe(136);
    expect(t.quedanTotal.revendedoras).toBeNull();
    expect(t.sinPedido).toBeNull();
  });
});

describe("lista de pedidos: render", () => {
  const t = armarTablaListaPedidos(entradaLista());
  const html = renderToStaticMarkup(<TablaPedidos tabla={t} hoy={HOY} enManosError={false} />);
  const texto = textoVisible(html);
  it("7 columnas, link al detalle en la fecha y 'a pagar' debajo del costo total", () => {
    const encabezados = html.match(/<th scope="col"/g) ?? [];
    expect(encabezados).toHaveLength(7);
    expect(html).toContain('href="/stock/lotes/sep"');
    expect(html).toContain('href="/stock/lotes/ago"');
    expect(texto).toContain("8 sep");
    expect(texto).toContain("200×250 ml · 300×500 ml");
    expect(texto).toContain("$ 2.500.000,00 a pagar $ 1.000.000,00");
    expect(texto).toContain("$ 1.500.000,00 a pagar $ 600.000,00");
    expect(texto).toContain("136 136 + 0");
    expect(texto).toContain("800 botellas");
    expect(texto).toContain("Quedan en total 136, igual que en Botellas.");
    expect(texto).toContain("Costo total incluye lo que no se paga con este pedido");
  });
  it("los encabezados pueden partirse y las celdas no mezclan px-2.5 con p-0", () => {
    expect(html).toContain("whitespace-normal");
    for (const celda of html.match(/class="[^"]*"/g) ?? []) {
      expect(celda.includes("px-2.5") && /\bp-0\b/.test(celda)).toBe(false);
    }
  });
  it("no usa la palabra 'lote' a la vista", () => {
    expect(texto).not.toMatch(LOTE);
  });
});

// ── Detalle ────────────────────────────────────────────────────────────────

const desgloseSep = [
  {
    producto_id: P250,
    presentacion_ml: 250,
    tiene_costos: true,
    costo_unitario_centavos: 387_654,
    costo_ananja_centavos: 560_000,
    costo_ananja_calculado_centavos: 558_000,
    aceite_centavos: 40_000_000,
    etiqueta_centavos: 5_000_000,
    envase_centavos: 40_104_000,
    transporte_centavos: 5_795_568,
    otros_centavos: 0,
    dolar_centavos: 140_000,
    precio_litro_aceite_usd_centavos: 350,
  },
  {
    producto_id: P500,
    presentacion_ml: 500,
    tiene_costos: true,
    costo_unitario_centavos: 700_000,
    costo_ananja_centavos: 900_000,
    costo_ananja_calculado_centavos: 900_000,
    aceite_centavos: 120_000_000,
    etiqueta_centavos: 9_000_000,
    envase_centavos: 66_981_000,
    transporte_centavos: 12_204_432,
    otros_centavos: 0,
    dolar_centavos: 140_000,
    precio_litro_aceite_usd_centavos: 350,
  },
];

function entradaTamanos(over: Partial<EntradaTamanos> = {}): EntradaTamanos {
  return {
    loteId: ESTADO_SEP,
    desglose: desgloseSep,
    vigente: [],
    stockPorLote: [
      { producto_id: P250, fecha: "2026-09-08", quedan: 86, producido: 200 },
      { producto_id: P500, fecha: "2026-09-08", quedan: 50, producido: 300 },
    ],
    enManos: [{ vendedorId: "v1", loteId: ESTADO_SEP, productoId: P250, enPoder: 10 }],
    enManosError: false,
    cobranza: [
      { producto_id: P250, vendidas: 70, perdidas: 3 },
      { producto_id: P500, vendidas: 240, perdidas: 0 },
    ],
    historial: [],
    ...over,
  };
}

describe("detalle: botellas por tamaño", () => {
  it("llegaron / depósito / revendedoras / ya salieron y totales", () => {
    const { filas, totales } = armarTablaTamanos(entradaTamanos());
    expect(filas[0]).toMatchObject({ llegaron: 200, deposito: 86, revendedoras: 10, yaSalieron: 104, vendidas: 70, perdidas: 3 });
    expect(filas[1]).toMatchObject({ llegaron: 300, deposito: 50, revendedoras: 0, yaSalieron: 250 });
    expect(totales).toMatchObject({ llegaron: 500, deposito: 136, revendedoras: 10, yaSalieron: 354, hayPerdidas: true, cierreRecortado: false });
  });
  it("Quedan del detalle = celdas de la tabla de /stock (misma función)", () => {
    const porLote = [
      { loteId: ESTADO_SEP, productoId: P250, fecha: "2026-09-08", quedan: 86, producido: 200 },
      { loteId: ESTADO_SEP, productoId: P500, fecha: "2026-09-08", quedan: 50, producido: 300 },
      { loteId: ESTADO_AGO, productoId: P250, fecha: "2026-08-04", quedan: 5, producido: 100 },
    ];
    const enManos = [
      { vendedorId: "v1", loteId: ESTADO_SEP, productoId: P250, enPoder: 10 },
      { vendedorId: "v2", loteId: ESTADO_AGO, productoId: P250, enPoder: 3 },
    ];
    const presentaciones = [
      { productoId: P250, nombre: "250", presentacionMl: 250, deposito: 91, revendedoras: 13, umbralMinimo: 0, quedanPocas: false },
      { productoId: P500, nombre: "500", presentacionMl: 500, deposito: 50, revendedoras: 0, umbralMinimo: 0, quedanPocas: false },
    ];
    const tabla = armarTablaPorPedido({ presentaciones, porLote, enManos, nombres: new Map() });
    const celdas = celdasPorPedido({ presentaciones, porLote, enManos });
    tabla.columnas.forEach((col, i) => {
      if (!col.loteId) return;
      for (const fila of tabla.filas) {
        const c = celdas.get(col.loteId)?.get(fila.productoId);
        expect(fila.celdas[i].llegaron).toBe(c?.llegaron ?? null);
        expect(fila.celdas[i].deposito).toBe(c?.deposito ?? 0);
        expect(fila.celdas[i].revendedoras).toBe(c?.revendedoras ?? 0);
      }
    });
    // La suma de TODOS los pedidos + lo que no se atribuye = los totales de Botellas.
    const lista = armarTablaListaPedidos(
      entradaLista({
        stockPorLote: porLote.map((f) => ({ lote_id: f.loteId, producto_id: f.productoId, fecha: f.fecha, quedan: f.quedan, producido: f.producido })),
        enManos,
        stockActual: [{ producto_id: P250, stock: 91 }, { producto_id: P500, stock: 50 }],
        stockRevendedor: [{ producto_id: P250, en_poder: 13 }],
      }),
    );
    expect(lista.totales.quedan).toBe(91 + 50 + 13);
    expect(lista.sinPedido).toBeNull();
  });
  it("celda sin 'llegaron' → '—' y el Total de esa columna también", () => {
    const { filas, totales } = armarTablaTamanos(
      entradaTamanos({ stockPorLote: [{ producto_id: P250, fecha: "2026-09-08", quedan: 86, producido: 200 }] }),
    );
    expect(filas[1].llegaron).toBeNull();
    expect(filas[1].yaSalieron).toBeNull();
    expect(totales.llegaron).toBeNull();
    expect(totales.yaSalieron).toBeNull();
  });
  it("'ya salieron' recortado a 0: avisa en vez de la línea de cierre; vendidas + pérdidas > ya salieron no rompe", () => {
    const entrada = entradaTamanos({
      stockPorLote: [
        { producto_id: P250, fecha: "2026-09-08", quedan: 195, producido: 200 },
        { producto_id: P500, fecha: "2026-09-08", quedan: 50, producido: 300 },
      ],
    });
    const { filas, totales } = armarTablaTamanos(entrada);
    expect(totales.cierreRecortado).toBe(true);
    expect(filas[0].yaSalieron).toBe(0);
    expect(filas[0].vendidas + filas[0].perdidas).toBeGreaterThan(filas[0].yaSalieron!);
    const texto = textoVisible(
      renderToStaticMarkup(
        <TablaBotellasTamano filas={filas} totales={totales} enManosError={false} hoy={HOY} personasEnManos={[]} esperadoPorVendidasCentavos={0} esperadoTotalCentavos={0} />,
      ),
    );
    expect(texto).not.toContain("llegaron =");
    expect(texto).toContain("no cierran");
    expect(texto).toContain("70");
  });
  it("con enManosError: En revendedoras y Ya salieron en '—', sin línea de cierre; vendidas y pérdidas se ven", () => {
    const { filas, totales } = armarTablaTamanos(entradaTamanos({ enManosError: true }));
    expect(filas.every((f) => f.revendedoras === null && f.yaSalieron === null)).toBe(true);
    expect(totales.revendedoras).toBeNull();
    const html = renderToStaticMarkup(
      <TablaBotellasTamano filas={filas} totales={totales} enManosError hoy={HOY} personasEnManos={[]} esperadoPorVendidasCentavos={0} esperadoTotalCentavos={0} />,
    );
    const texto = textoVisible(html);
    expect(texto).not.toContain("llegaron =");
    expect(html).toContain(">Pérdidas<");
    expect(texto).toContain("Vendidas");
  });
  it("la columna Pérdidas solo aparece si alguna fila tiene", () => {
    const sin = armarTablaTamanos(entradaTamanos({ cobranza: [{ producto_id: P250, vendidas: 1, perdidas: 0 }] }));
    expect(sin.totales.hayPerdidas).toBe(false);
    const html = renderToStaticMarkup(
      <TablaBotellasTamano filas={sin.filas} totales={sin.totales} enManosError={false} hoy={HOY} personasEnManos={[]} esperadoPorVendidasCentavos={0} esperadoTotalCentavos={0} />,
    );
    expect(html).not.toContain(">Pérdidas<");
  });
  it("muestra quién tiene botellas y lo que tiene que entrar por lo vendido; costo de producir y a revendedoras", () => {
    const { filas, totales } = armarTablaTamanos(entradaTamanos());
    const html = renderToStaticMarkup(
      <TablaBotellasTamano
        filas={filas}
        totales={totales}
        enManosError={false}
        hoy={HOY}
        personasEnManos={[{ vendedorId: "v1", nombre: "Sofi", total: 10, productos: [{ productoId: P250, nombre: "250", presentacionMl: 250, cantidad: 10 }] }]}
        esperadoPorVendidasCentavos={100_000}
        esperadoTotalCentavos={500_000}
      />,
    );
    const texto = textoVisible(html);
    expect(html).toContain('href="/revendedores/v1"');
    expect(texto).toContain("Tiene que entrar por lo vendido $ 1.000,00");
    expect(texto).toContain("si se vende todo $ 5.000,00");
    expect(texto).toContain("a revendedoras $ 5.600");
    expect(texto).toContain("calculado $ 5.580,00");
    expect(texto).toContain("500 llegaron = 136 en depósito");
  });
});

describe("variación contra el pedido anterior", () => {
  const h = (loteId: string, productoId: string, fecha: string, costo: number, tieneCostos = true) => ({
    loteId,
    productoId,
    fecha,
    createdAt: fecha,
    costoUnitarioCentavos: costo,
    tieneCostos,
  });
  it("pesos, porcentaje a 1 decimal, costo y fecha del anterior", () => {
    const hist = [h("l1", "a", "2026-11-04", 450_000), h("l2", "a", "2026-12-02", 461_250)];
    const v = variacionContraAnterior(hist, "l2", "a");
    expect(v).toEqual({ anterior: { costoCentavos: 450_000, fecha: "2026-11-04" }, anteriorSinCostos: false, diffCentavos: 11_250, pct: 2.5 });
    expect(textoVariacion(v)).toEqual({ principal: "+$ 112,50 (+2,5%)", tono: "sube" });
  });
  it("baja, sin cambio, sin anterior, anterior sin costos, de otro tamaño", () => {
    const hist = [h("l1", "a", "2026-08-01", 100_000), h("l2", "a", "2026-09-01", 90_000), h("l3", "a", "2026-10-01", 90_000), h("l1", "b", "2026-08-01", 500_000, false), h("l2", "b", "2026-09-01", 1)];
    expect(textoVariacion(variacionContraAnterior(hist, "l2", "a")).principal).toBe("−$ 100,00 (−10%)");
    expect(textoVariacion(variacionContraAnterior(hist, "l3", "a")).principal).toBe("Sin cambio");
    expect(textoVariacion(variacionContraAnterior(hist, "l1", "a")).principal).toBe("Sin pedido anterior");
    expect(textoVariacion(variacionContraAnterior(hist, "l2", "b")).principal).toBe("Anterior sin costos");
    expect(variacionContraAnterior(hist, "l2", "zzz").anterior).toBeNull();
  });
});

describe("detalle: costo por concepto", () => {
  const costosFilas = [
    { concepto: "aceite", cantidad: 140, neto_centavos: null, costo_neto_centavos: null, total_centavos: 76_000_000 },
    { concepto: "envase", cantidad: 200, neto_centavos: 150_000, costo_neto_centavos: 160_000, total_centavos: 38_720_000 },
    { concepto: "envase", cantidad: 300, neto_centavos: 170_000, costo_neto_centavos: 180_000, total_centavos: 65_340_000 },
  ];
  function entradaConceptos(over: Partial<EntradaConceptos> = {}): EntradaConceptos {
    return {
      desglose: desgloseSep,
      costosFilas,
      loteProduccion: { iva_pct: 21, transporte_pct: 10, envase_cobrado_sin_iva: true },
      conceptosPago: [
        { concepto: "envase", aPagarCentavos: 30_000_000, pagadoCentavos: 30_000_000, pendienteCentavos: 0 },
        { concepto: "envase", aPagarCentavos: 52_000_000, pagadoCentavos: 52_000_000, pendienteCentavos: 0 },
        { concepto: "transporte", aPagarCentavos: 18_000_000, pagadoCentavos: 18_000_000, pendienteCentavos: 0 },
      ],
      totalCostosCentavos: 250_000_000,
      aPagarCentavos: 100_000_000,
      pagadoCentavos: 100_000_000,
      saldoCentavos: 0,
      deuda: { deuda_id: "d1", debe_usd_centavos: 70_000, pagado_usd_centavos: 70_000, saldo_usd_centavos: 0, saldada_en: "2026-10-10" },
      ...over,
    };
  }
  it("IVA del envasado: pedido de sep $180.600, pedido de ago $102.900; solo con envase_cobrado_sin_iva", () => {
    expect(ivaDeEnvasado(costosFilas)).toBe(18_060_000);
    expect(
      ivaDeEnvasado([
        { concepto: "envase", cantidad: 100, neto_centavos: 150_000, costo_neto_centavos: null, total_centavos: 18_150_000 },
        { concepto: "envase", cantidad: 200, neto_centavos: 170_000, costo_neto_centavos: null, total_centavos: 41_140_000 },
      ]),
    ).toBe(10_290_000);
    const con = armarTablaConceptos(entradaConceptos());
    expect(con.filas.find((f) => f.clave === "envase")?.sub).toBe("incluye IVA 21% $ 180.600,00");
    const sin = armarTablaConceptos(entradaConceptos({ loteProduccion: { iva_pct: 21, transporte_pct: 10, envase_cobrado_sin_iva: false } }));
    expect(sin.filas.find((f) => f.clave === "envase")?.sub).toBeNull();
  });
  it("el IVA no es una fila de pagado/falta", () => {
    const t = armarTablaConceptos(entradaConceptos());
    expect(t.filas.map((f) => f.etiqueta)).not.toContain("IVA");
    const html = renderToStaticMarkup(<TablaCostoConcepto tabla={t} />);
    expect(html).not.toMatch(/<th[^>]*>\s*IVA/);
  });
  it("aceite en dólares: 'Se paga' y 'Pagado' en USD, sin sumar a pesos; costo en pesos en Costo", () => {
    const t = armarTablaConceptos(entradaConceptos());
    const aceite = t.filas[0];
    expect(aceite.etiqueta).toBe("Aceite");
    expect(aceite.sub).toBe("140 L · USD 3,50/L · dólar $ 1.400,00");
    expect(aceite.costoCentavos).toBe(160_000_000);
    expect(aceite.usd).toEqual({ debeCentavos: 70_000, pagadoCentavos: 70_000, faltaCentavos: 0, deudaId: "d1" });
    const texto = textoVisible(renderToStaticMarkup(<TablaCostoConcepto tabla={t} />));
    expect(texto).toContain("USD 700,00");
    expect(t.total.costoCentavos).toBe(250_000_000);
  });
  it("USD pendiente: la fila Aceite lleva su link Pagar a la deuda; saldada a mano no", () => {
    const pendiente = armarTablaConceptos(
      entradaConceptos({ deuda: { deuda_id: "d1", debe_usd_centavos: 70_000, pagado_usd_centavos: 0, saldo_usd_centavos: 70_000, saldada_en: null } }),
    );
    const html = renderToStaticMarkup(<TablaCostoConcepto tabla={pendiente} />);
    expect(html).toContain('href="/plata/deudas/d1/pago"');
    const manual = armarTablaConceptos(
      entradaConceptos({ deuda: { deuda_id: "d1", debe_usd_centavos: 70_000, pagado_usd_centavos: 0, saldo_usd_centavos: 70_000, saldada_en: "2026-10-10" } }),
    );
    expect(renderToStaticMarkup(<TablaCostoConcepto tabla={manual} />)).not.toContain("/plata/deudas/");
  });
  it("transporte: monto fijo, % exacto o monto cobrado", () => {
    const fijo = armarTablaConceptos(entradaConceptos({ loteProduccion: { iva_pct: 21, transporte_pct: null, envase_cobrado_sin_iva: true } }));
    expect(fijo.filas.find((f) => f.clave === "transporte")?.etiqueta).toBe("Transporte (monto fijo)");
    const cobrado = armarTablaConceptos(entradaConceptos());
    expect(cobrado.filas.find((f) => f.clave === "transporte")?.sub).toContain("monto cobrado");
    const exacto = armarTablaConceptos(
      entradaConceptos({
        desglose: [{ ...desgloseSep[0], aceite_centavos: 100_000, etiqueta_centavos: 0, envase_centavos: 0, transporte_centavos: 10_000 }],
      }),
    );
    expect(exacto.filas.find((f) => f.clave === "transporte")?.sub).toBe("10% sobre aceite, envasado y etiquetas");
  });
  it("el Total es total_costos_centavos aunque haya gastos legado; el legado no entra en Otros", () => {
    const t = armarTablaConceptos(entradaConceptos({ totalCostosCentavos: 250_000_000 }));
    expect(t.total.costoCentavos).toBe(250_000_000);
    expect(t.filas.find((f) => f.clave === "otros")).toBeUndefined();
    const conOtros = armarTablaConceptos(entradaConceptos({ desglose: [{ ...desgloseSep[0], otros_centavos: 1_000 }] }));
    expect(conOtros.filas.find((f) => f.clave === "otros")?.costoCentavos).toBe(1_000);
  });
  it("pagos sin concepto: fila extra solo si > 0; sin deuda automática avisa", () => {
    const t = armarTablaConceptos(entradaConceptos({ pagadoCentavos: 100_000_000 + 500_000, deuda: null }));
    expect(t.pagosSinConceptoCentavos).toBe(500_000);
    expect(t.aceiteSinDeuda).toBe(true);
    const texto = textoVisible(renderToStaticMarkup(<TablaCostoConcepto tabla={t} />));
    expect(texto).toContain("Pagos sin concepto");
    expect(texto).toContain("no generó una deuda automática");
    expect(armarTablaConceptos(entradaConceptos()).pagosSinConceptoCentavos).toBe(0);
  });
});

describe("detalle: pagos y caja de acciones", () => {
  it("la tabla de pagos lleva a cada gasto y suma el total; sin pagos avisa", () => {
    const html = renderToStaticMarkup(
      <TablaPagos
        hoy={HOY}
        hayAPagar
        pagos={[
          { id: "g1", monto_centavos: 2_000_000, fecha: "2026-12-12", medio_pago: "efectivo", nota: null, concepto_pago: "transporte", productos: null },
          { id: "g2", monto_centavos: 15_000_000, fecha: "2026-12-10", medio_pago: "banco", nota: null, concepto_pago: "envase", productos: { presentacion_ml: 250 } },
        ]}
      />,
    );
    expect(html).toContain('href="/gastos/g1"');
    expect(html).toContain('href="/gastos/g2"');
    expect(textoVisible(html)).toContain("Pagado $ 170.000,00");
    expect(textoVisible(renderToStaticMarkup(<TablaPagos hoy={HOY} hayAPagar pagos={[]} />))).toContain("Todavía no se registró ningún pago.");
  });
  it("con pesos pendientes: Pagar va a /pago, Actualizar costos y Editar costos están", () => {
    const html = renderToStaticMarkup(
      <HeroePedido pedidoId="p1" tieneCostos pendienteCentavos={500_000} usdPendienteCentavos={8000} deudaId="d1" />,
    );
    expect(html).toContain("text-accent");
    expect(html).toContain('href="/stock/lotes/p1/pago"');
    expect(html).not.toContain("/plata/deudas/");
    const texto = textoVisible(html);
    expect(texto).toContain("Pagar");
    expect(texto).not.toContain("Registrar pago");
    expect(texto).toContain("Actualizar costos");
    expect(texto).toContain("Editar costos");
    expect(texto).toContain("+ USD 80,00 de aceite");
  });
  it("pesos saldados y solo falta aceite en USD: Pagar va a la deuda", () => {
    const html = renderToStaticMarkup(
      <HeroePedido pedidoId="p1" tieneCostos pendienteCentavos={0} usdPendienteCentavos={8000} deudaId="d1" />,
    );
    expect(html).toContain('href="/plata/deudas/d1/pago"');
    expect(html).not.toContain('href="/stock/lotes/p1/pago"');
    expect(html).toContain("text-accent");
  });
  it("saldada a mano (USD pendiente 0): dice Pagado y no hay botón Pagar", () => {
    const html = renderToStaticMarkup(<HeroePedido pedidoId="p1" tieneCostos pendienteCentavos={0} usdPendienteCentavos={0} deudaId="d1" />);
    expect(html).not.toContain("text-accent");
    expect(textoVisible(html)).toContain("Pagado");
    expect(html).not.toContain("/pago");
    expect(html).not.toContain("/plata/deudas/");
  });
  it("sin costos: avisa en ámbar y lleva a completarlos", () => {
    const html = renderToStaticMarkup(<HeroePedido pedidoId="p1" tieneCostos={false} pendienteCentavos={0} />);
    expect(html).toContain("bg-warning-tint");
    expect(html).toContain('href="/stock/lotes/p1/costos"');
    expect(textoVisible(html)).toContain("Completar costos");
  });
  it("sin botellas en el depósito avisa bajo Actualizar costos", () => {
    const html = renderToStaticMarkup(<HeroePedido pedidoId="p1" tieneCostos pendienteCentavos={0} enDepositoTotal={0} />);
    expect(textoVisible(html)).toContain("no tiene botellas en el depósito");
  });
  it("la palabra 'lote' no se ve en la caja de acciones", () => {
    const html = renderToStaticMarkup(<HeroePedido pedidoId="p1" tieneCostos pendienteCentavos={1000} />);
    expect(textoVisible(html)).not.toMatch(LOTE);
  });
});
