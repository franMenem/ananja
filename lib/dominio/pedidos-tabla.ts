/**
 * Datos ya masticados de las tablas de Pedidos (`/stock/lotes` y
 * `/stock/lotes/[id]`). Puro: recibe filas leídas (`lib/data/lotes.ts`) y
 * devuelve lo que las tablas solo muestran. Los números de "Quedan" salen de
 * `celdasPorPedido` (`lib/dominio/botellas-por-pedido.ts`), el MISMO cálculo
 * que la tabla de /stock (Botellas).
 *
 * Todos los montos en centavos.
 */

import { celdasPorPedido, yaSalieron, type CeldaPedido, type FilaPorLote } from "@/lib/dominio/botellas-por-pedido";
import { deudaSigueDebiendose } from "@/lib/dominio/deudas";
import type { EnManosFila } from "@/lib/dominio/lote-en-manos";
import {
  construirPedidosCards,
  type CostoHistorico,
  type EstadoPedido,
  type PedidoInput,
  type DesgloseLoteProducto,
  variacionContraAnterior,
} from "@/lib/dominio/pedidos-lote";
import { formatCentavos } from "@/lib/money";
import { envase, formatPresentacion } from "@/lib/negocio";

// ────────────────────────────────────────────────────────────────
// Fechas y textos chicos
// ────────────────────────────────────────────────────────────────

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "2026-09-08" → "8 sep"; con otro año que `hoy`: "12 dic 2025". `hoy` es "yyyy-mm-dd" (Argentina). */
export function fechaDiaMes(fechaISO: string, hoy: string): string {
  const [y, m, d] = fechaISO.split("-");
  const base = `${Number(d)} ${MESES[Number(m) - 1] ?? m}`;
  return y === hoy.split("-")[0] ? base : `${base} ${y}`;
}

/** "Pedido del 2 dic" (o "Pedido" si no hay fecha). */
export function tituloPedido(fecha: string | null | undefined, hoy: string): string {
  return fecha ? `Pedido del ${fechaDiaMes(fecha, hoy)}` : "Pedido";
}

/** "200×250 ml · 300×500 ml" (en el orden de los ítems). */
export function tamanosTexto(items: { cantidad: number; presentacionMl: number }[]): string {
  return items.map((i) => `${i.cantidad}×${formatPresentacion(i.presentacionMl)}`).join(" · ");
}

/** "800 botellas". */
export function botellasTexto(n: number): string {
  return `${n} ${envase(n)}`;
}

/** "2,5" con coma, un decimal solo si hace falta. */
function pctTexto(pct: number): string {
  return String(Math.abs(pct)).replace(".", ",");
}

// ────────────────────────────────────────────────────────────────
// USD pendiente (aceite)
// ────────────────────────────────────────────────────────────────

/**
 * USD de aceite que todavía se deben de un pedido (centavos de dólar); 0 si no
 * hay deuda o ya no "sigue debiéndose" (`deudaSigueDebiendose`: una deuda
 * marcada saldada a mano con saldo > 0 NO cuenta). Única definición para el
 * estado, la columna "Falta pagar", el botón "Pagar" y la fila Aceite.
 */
export function usdPendienteCentavos(
  deuda: { saldada_en: string | null; saldo_usd_centavos: number | null } | null | undefined,
): number {
  if (!deuda) return 0;
  const restante = deuda.saldo_usd_centavos ?? 0;
  return deudaSigueDebiendose(deuda.saldada_en, restante) ? restante : 0;
}

/** "USD 80,00". */
export function textoUsd(centavos: number): string {
  return `USD ${formatCentavos(centavos).replace(/^\$\s*/, "")}`;
}

// ────────────────────────────────────────────────────────────────
// Lista
// ────────────────────────────────────────────────────────────────

export interface FilaListaPedido {
  loteId: string;
  fecha: string;
  items: { productoId: string; presentacionMl: number; cantidad: number }[];
  botellas: number;
  tieneCostos: boolean;
  /** `v_costo_lote.total_costos_centavos` (sin legado); `null` sin costos. */
  costoTotalCentavos: number | null;
  /** `v_saldo_lote.a_pagar_centavos` (lo que se le paga al proveedor en pesos). */
  aPagarCentavos: number;
  pagadoCentavos: number;
  faltaCentavos: number;
  usdPendienteCentavos: number;
  /** `null` si el pedido no tiene fila en `v_stock_por_lote` ("—", no 0). */
  quedan: { total: number; deposito: number; revendedoras: number } | null;
  estado: EstadoPedido;
}

export interface EntradaListaPedidos {
  lotes: {
    lote_id: string | null;
    fecha: string | null;
    cantidad_total: number | null;
    total_costos_centavos: number | null;
    items: { producto_id: string; presentacion_ml: number; cantidad: number }[];
  }[];
  vigente: { lote_id: string | null; producto_id: string | null; costo_ananja_centavos: number | null; costo_ananja_calculado_centavos: number | null; tiene_costos: boolean | null }[];
  saldos: { lote_id: string | null; a_pagar_centavos: number | null; pagado_centavos: number | null; saldo_centavos: number | null }[];
  deudas: { lote_id: string | null; saldada_en: string | null; saldo_usd_centavos: number | null }[];
  stockPorLote: { lote_id: string | null; producto_id: string | null; fecha: string | null; quedan: number | null; producido: number | null }[];
  enManos: EnManosFila[];
  /** `v_stock_actual` (depósito total por tamaño). */
  stockActual: { producto_id: string | null; stock: number | null }[];
  /** `v_stock_revendedor` (en poder por persona y tamaño). */
  stockRevendedor: { producto_id: string | null; en_poder: number | null }[];
  /** `true` si no se pudo leer lo que tienen las revendedoras: "Quedan" muestra solo el depósito. */
  enManosError: boolean;
}

export interface TotalListaPedidos {
  botellas: number;
  quedan: number;
  costoTotalCentavos: number;
  pagadoCentavos: number;
  faltaCentavos: number;
  usdPendienteCentavos: number;
}

export interface SinPedido {
  deposito: number;
  revendedoras: number;
  total: number;
}

export interface TablaListaPedidos {
  filas: FilaListaPedido[];
  /** Botellas que el reparto no puede atribuir a un pedido; `null` si no hay (las dos en 0). */
  sinPedido: SinPedido | null;
  totales: TotalListaPedidos;
  /** Depósito y revendedoras en total (iguales a Botellas); `revendedoras` es `null` si falló la lectura. */
  quedanTotal: { deposito: number; revendedoras: number | null; total: number };
}

export function armarTablaListaPedidos(entrada: EntradaListaPedidos): TablaListaPedidos {
  const lotes: PedidoInput[] = entrada.lotes.map((l) => ({
    loteId: l.lote_id ?? "",
    fecha: l.fecha ?? "",
    items: l.items.map((i) => ({ productoId: i.producto_id, presentacionMl: i.presentacion_ml, cantidad: i.cantidad })),
  }));
  const desglose = new Map<string, DesgloseLoteProducto>(
    entrada.vigente.map((d) => [
      `${d.lote_id}:${d.producto_id}`,
      {
        costoAnanjaCentavos: d.costo_ananja_centavos,
        costoAnanjaCalculadoCentavos: d.costo_ananja_calculado_centavos,
        tieneCostos: d.tiene_costos ?? false,
      },
    ]),
  );
  const saldoPorLote = new Map(entrada.saldos.map((s) => [s.lote_id ?? "", s]));
  const usdPorLote = new Map(entrada.deudas.map((d) => [d.lote_id ?? "", usdPendienteCentavos(d)]));
  const cards = construirPedidosCards({
    lotes,
    desglosePorLoteProducto: desglose,
    saldoPorLote: new Map([...saldoPorLote].map(([k, s]) => [k, s.saldo_centavos ?? 0])),
    usdPendientePorLote: usdPorLote,
  });

  const porLote: FilaPorLote[] = entrada.stockPorLote
    .filter((s) => s.lote_id && s.producto_id)
    .map((s) => ({
      loteId: s.lote_id!,
      productoId: s.producto_id!,
      fecha: s.fecha ?? "",
      quedan: s.quedan ?? 0,
      producido: s.producido ?? 0,
    }));
  const productoIds = new Set<string>();
  for (const s of entrada.stockActual) if (s.producto_id) productoIds.add(s.producto_id);
  for (const s of porLote) productoIds.add(s.productoId);
  const celdas = celdasPorPedido({
    presentaciones: [...productoIds].map((productoId) => ({ productoId })),
    porLote,
    enManos: entrada.enManosError ? [] : entrada.enManos,
  });
  const lotesConFila = new Set(porLote.map((f) => f.loteId));

  const costoPorLote = new Map(entrada.lotes.map((l) => [l.lote_id ?? "", l.total_costos_centavos ?? 0]));
  const botellasPorLote = new Map(entrada.lotes.map((l) => [l.lote_id ?? "", l.cantidad_total ?? l.items.reduce((a, i) => a + i.cantidad, 0)]));

  const filas: FilaListaPedido[] = cards.map((card) => {
    const saldo = saldoPorLote.get(card.loteId);
    let quedan: FilaListaPedido["quedan"] = null;
    if (lotesConFila.has(card.loteId)) {
      let deposito = 0;
      let revendedoras = 0;
      for (const c of celdas.get(card.loteId)?.values() ?? []) {
        deposito += c.deposito;
        revendedoras += c.revendedoras;
      }
      quedan = { total: deposito + revendedoras, deposito, revendedoras };
    }
    const tieneCostos = card.estado.tipo !== "sin-costos";
    return {
      loteId: card.loteId,
      fecha: card.fecha,
      items: card.items.map((i) => ({ productoId: i.productoId, presentacionMl: i.presentacionMl, cantidad: i.cantidad })),
      botellas: botellasPorLote.get(card.loteId) ?? 0,
      tieneCostos,
      costoTotalCentavos: tieneCostos ? (costoPorLote.get(card.loteId) ?? 0) : null,
      aPagarCentavos: saldo?.a_pagar_centavos ?? 0,
      pagadoCentavos: saldo?.pagado_centavos ?? 0,
      faltaCentavos: Math.max(saldo?.saldo_centavos ?? 0, 0),
      usdPendienteCentavos: usdPorLote.get(card.loteId) ?? 0,
      quedan,
      estado: card.estado,
    };
  });

  const depositoTotal = entrada.stockActual.reduce((a, s) => a + (s.stock ?? 0), 0);
  const revTotal = entrada.enManosError ? null : entrada.stockRevendedor.reduce((a, s) => a + (s.en_poder ?? 0), 0);
  let sumaDeposito = 0;
  let sumaRev = 0;
  for (const delLote of celdas.values()) {
    for (const c of delLote.values()) {
      sumaDeposito += c.deposito;
      sumaRev += c.revendedoras;
    }
  }
  const sinDeposito = depositoTotal - sumaDeposito;
  const sinRev = revTotal === null ? 0 : revTotal - sumaRev;
  const sinPedido: SinPedido | null =
    sinDeposito !== 0 || sinRev !== 0 ? { deposito: sinDeposito, revendedoras: sinRev, total: sinDeposito + sinRev } : null;

  const totales: TotalListaPedidos = {
    botellas: filas.reduce((a, f) => a + f.botellas, 0),
    quedan: filas.reduce((a, f) => a + (f.quedan?.total ?? 0), 0) + (sinPedido?.total ?? 0),
    costoTotalCentavos: filas.reduce((a, f) => a + (f.costoTotalCentavos ?? 0), 0),
    pagadoCentavos: filas.reduce((a, f) => a + f.pagadoCentavos, 0),
    faltaCentavos: filas.reduce((a, f) => a + f.faltaCentavos, 0),
    usdPendienteCentavos: filas.reduce((a, f) => a + f.usdPendienteCentavos, 0),
  };
  return {
    filas,
    sinPedido,
    totales,
    quedanTotal: { deposito: depositoTotal, revendedoras: revTotal, total: depositoTotal + (revTotal ?? 0) },
  };
}

// ────────────────────────────────────────────────────────────────
// Detalle: botellas y costo por tamaño
// ────────────────────────────────────────────────────────────────

export interface FilaTamano {
  productoId: string;
  presentacionMl: number;
  tieneCostos: boolean;
  llegaron: number | null;
  deposito: number;
  /** `null` si no se pudo leer lo que tienen las revendedoras. */
  revendedoras: number | null;
  vendidas: number;
  perdidas: number;
  /** llegaron − depósito − revendedoras (recortado a 0); `null` si no se sabe. */
  yaSalieron: number | null;
  /** `costo_unitario_centavos`; `null` sin costos. */
  costoPorBotellaCentavos: number | null;
  /** `costo_ananja_centavos` (precio a revendedoras); `null` sin costos. */
  aRevendedorasCentavos: number | null;
  /** Calculado sin redondear, solo si difiere del redondeado. */
  calculadoCentavos: number | null;
  /** Costo vigente del depósito, solo si hubo actualización. */
  vigenteDepositoCentavos: number | null;
  variacion: ReturnType<typeof variacionContraAnterior>;
}

export interface TotalesTamanos {
  llegaron: number | null;
  deposito: number;
  revendedoras: number | null;
  vendidas: number;
  perdidas: number;
  yaSalieron: number | null;
  hayPerdidas: boolean;
  /** `yaSalieron` de alguna fila quedó recortado a 0: la cuenta de cierre no se asume. */
  cierreRecortado: boolean;
}

export interface EntradaTamanos {
  loteId: string;
  desglose: {
    producto_id: string | null;
    presentacion_ml: number | null;
    tiene_costos: boolean | null;
    costo_unitario_centavos: number | null;
    costo_ananja_centavos: number | null;
    costo_ananja_calculado_centavos: number | null;
  }[];
  vigente: { producto_id: string | null; costo_ananja_centavos: number | null; actualizado_en: string | null }[];
  stockPorLote: { producto_id: string | null; fecha: string | null; quedan: number | null; producido: number | null }[];
  enManos: EnManosFila[];
  enManosError: boolean;
  cobranza: { producto_id: string | null; vendidas: number | null; perdidas: number | null }[];
  historial: CostoHistorico[];
}

export function armarTablaTamanos(entrada: EntradaTamanos): { filas: FilaTamano[]; totales: TotalesTamanos } {
  const porLote: FilaPorLote[] = entrada.stockPorLote
    .filter((s) => s.producto_id)
    .map((s) => ({
      loteId: entrada.loteId,
      productoId: s.producto_id!,
      fecha: s.fecha ?? "",
      quedan: s.quedan ?? 0,
      producido: s.producido ?? 0,
    }));
  const productos = entrada.desglose.filter((d) => d.producto_id).map((d) => ({ productoId: d.producto_id! }));
  const celdas = celdasPorPedido({
    presentaciones: productos,
    porLote,
    enManos: entrada.enManosError ? [] : entrada.enManos,
  }).get(entrada.loteId);
  const vigente = new Map(entrada.vigente.map((v) => [v.producto_id, v]));
  const cobranza = new Map(entrada.cobranza.map((c) => [c.producto_id, c]));

  let cierreRecortado = false;
  const filas = entrada.desglose
    .filter((d) => d.producto_id)
    .map((d): FilaTamano => {
      const productoId = d.producto_id!;
      const c: CeldaPedido = celdas?.get(productoId) ?? { llegaron: null, deposito: 0, revendedoras: 0 };
      const salieron = yaSalieron(c);
      if (c.llegaron !== null && c.llegaron - c.deposito - c.revendedoras < 0) cierreRecortado = true;
      const tieneCostos = Boolean(d.tiene_costos) && d.costo_ananja_centavos != null;
      const v = vigente.get(productoId);
      // Solo se marca si el vigente del depósito difiere del precio original.
      const actualizado =
        Boolean(v?.actualizado_en) && v?.costo_ananja_centavos != null && v.costo_ananja_centavos !== d.costo_ananja_centavos;
      return {
        productoId,
        presentacionMl: d.presentacion_ml ?? 0,
        tieneCostos,
        llegaron: c.llegaron,
        deposito: c.deposito,
        revendedoras: entrada.enManosError ? null : c.revendedoras,
        vendidas: cobranza.get(productoId)?.vendidas ?? 0,
        perdidas: cobranza.get(productoId)?.perdidas ?? 0,
        yaSalieron: entrada.enManosError ? null : salieron,
        costoPorBotellaCentavos: tieneCostos ? d.costo_unitario_centavos : null,
        aRevendedorasCentavos: tieneCostos ? d.costo_ananja_centavos : null,
        calculadoCentavos:
          tieneCostos && d.costo_ananja_calculado_centavos != null && d.costo_ananja_calculado_centavos !== d.costo_ananja_centavos
            ? d.costo_ananja_calculado_centavos
            : null,
        vigenteDepositoCentavos: actualizado ? v!.costo_ananja_centavos : null,
        variacion: variacionContraAnterior(entrada.historial, entrada.loteId, productoId),
      };
    });

  const sumaNullable = (xs: (number | null)[]): number | null => (xs.some((x) => x === null) ? null : xs.reduce<number>((a, x) => a + (x ?? 0), 0));
  const totales: TotalesTamanos = {
    llegaron: sumaNullable(filas.map((f) => f.llegaron)),
    deposito: filas.reduce((a, f) => a + f.deposito, 0),
    revendedoras: sumaNullable(filas.map((f) => f.revendedoras)),
    vendidas: filas.reduce((a, f) => a + f.vendidas, 0),
    perdidas: filas.reduce((a, f) => a + f.perdidas, 0),
    yaSalieron: sumaNullable(filas.map((f) => f.yaSalieron)),
    hayPerdidas: filas.some((f) => f.perdidas > 0),
    cierreRecortado,
  };
  return { filas, totales };
}

/** Textos de "vs pedido anterior" (el `.sub` con fecha y costo anterior va aparte). */
export function textoVariacion(v: FilaTamano["variacion"]): { principal: string; tono: "sube" | "baja" | "neutro" } {
  if (v.anteriorSinCostos) return { principal: "Anterior sin costos", tono: "neutro" };
  if (!v.anterior || v.diffCentavos === null) return { principal: "Sin pedido anterior", tono: "neutro" };
  if (v.diffCentavos === 0) return { principal: "Sin cambio", tono: "neutro" };
  const signo = v.diffCentavos > 0 ? "+" : "−";
  const pct = v.pct === null ? "" : ` (${signo}${pctTexto(v.pct)}%)`;
  return {
    principal: `${signo}${formatCentavos(Math.abs(v.diffCentavos))}${pct}`,
    tono: v.diffCentavos > 0 ? "sube" : "baja",
  };
}

// ────────────────────────────────────────────────────────────────
// Detalle: costo por concepto
// ────────────────────────────────────────────────────────────────

export interface FilaConcepto {
  clave: string;
  etiqueta: string;
  sub: string | null;
  costoCentavos: number;
  /** `null` = "—" (no se paga con este pedido). */
  sePagaCentavos: number | null;
  pagadoCentavos: number | null;
  faltaCentavos: number | null;
  /** Solo aceite: montos en dólares y link a la deuda. */
  usd?: { debeCentavos: number; pagadoCentavos: number; faltaCentavos: number; deudaId: string | null };
}

export interface EntradaConceptos {
  desglose: {
    aceite_centavos: number | null;
    etiqueta_centavos: number | null;
    envase_centavos: number | null;
    transporte_centavos: number | null;
    otros_centavos: number | null;
    dolar_centavos: number | null;
    precio_litro_aceite_usd_centavos: number | null;
  }[];
  costosFilas: {
    concepto: string | null;
    cantidad: number | null;
    neto_centavos: number | null;
    costo_neto_centavos: number | null;
    total_centavos: number;
  }[];
  loteProduccion: { iva_pct: number; transporte_pct: number | null; envase_cobrado_sin_iva: boolean } | null;
  conceptosPago: { concepto: string; aPagarCentavos: number; pagadoCentavos: number; pendienteCentavos: number }[];
  /** `v_costo_lote.total_costos_centavos` */
  totalCostosCentavos: number;
  aPagarCentavos: number;
  pagadoCentavos: number;
  saldoCentavos: number;
  deuda: { deuda_id: string | null; debe_usd_centavos: number | null; pagado_usd_centavos: number | null; saldo_usd_centavos: number | null; saldada_en: string | null } | null;
}

export interface TablaConceptos {
  filas: FilaConcepto[];
  pagosSinConceptoCentavos: number;
  total: { costoCentavos: number; sePagaCentavos: number; pagadoCentavos: number; faltaCentavos: number };
  litrosAceite: number;
  /** Hubo aceite pero no generó deuda automática en dólares. */
  aceiteSinDeuda: boolean;
}

/** IVA del envasado (solo con `envase_cobrado_sin_iva`): total − neto del costo × cantidad. */
export function ivaDeEnvasado(
  costosFilas: EntradaConceptos["costosFilas"],
): number {
  return costosFilas
    .filter((f) => f.concepto === "envase")
    .reduce((a, f) => a + (f.total_centavos - Math.round((f.costo_neto_centavos ?? f.neto_centavos ?? 0) * (f.cantidad ?? 0))), 0);
}

export function armarTablaConceptos(e: EntradaConceptos): TablaConceptos {
  const suma = (k: "aceite_centavos" | "etiqueta_centavos" | "envase_centavos" | "transporte_centavos" | "otros_centavos") =>
    e.desglose.reduce((a, d) => a + (d[k] ?? 0), 0);
  const pagoDe = (concepto: string) => {
    const filas = e.conceptosPago.filter((c) => c.concepto === concepto);
    return {
      sePaga: filas.reduce((a, c) => a + c.aPagarCentavos, 0),
      pagado: filas.reduce((a, c) => a + c.pagadoCentavos, 0),
      falta: filas.reduce((a, c) => a + c.pendienteCentavos, 0),
    };
  };

  const litros = e.costosFilas.filter((f) => f.concepto === "aceite").reduce((a, f) => a + (f.cantidad ?? 0), 0);
  const usdLitro = e.desglose.find((d) => d.precio_litro_aceite_usd_centavos != null)?.precio_litro_aceite_usd_centavos ?? null;
  const dolar = e.desglose.find((d) => d.dolar_centavos != null)?.dolar_centavos ?? null;
  const litrosTxt = String(Math.round(litros * 1000) / 1000).replace(".", ",");
  const subAceite =
    litros > 0
      ? usdLitro != null && dolar != null
        ? `${litrosTxt} L · ${textoUsd(usdLitro)}/L · dólar ${formatCentavos(dolar)}`
        : `${litrosTxt} L`
      : null;

  const filas: FilaConcepto[] = [];
  const costoAceite = suma("aceite_centavos");
  if (costoAceite > 0 || litros > 0) {
    const pendiente = usdPendienteCentavos(e.deuda);
    filas.push({
      clave: "aceite",
      etiqueta: "Aceite",
      sub: subAceite,
      costoCentavos: costoAceite,
      sePagaCentavos: null,
      pagadoCentavos: null,
      faltaCentavos: null,
      usd: e.deuda
        ? {
            debeCentavos: e.deuda.debe_usd_centavos ?? 0,
            pagadoCentavos: e.deuda.pagado_usd_centavos ?? 0,
            faltaCentavos: pendiente,
            deudaId: e.deuda.deuda_id,
          }
        : undefined,
    });
  }

  const envasePago = pagoDe("envase");
  const iva = e.loteProduccion?.envase_cobrado_sin_iva ? ivaDeEnvasado(e.costosFilas) : null;
  filas.push({
    clave: "envase",
    etiqueta: "Envasado",
    sub: iva !== null && iva > 0 ? `incluye IVA ${e.loteProduccion!.iva_pct}% ${formatCentavos(iva)}` : null,
    costoCentavos: suma("envase_centavos"),
    sePagaCentavos: envasePago.sePaga,
    pagadoCentavos: envasePago.pagado,
    faltaCentavos: envasePago.falta,
  });

  filas.push({
    clave: "etiqueta",
    etiqueta: "Etiquetas",
    sub: "ya compradas, salen del stock",
    costoCentavos: suma("etiqueta_centavos"),
    sePagaCentavos: null,
    pagadoCentavos: null,
    faltaCentavos: null,
  });

  const transporte = suma("transporte_centavos");
  const pct = e.loteProduccion?.transporte_pct ?? null;
  const transportePago = pagoDe("transporte");
  let etiquetaTransporte = "Transporte";
  let subTransporte: string | null = null;
  if (pct === null) {
    etiquetaTransporte = "Transporte (monto fijo)";
  } else {
    const calculado = Math.round(((suma("aceite_centavos") + suma("envase_centavos") + suma("etiqueta_centavos")) * pct) / 100);
    // Diferencia de hasta $1 se considera el mismo monto (redondeos).
    subTransporte =
      Math.abs(calculado - transporte) <= 100
        ? `${String(pct).replace(".", ",")}% sobre aceite, envasado y etiquetas`
        : `monto cobrado (el pedido tiene ${String(pct).replace(".", ",")}%)`;
  }
  if (transporte > 0 || transportePago.sePaga > 0) {
    filas.push({
      clave: "transporte",
      etiqueta: etiquetaTransporte,
      sub: subTransporte,
      costoCentavos: transporte,
      sePagaCentavos: transportePago.sePaga,
      pagadoCentavos: transportePago.pagado,
      faltaCentavos: transportePago.falta,
    });
  }

  const otros = suma("otros_centavos");
  if (otros > 0) {
    const otrosPago = pagoDe("otro");
    filas.push({
      clave: "otros",
      etiqueta: "Otros",
      sub: "compartidos entre tamaños",
      costoCentavos: otros,
      sePagaCentavos: otrosPago.sePaga,
      pagadoCentavos: otrosPago.pagado,
      faltaCentavos: otrosPago.falta,
    });
  }

  const conceptosPagado = e.conceptosPago.reduce((a, c) => a + c.pagadoCentavos, 0);
  return {
    filas,
    pagosSinConceptoCentavos: Math.max(e.pagadoCentavos - conceptosPagado, 0),
    total: {
      costoCentavos: e.totalCostosCentavos,
      sePagaCentavos: e.aPagarCentavos,
      pagadoCentavos: e.pagadoCentavos,
      faltaCentavos: Math.max(e.saldoCentavos, 0),
    },
    litrosAceite: litros,
    aceiteSinDeuda: litros > 0 && !e.deuda,
  };
}
