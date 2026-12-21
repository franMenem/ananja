import { LinkFiltro } from "@/components/stock/movimientos/link-filtro";
import { claseChip } from "@/components/ui/chip";
import {
  PERIODOS_STOCK,
  descripcionRango,
  hrefMovimientos,
  type FiltroMovimientos,
  type RangoPeriodo,
} from "@/lib/dominio/cuadre-stock";

/** Chips Este mes · Mes pasado · Este año · Todo + el rango real en gris. Conservan tamaño y tipo, borran `n`. */
export function SelectorPeriodo({ filtro, rango }: { filtro: FiltroMovimientos; rango: RangoPeriodo }) {
  return (
    <div className="flex flex-col gap-2">
      <nav aria-label="Período" className="flex flex-wrap gap-2">
        {PERIODOS_STOCK.map((p) => (
          <LinkFiltro
            key={p.value}
            href={hrefMovimientos({ periodo: p.value }, filtro)}
            aria-current={filtro.periodo === p.value ? "page" : undefined}
            className={claseChip(filtro.periodo === p.value)}
          >
            {p.label}
          </LinkFiltro>
        ))}
      </nav>
      <p className="text-[14px] text-text-muted">{descripcionRango(rango)}</p>
    </div>
  );
}
