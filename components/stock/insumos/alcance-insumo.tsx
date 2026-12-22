import type { AlcancePresentacion } from "@/lib/dominio/botellas";
import { formatNumeroInsumo } from "@/lib/dominio/insumos";
import { formatPresentacion } from "@/lib/negocio";

/**
 * "Alcanza para" de un insumo: el tamaño más grande en negrita ("3.804 de
 * 500 ml") y, debajo, los demás ("7.609 de 250 ml"). Sin receta, "Sin receta"
 * en gris.
 */
export function AlcanceInsumo({ alcance }: { alcance: AlcancePresentacion[] }) {
  if (alcance.length === 0) return <span className="text-text-muted">Sin receta</span>;
  const [primero, ...resto] = alcance;
  return (
    <>
      <span className="whitespace-nowrap">
        <b className="font-bold tabular-nums text-text">{formatNumeroInsumo(primero.unidades)}</b>{" "}
        de {formatPresentacion(primero.presentacionMl)}
      </span>
      {resto.length > 0 && (
        <span className="block text-[13px] leading-tight font-normal whitespace-nowrap text-text-muted tabular-nums">
          {resto.map((a) => `${formatNumeroInsumo(a.unidades)} de ${formatPresentacion(a.presentacionMl)}`).join(" · ")}
        </span>
      )}
    </>
  );
}
