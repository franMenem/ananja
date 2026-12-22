import Link from "next/link";

import { ListaRenglones, RenglonMovimiento } from "@/components/ui/renglon-movimiento";
import type { MovimientoStockBorrado } from "@/lib/data/stock";
import { etiquetaMotivo } from "@/lib/dominio/movimientos-stock";
import { fechaArgentinaDeTimestamp, formatDiaMesHora, formatFechaHora, formatFechaSinAnio } from "@/lib/fechas";

const CLASE_LINK = "inline-flex min-h-11 items-center text-[15px] font-semibold text-primary hover:underline";

/** Un ingreso de una entrega es de su devolución; el egreso, de la entrega. */
function rotuloDeEntrega(tipo: string, existe: boolean | null): string {
  const cosa = tipo === "ingreso" ? "devolución" : "entrega";
  if (existe === true) return `Quitado de una ${cosa}`;
  if (existe === false) return `${cosa === "entrega" ? "Entrega" : "Devolución"} eliminada`;
  return `De una ${cosa}`;
}

/** Frase del renglón de un eliminado: "Egreso · Degustación · Botella 500 ml". `cantidad` para la frase angosta. */
export function fraseMovimientoStock(args: {
  tipo: string;
  motivo: string | null;
  producto: string;
  cantidad?: number;
  /** El movimiento era de una entrega o devolución; `existe`: sigue cargada. */
  entrega?: { existe: boolean | null } | null;
}): string {
  const queFue = args.entrega
    ? rotuloDeEntrega(args.tipo, args.entrega.existe)
    : args.tipo === "ingreso"
      ? "Ingreso"
      : "Egreso";
  const partes = [`${queFue}${args.cantidad === undefined ? "" : ` ${args.cantidad}`}`];
  const motivo = args.entrega ? null : etiquetaMotivo(args.motivo);
  if (motivo) partes.push(motivo);
  partes.push(args.producto);
  return partes.join(" · ");
}

function LinkLote({ loteId, fechaLote }: { loteId: string; fechaLote: string | null }) {
  return (
    <Link prefetch={false} href={`/stock/lotes/${loteId}`} className={CLASE_LINK}>
      {fechaLote ? `Pedido del ${formatFechaSinAnio(fechaLote)}` : "Pedido"}
    </Link>
  );
}

/** "Eliminados (N)": los mismos renglones, en gris, sin acciones. */
export function ListaMovimientosStockEliminados({ borrados }: { borrados: MovimientoStockBorrado[] }) {
  if (borrados.length === 0) return null;
  return (
    <details className="group/eliminados mt-6">
      <summary className="flex min-h-11 items-center gap-1.5 text-[13px] text-text-muted select-none [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="inline-block transition-transform group-open/eliminados:rotate-90">
          ›
        </span>
        Eliminados ({borrados.length})<span className="ml-2">· No suman en el cuadre</span>
      </summary>
      <ListaRenglones className="mt-2">
        {borrados.map((b) => {
          const esIngreso = b.tipo === "ingreso";
          const datos = {
            tipo: b.tipo,
            motivo: b.motivo,
            producto: b.producto ?? "Producto",
            entrega: b.entrega_id ? { existe: b.entrega_existe } : null,
          };
          const frase = fraseMovimientoStock(datos);
          return (
            <RenglonMovimiento
              key={b.id}
              icono={{ glifo: esIngreso ? "+" : "−", tono: "neutro" as const }}
              fecha={fechaArgentinaDeTimestamp(b.created_at)}
              frase={frase}
              fraseAngosta={fraseMovimientoStock({ ...datos, cantidad: b.cantidad })}
              cantidad={`${esIngreso ? "+" : "−"}${b.cantidad}`}
              estado={{ variante: "neutra", texto: "Eliminado" }}
              estadoAngosto={{ tipo: "palabra", texto: "Eliminado", clase: "text-text-muted" }}
            >
              <p>Cargado el {formatFechaHora(b.created_at)}</p>
              <p>
                Eliminado por {b.borrado_por ?? "alguien"} el {formatDiaMesHora(b.borrado_at)}
              </p>
              {b.nota && <p>{b.nota}</p>}
              {b.lote_id && <LinkLote loteId={b.lote_id} fechaLote={b.fecha_lote} />}
            </RenglonMovimiento>
          );
        })}
      </ListaRenglones>
    </details>
  );
}
