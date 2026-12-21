import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { LinkBoton } from "@/components/ui/link-boton";
import { hrefMovimientos, LIMITE_POR_DEFECTO, type FiltroMovimientos } from "@/lib/dominio/cuadre-stock";

/** Pie: "Mostrando 25 de 61 · suman 480 botellas" + "Ver más" (límite creciente por URL). */
export function PieMovimientos({
  filtro,
  mostrando,
  total,
  suman,
}: {
  filtro: FiltroMovimientos;
  mostrando: number;
  total: number;
  /** Suma de botellas (solo con un tipo elegido: coincide con la celda tocada); `null` si no aplica. */
  suman: number | null;
}) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-[14px] text-text-muted">
        Mostrando {mostrando} de {total}
        {suman !== null && ` · suman ${suman} botellas`}
      </p>
      {mostrando < total && (
        <LinkBoton
          href={hrefMovimientos({ limite: filtro.limite + LIMITE_POR_DEFECTO }, filtro)}
          scroll={false}
          className={`${BOTON_SECUNDARIO} px-6`}
        >
          Ver más
        </LinkBoton>
      )}
    </div>
  );
}
