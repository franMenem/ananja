import Link from "next/link";

import { EliminarMovimientoStockAccion } from "@/components/stock/eliminar-movimiento-stock-accion";
import { ListaRenglones, RenglonMovimiento, type TonoIcono } from "@/components/ui/renglon-movimiento";
import type { MovimientoStockBorrado, MovimientoStockRow } from "@/lib/data/stock";
import { esMovimientoStockBorrable, etiquetaMotivo } from "@/lib/dominio/movimientos-stock";
import { fechaArgentinaDeTimestamp, formatDiaMesHora, formatFechaHora, formatFechaSinAnio } from "@/lib/fechas";
import { formatPresentacion } from "@/lib/negocio";

const CLASE_LINK = "inline-flex min-h-11 items-center text-[15px] font-semibold text-primary hover:underline";

/** Ícono del renglón: "+" verde para ingresos, "−" ámbar para egresos. */
function iconoDe(esIngreso: boolean, tachado = false): { glifo: string; tono: TonoIcono } {
  if (tachado) return { glifo: esIngreso ? "+" : "−", tono: "neutro" };
  return esIngreso ? { glifo: "+", tono: "success" } : { glifo: "−", tono: "warning" };
}

/**
 * Frase del renglón: "Ingreso · Botella 500 ml" o, con motivo,
 * "Egreso · Degustación · Botella 500 ml". Un egreso de una venta sin motivo
 * guardado se rotula "Venta".
 */
export function fraseMovimientoStock(args: {
  tipo: string;
  motivo: string | null;
  conVenta: boolean;
  producto: string;
  /** Para la frase angosta, que no tiene columna de cantidad: "Egreso 6 · …". */
  cantidad?: number;
}): string {
  const partes = [`${args.tipo === "ingreso" ? "Ingreso" : "Egreso"}${args.cantidad === undefined ? "" : ` ${args.cantidad}`}`];
  const motivo = etiquetaMotivo(args.motivo) ?? (args.conVenta && args.tipo !== "ingreso" ? "Venta" : null);
  if (motivo) partes.push(motivo);
  partes.push(args.producto);
  return partes.join(" · ");
}

function nombreProducto(p: { nombre: string; presentacion_ml: number | null } | null | undefined): string {
  if (!p) return "Producto";
  return p.nombre || formatPresentacion(p.presentacion_ml);
}

function LinkLote({ loteId, fechaLote }: { loteId: string; fechaLote: string | null }) {
  return (
    <Link prefetch={false} href={`/stock/lotes/${loteId}`} className={CLASE_LINK}>
      {fechaLote ? `Pedido del ${formatFechaSinAnio(fechaLote)}` : "Pedido"}
    </Link>
  );
}

function RenglonStock({ m }: { m: MovimientoStockRow }) {
  const esIngreso = m.tipo === "ingreso";
  const producto = nombreProducto(m.productos);
  const frase = fraseMovimientoStock({ tipo: m.tipo, motivo: m.motivo, conVenta: m.comprobante_id !== null, producto });
  const signo = esIngreso ? "+" : "−";
  const angosta = fraseMovimientoStock({
    tipo: m.tipo,
    motivo: m.motivo,
    conVenta: m.comprobante_id !== null,
    producto,
    cantidad: m.cantidad,
  });
  return (
    <RenglonMovimiento
      icono={iconoDe(esIngreso)}
      fecha={fechaArgentinaDeTimestamp(m.created_at)}
      frase={frase}
      fraseAngosta={angosta}
      cantidad={`${signo}${m.cantidad}`}
    >
      <p>Cargado el {formatFechaHora(m.created_at)}</p>
      {m.vendedores?.nombre && <p>Por {m.vendedores.nombre}</p>}
      {m.nota && <p>{m.nota}</p>}
      {(m.comprobante_id || m.lote_id) && (
        <div className="flex flex-wrap items-center gap-x-4">
          {m.comprobante_id && (
            <Link prefetch={false} href={`/comprobantes/${m.comprobante_id}`} className={CLASE_LINK}>
              Ver la venta
            </Link>
          )}
          {m.lote_id && <LinkLote loteId={m.lote_id} fechaLote={m.fecha_lote} />}
        </div>
      )}
      {esMovimientoStockBorrable(m) && (
        <div>
          <EliminarMovimientoStockAccion
            movimientoId={m.id}
            cantidad={m.cantidad}
            producto={m.productos?.nombre ?? "producto"}
            fechaLote={m.fecha_lote}
          />
        </div>
      )}
    </RenglonMovimiento>
  );
}

/** Historial de `/stock/movimientos`: un solo listado que se adapta al ancho. */
export function HistorialMovimientosStock({ movimientos }: { movimientos: MovimientoStockRow[] }) {
  return (
    <ListaRenglones>
      {movimientos.map((m) => (
        <RenglonStock key={m.id} m={m} />
      ))}
    </ListaRenglones>
  );
}

/** "Eliminados (N)": los mismos renglones, en gris, sin acciones. */
export function ListaMovimientosStockEliminados({ borrados }: { borrados: MovimientoStockBorrado[] }) {
  if (borrados.length === 0) return null;
  return (
    <details className="group/eliminados mt-6">
      <summary className="flex items-center gap-1.5 text-[13px] text-text-muted select-none [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="inline-block transition-transform group-open/eliminados:rotate-90">
          ›
        </span>
        Eliminados ({borrados.length})
      </summary>
      <ListaRenglones className="mt-2">
        {borrados.map((b) => {
          const esIngreso = b.tipo === "ingreso";
          const frase = fraseMovimientoStock({ tipo: b.tipo, motivo: b.motivo, conVenta: false, producto: b.producto ?? "Producto" });
          return (
            <RenglonMovimiento
              key={b.id}
              icono={iconoDe(esIngreso, true)}
              fecha={fechaArgentinaDeTimestamp(b.created_at)}
              frase={frase}
              fraseAngosta={fraseMovimientoStock({
                tipo: b.tipo,
                motivo: b.motivo,
                conVenta: false,
                producto: b.producto ?? "Producto",
                cantidad: b.cantidad,
              })}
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
