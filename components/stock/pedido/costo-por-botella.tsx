import { Tarjeta } from "@/components/ui/tarjeta";
import { construirLineasCostoBotellaDetallada } from "@/lib/dominio/costos-lote";
import { formatFechaHora } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { formatPresentacion } from "@/lib/negocio";
import type { Tables } from "@/lib/types";

type DesgloseRow = Tables<"v_costo_lote_desglose">;

type CostosFilaRow = {
  concepto: string | null;
  producto_id: string | null;
  cantidad: number | null;
  costo_unitario_centavos: number | null;
  neto_centavos: number | null;
  /** `lote_costos.costo_neto_centavos` (0053_pago_vs_costo_insumo.sql):
   * precio para EL COSTO, si se cargó uno distinto del pagado/ya comprado
   * (`neto_centavos`) — `null` = se usó `neto_centavos` tal cual. */
  costo_neto_centavos: number | null;
  envio_centavos: number | null;
  total_centavos: number;
  a_pagar_centavos: number | null;
  insumos: { nombre: string } | null;
};

/** Una fila de `v_costo_lote_vigente` (0052_costo_vigente_lote.sql) — el
 * costo VIGENTE del depósito de un producto de este pedido, que puede
 * diferir del original (`DesgloseRow`) si hubo una "actualización de
 * costos del depósito". Idéntica al original cuando nunca se actualizó
 * (`actualizado_en: null`). */
type VigenteRow = {
  producto_id: string | null;
  costo_unitario_centavos: number | null;
  costo_ananja_centavos: number | null;
  /** 0054_costo_ananja_redondeado.sql: el costo Ananja SIN redondear de
   * esta valoración — para mostrar "calculado $X" en chico cuando difiere
   * del vigente (que ya es el redondeado, si se cargó uno). */
  costo_ananja_calculado_centavos: number | null;
  precio_mayorista_sugerido_centavos: number | null;
  precio_minorista_sugerido_centavos: number | null;
  costo_ananja_original_centavos: number | null;
  actualizado_en: string | null;
};

/** Una fila de `lote_valoraciones` — historial append-only de
 * actualizaciones de costo vigente. */
type ValoracionRow = {
  id: string;
  costo_ananja_centavos: number;
  nota: string | null;
  created_at: string;
  vendedores: { nombre: string } | null;
};

type CostoPorBotellaProps = {
  desglose: DesgloseRow[];
  costosFilas: CostosFilaRow[];
  ivaPct: number;
  incluyeIva: boolean;
  /** `lotes_produccion.envase_cobrado_sin_iva` (0038, ver
   * `0053_pago_vs_costo_insumo.sql`): `true` si el proveedor cobra el envase sin
   * IVA — el costo le suma `ivaPct`, lo pagado no. */
  envaseSinIva: boolean;
  /** `lotes_produccion.transporte_pct` — solo se usa en el modo
   * directo/% (una fila `transporte` con `producto_id`, no null); el modo
   * fijo/compartido no la necesita (el reparto ya viene resuelto en
   * `transporte_centavos`). */
  transportePctLote: number | null;
  /** Costo VIGENTE del depósito por producto (0052) — `[]` si ningún
   * producto de este pedido tuvo nunca una actualización (el bloque de
   * abajo entonces no muestra nada por producto). */
  vigente: VigenteRow[];
  /** Historial de actualizaciones de costo vigente, más reciente primero. */
  valoraciones: ValoracionRow[];
};

/**
 * Lo que queda del antiguo bloque "Costo por botella" (los números por tamaño
 * viven ahora en la tabla "Botellas y costo por tamaño"): la explicación del
 * precio vigente del depósito si hubo una "actualización de costos" (0052),
 * el historial de esas actualizaciones y el cálculo detallado plegado en
 * "Ver cálculo" (aceite, etiquetas, envase, transporte, IVA, sugeridos).
 * Solo se muestra cuando el pedido ya tiene costos cargados.
 */
export function CostoPorBotella({
  desglose,
  costosFilas,
  ivaPct,
  incluyeIva,
  envaseSinIva,
  transportePctLote,
  vigente,
  valoraciones,
}: CostoPorBotellaProps) {
  const vigentePorProducto = new Map(vigente.map((v) => [v.producto_id, v]));

  return (
    <Tarjeta como="section" aria-label="Más sobre el costo" className="flex flex-col gap-3">
      {desglose.map((d) => {
        const v = vigentePorProducto.get(d.producto_id);
        if (!d.tiene_costos || !v?.actualizado_en) return null;
        const hayRedondeoVigente =
          v.costo_ananja_centavos != null &&
          v.costo_ananja_calculado_centavos != null &&
          v.costo_ananja_centavos !== v.costo_ananja_calculado_centavos;
        return (
          <div key={d.producto_id} className="flex flex-col gap-1 rounded-xl bg-background p-3">
            <p className="text-[15px] leading-snug text-text">
              {formatPresentacion(d.presentacion_ml)}: precio vigente del depósito{" "}
              <strong className="font-semibold tabular-nums">{formatCentavos(v.costo_ananja_centavos ?? 0)}</strong>
              {hayRedondeoVigente && (
                <span className="text-[14px] text-text-muted">
                  {" "}
                  (calculado {formatCentavos(v.costo_ananja_calculado_centavos!)})
                </span>
              )}
            </p>
            <p className="text-[14px] leading-snug text-text-muted">
              Actualizado el {formatFechaHora(v.actualizado_en)}, original{" "}
              {formatCentavos(v.costo_ananja_original_centavos ?? 0)}. Solo afecta a las botellas que siguen en el
              depósito; lo ya entregado o vendido conserva el costo original.
            </p>
          </div>
        );
      })}
      {valoraciones.length > 0 && (
        <details className="group">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-primary">
            Ver historial de actualizaciones
          </summary>
          <div className="mt-3 flex flex-col gap-1.5">
            {valoraciones.map((val) => (
              <p key={val.id} className="text-[14px] leading-snug text-text-muted">
                {formatFechaHora(val.created_at)} · {val.vendedores?.nombre ?? "—"} · precio a revendedoras{" "}
                {formatCentavos(val.costo_ananja_centavos)}
                {val.nota ? ` · ${val.nota}` : ""}
              </p>
            ))}
          </div>
        </details>
      )}

      <details className="group">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-primary">
          Ver cálculo
        </summary>
        <div className="mt-3 flex flex-col gap-5">
          {desglose.map((d) => {
            const filasProducto = costosFilas.filter((f) => f.producto_id === d.producto_id);
            const aceiteFila = filasProducto.find((f) => f.concepto === "aceite");
            const envaseFila = filasProducto.find((f) => f.concepto === "envase");
            const transporteDirecto = filasProducto.find((f) => f.concepto === "transporte");
            const etiquetasFilas = filasProducto.filter((f) => f.concepto === "etiqueta");

            const lineas = construirLineasCostoBotellaDetallada({
              aceite: aceiteFila
                ? {
                    cantidad: aceiteFila.cantidad ?? 0,
                    costoUnitarioCentavos: aceiteFila.costo_unitario_centavos ?? 0,
                    totalCentavos: aceiteFila.total_centavos,
                    dolarCentavos: d.dolar_centavos,
                    usdPorLitroCentavos: d.precio_litro_aceite_usd_centavos,
                  }
                : null,
              etiquetas: etiquetasFilas.map((f) => ({
                nombreInsumo: f.insumos?.nombre ?? "Etiqueta",
                cantidad: f.cantidad ?? 0,
                netoCentavos: f.neto_centavos,
                envioCentavos: f.envio_centavos,
                costoUnitarioCentavos: f.costo_unitario_centavos ?? 0,
                totalCentavos: f.total_centavos,
                costoNetoCentavos: f.costo_neto_centavos,
              })),
              envase: envaseFila
                ? {
                    cantidad: envaseFila.cantidad ?? 0,
                    netoCentavos: envaseFila.neto_centavos,
                    costoUnitarioCentavos: envaseFila.costo_unitario_centavos ?? 0,
                    totalCentavos: envaseFila.total_centavos,
                    aPagarCentavos: envaseFila.a_pagar_centavos,
                    costoNetoCentavos: envaseFila.costo_neto_centavos,
                  }
                : null,
              transporteCentavos: d.transporte_centavos ?? 0,
              transportePct: transporteDirecto ? transportePctLote : null,
              otrosCentavos: d.otros_centavos ?? 0,
              totalCentavos: d.total_centavos ?? 0,
              costoUnitarioCentavos: d.costo_unitario_centavos ?? 0,
              cantidadBotellas: d.cantidad ?? 0,
              ivaPct,
              incluyeIva,
              envaseSinIva,
            });

            return (
              <div key={d.producto_id} className="flex flex-col gap-2.5">
                <span className="text-[13px] text-text-muted">
                  {desglose.length > 1 ? formatPresentacion(d.presentacion_ml) : "Cálculo"}
                </span>
                <div className="flex flex-col gap-1.5 border-l-2 border-mark pl-4">
                  {lineas.map((linea, i) => (
                    <p key={i} className="text-[16px] leading-snug tabular-nums text-text">
                      {linea.antes}
                      <strong className="font-medium text-primary">{linea.resultado}</strong>
                    </p>
                  ))}
                </div>
                {d.tiene_costos && d.costo_ananja_centavos != null && (
                  <p className="text-[16px] leading-snug text-text">
                    Costo Ananja (incluye {d.ganancia_pct ?? "—"}% de ganancia){" "}
                    <strong className="font-medium text-primary tabular-nums">
                      {formatCentavos(d.costo_ananja_centavos)}
                    </strong>
                    {d.costo_ananja_redondeado_centavos != null &&
                      d.costo_ananja_calculado_centavos != null && (
                        <span className="text-[13px] text-text-muted">
                          {" "}
                          (calculado {formatCentavos(d.costo_ananja_calculado_centavos)})
                        </span>
                      )}
                  </p>
                )}
                {d.tiene_costos &&
                  d.precio_mayorista_sugerido_centavos != null &&
                  d.precio_minorista_sugerido_centavos != null && (
                    <p className="text-[16px] leading-snug text-text">
                      Mayorista sugerido{" "}
                      <strong className="font-medium text-primary tabular-nums">
                        {formatCentavos(d.precio_mayorista_sugerido_centavos)}
                      </strong>
                      {" · Minorista sugerido "}
                      <strong className="font-medium text-primary tabular-nums">
                        {formatCentavos(d.precio_minorista_sugerido_centavos)}
                      </strong>
                    </p>
                  )}
              </div>
            );
          })}
          {desglose.length > 1 && (
            <p className="text-[13px] leading-snug text-text-muted">
              El transporte y otros gastos compartidos se reparten según el
              volumen de cada presentación (una más grande carga más que una
              más chica).
            </p>
          )}
        </div>
      </details>
    </Tarjeta>
  );
}
