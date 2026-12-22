import { notFound } from "next/navigation";

import { HeroePedido } from "@/components/stock/pedido/heroe-pedido";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { VolverLink } from "@/components/volver-link";
import { TablaBotellasTamano } from "@/components/stock/pedido/tabla-botellas-tamano";
import { TablaCostoConcepto } from "@/components/stock/pedido/tabla-costo-concepto";
import { TablaPagos } from "@/components/stock/pedido/tabla-pagos";
import { CostoPorBotella } from "@/components/stock/pedido/costo-por-botella";
import { DetalleLegado } from "@/components/stock/pedido/detalle-legado";
import { obtenerDetalleLote } from "@/lib/data/lotes";
import { enManosDeLote } from "@/lib/dominio/lote-en-manos";
import { conceptosPagoLote } from "@/lib/dominio/lotes";
import { agruparPerdidasPorMotivo, itemsDeLote, sumarCobranzaLote } from "@/lib/dominio/pedidos-lote";
import {
  armarTablaConceptos,
  armarTablaTamanos,
  botellasTexto,
  tituloPedido,
  usdPendienteCentavos,
} from "@/lib/dominio/pedidos-tabla";
import { hoyEnArgentina } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * "Pedido del {fecha}": UNA sola pantalla con la caja de acciones (falta
 * pagar, Pagar, Actualizar/Editar costos) y tres tablas: botellas y costo por
 * tamaño, costo por concepto y pagos; más los `<details>` de cálculo,
 * historial y pérdidas. Esta página solo carga los datos y los compone; las
 * cuentas están en `lib/dominio/pedidos-tabla.ts`.
 */
export default async function StockLoteDetallePage({
  params,
}: PageProps<"/stock/lotes/[id]">) {
  const { id } = await params;
  const supabase = await createClient();

  // Las ~17 consultas de esta pantalla (todas independientes entre sí, en
  // UN `Promise.all`) viven en `lib/data/lotes.ts` § `obtenerDetalleLote`.
  const {
    lote,
    loteProduccion,
    desglose,
    costosFilas,
    saldo,
    stockPorLote,
    pagos,
    gastosLegacy,
    cobranzaFilas,
    perdidas,
    saldoConceptos,
    enManosFilas,
    enManosError,
    vendedores,
    deudaAceite,
    vigente,
    historialCostos,
    valoraciones,
  } = await obtenerDetalleLote(supabase, id);

  if (!lote) {
    notFound();
  }

  const items = itemsDeLote(lote);
  const hoy = hoyEnArgentina();
  const titulo = tituloPedido(lote.fecha, hoy);

  const tieneCostos = (desglose ?? []).some((d) => d.tiene_costos);

  // "0 en depósito" (aviso de CostoPorBotella junto a "Actualizar costos
  // del depósito" — actualizar el costo no cambiaría nada de lo ya
  // entregado o vendido).
  const enDepositoTotal = (stockPorLote ?? []).reduce((acc, s) => acc + (s.quedan ?? 0), 0);

  const aPagar = saldo?.a_pagar_centavos ?? 0;
  const pagado = saldo?.pagado_centavos ?? 0;
  const pendiente = saldo?.saldo_centavos ?? 0;
  const ivaPct = loteProduccion?.iva_pct ?? 21;
  const incluyeIva = loteProduccion?.precios_incluyen_iva ?? true;
  const envaseSinIva = loteProduccion?.envase_cobrado_sin_iva ?? false;

  // Pago por concepto (0038, v_saldo_lote_concepto). Los pagos viejos sin
  // concepto solo cuentan en el total (v_saldo_lote) — se muestran aparte.
  const conceptosPago = conceptosPagoLote(
    saldoConceptos ?? [],
    new Map(items.map((i) => [i.producto_id, i.presentacion_ml])),
  );

  // Lo esperado de cobro, sumado entre presentaciones (v_cobranza_lote — ver
  // lib/dominio/pedidos-lote.ts § sumarCobranzaLote).
  const cobranza = sumarCobranzaLote(
    (cobranzaFilas ?? []).map((c) => ({
      producidas: c.producidas ?? 0,
      enDeposito: c.en_deposito ?? 0,
      vendidas: c.vendidas ?? 0,
      perdidas: c.perdidas ?? 0,
      esperadoTotalCentavos: c.esperado_total_centavos ?? 0,
      esperadoPorVendidasCentavos: c.esperado_por_vendidas_centavos ?? 0,
    })),
  );

  // Pérdidas (degustación/rotura/regalo/ajuste/otro) — agrupadas por
  // motivo, sumadas entre presentaciones (v_perdidas_lote ya viene por
  // lote+producto+motivo, lib/pedidos-lote.ts § agruparPerdidasPorMotivo).
  const perdidasPorMotivo = agruparPerdidasPorMotivo(perdidas ?? []);

  // "En manos de revendedoras": lo que cada una todavía tiene de ESTE lote.
  const enManos = enManosDeLote(
    enManosFilas,
    id,
    new Map((vendedores ?? []).map((v) => [v.id, v.nombre])),
    new Map(
      items.map((i) => [
        i.producto_id,
        { nombre: i.producto_nombre, presentacionMl: i.presentacion_ml },
      ]),
    ),
  );

  const usdPendiente = usdPendienteCentavos(deudaAceite);
  const tamanos = armarTablaTamanos({
    loteId: id,
    desglose: desglose ?? [],
    vigente: vigente ?? [],
    stockPorLote: stockPorLote ?? [],
    enManos: enManosFilas,
    enManosError: enManosError !== null,
    cobranza: cobranzaFilas ?? [],
    historial: (historialCostos ?? []).map((h) => ({
      loteId: h.lote_id,
      productoId: h.producto_id,
      fecha: h.fecha,
      createdAt: h.created_at,
      costoUnitarioCentavos: h.costo_unitario_centavos,
      tieneCostos: h.tiene_costos,
    })),
  });
  const conceptos = armarTablaConceptos({
    desglose: desglose ?? [],
    costosFilas: costosFilas ?? [],
    loteProduccion: loteProduccion
      ? {
          iva_pct: loteProduccion.iva_pct,
          transporte_pct: loteProduccion.transporte_pct,
          envase_cobrado_sin_iva: loteProduccion.envase_cobrado_sin_iva,
        }
      : null,
    conceptosPago,
    totalCostosCentavos: lote.total_costos_centavos ?? 0,
    aPagarCentavos: aPagar,
    pagadoCentavos: pagado,
    saldoCentavos: pendiente,
    deuda: deudaAceite,
  });

  const resumen = [
    botellasTexto(lote.cantidad_total ?? items.reduce((a, i) => a + i.cantidad, 0)),
    ...(tieneCostos
      ? [`costo total ${formatCentavos(lote.total_costos_centavos ?? 0)}`, `pagado ${formatCentavos(pagado)}`]
      : ["sin costos cargados"]),
  ].join(" · ");

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 pb-8">
      <VolverLink href="/stock/lotes" label="pedidos" corto />

      <EncabezadoPantalla titulo={titulo} pregunta={resumen} />

      {lote.nota && <p className="text-[16px] text-text-muted">{lote.nota}</p>}

      <HeroePedido
        pedidoId={id}
        tieneCostos={tieneCostos}
        pendienteCentavos={pendiente}
        usdPendienteCentavos={usdPendiente}
        deudaId={deudaAceite?.deuda_id ?? null}
        enDepositoTotal={enDepositoTotal}
      />

      {enManosError && (
        <p role="alert" className="text-[16px] text-accent">
          {enManosError}
        </p>
      )}

      <TablaBotellasTamano
        filas={tamanos.filas}
        totales={tamanos.totales}
        enManosError={enManosError !== null}
        hoy={hoy}
        personasEnManos={enManos.personas}
        esperadoPorVendidasCentavos={cobranza.esperadoPorVendidasCentavos}
        esperadoTotalCentavos={cobranza.esperadoTotalCentavos}
      />

      {tieneCostos && <TablaCostoConcepto tabla={conceptos} />}

      <TablaPagos pagos={pagos ?? []} hoy={hoy} hayAPagar={aPagar > 0} />

      {tieneCostos && (
        <CostoPorBotella
          desglose={desglose ?? []}
          costosFilas={costosFilas ?? []}
          ivaPct={ivaPct}
          incluyeIva={incluyeIva}
          envaseSinIva={envaseSinIva}
          transportePctLote={loteProduccion?.transporte_pct ?? null}
          vigente={vigente ?? []}
          valoraciones={valoraciones ?? []}
        />
      )}

      <DetalleLegado perdidasPorMotivo={perdidasPorMotivo} gastosLegacy={gastosLegacy ?? []} />
    </div>
  );
}
