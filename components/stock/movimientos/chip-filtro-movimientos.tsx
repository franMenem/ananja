import { LinkFiltro } from "@/components/stock/movimientos/link-filtro";
import { etiquetaTipo, hrefMovimientos, type FiltroMovimientos } from "@/lib/dominio/cuadre-stock";

/** "Filtrado: 500 ml · Entregas ✕": la ✕ quita tamaño y tipo (conserva el período). */
export function ChipFiltroMovimientos({ filtro, nombreTamano }: { filtro: FiltroMovimientos; nombreTamano: string | null }) {
  if (!filtro.productoId && !filtro.tipo) return null;
  const partes = [nombreTamano, filtro.tipo ? etiquetaTipo(filtro.tipo) : null].filter(Boolean).join(" · ");
  return (
    <LinkFiltro
      href={hrefMovimientos({ productoId: "", tipo: "" }, filtro)}
      aria-label={`Quitar filtro: ${partes}`}
      className="inline-flex min-h-11 items-center gap-2 self-start rounded-full border border-primary bg-primary-2 px-4 text-[15px] font-medium text-text"
    >
      <span>Filtrado: {partes}</span>
      <span aria-hidden className="text-[16px] leading-none">
        ✕
      </span>
    </LinkFiltro>
  );
}
