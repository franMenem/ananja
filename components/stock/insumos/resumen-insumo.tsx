import { AlcanceInsumo } from "@/components/stock/insumos/alcance-insumo";
import { InsumoUmbral } from "@/components/stock/insumo-umbral";
import { NumeroGrande } from "@/components/ui/numero-grande";
import { Tarjeta } from "@/components/ui/tarjeta";
import type { AlcancePresentacion } from "@/lib/dominio/botellas";
import { formatCantidadConUnidad } from "@/lib/dominio/insumos";

/** Cabecera de `/stock/insumos/[id]`: cuánto queda, para cuántas botellas alcanza y el mínimo editable. */
export function ResumenInsumo({
  insumoId,
  queda,
  unidad,
  umbralMinimo,
  alcance,
}: {
  insumoId: string;
  queda: number;
  unidad: string;
  umbralMinimo: number;
  alcance: AlcancePresentacion[];
}) {
  return (
    <Tarjeta
      como="section"
      aria-label="Cuánto queda"
      className="grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-[auto_auto_1fr]"
    >
      <NumeroGrande etiqueta="Queda">{formatCantidadConUnidad(queda, unidad)}</NumeroGrande>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-[15px] text-text-muted">Alcanza para</span>
        <span className="text-[20px] leading-tight font-semibold text-text">
          <AlcanceInsumo alcance={alcance} />
        </span>
      </div>
      <InsumoUmbral insumoId={insumoId} umbralMinimo={umbralMinimo} />
      <p className="text-[14px] text-text-muted md:col-span-3">
        Alcanza para = botellas que se pueden hacer con lo que queda de este insumo. Para hacer una botella hacen
        falta todos los insumos de su receta.
      </p>
    </Tarjeta>
  );
}
