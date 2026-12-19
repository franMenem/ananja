import Link from "next/link";

import { AjusteCajaAcciones } from "@/components/caja/ajuste-caja-acciones";
import { EliminarDepositoAccion } from "@/components/caja/eliminar-deposito-accion";
import { EliminarMovimientoAccion } from "@/components/caja/eliminar-movimiento-accion";
import { ListaRenglones, RenglonMovimiento, type TonoIcono } from "@/components/ui/renglon-movimiento";
import { formatFecha } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import type { FilaMovimiento } from "@/lib/data/plata";
import type { MovimientoPlata } from "@/lib/dominio/movimientos-plata";

export interface ItemMovimiento {
  fila: FilaMovimiento;
  /** Centavos con signo que mueve el saldo de ESTA lista. */
  montoCentavos: number;
  /** Pasa plata de un lugar a otro (lista general): "⇄" sin signo. */
  neutro?: boolean;
  /** Mostrar dónde cae el movimiento (lista general de Caja). */
  mostrarDonde?: boolean;
}

/** Ícono y color de cada tipo de movimiento de plata (colores del tema). */
function iconoDe(mov: MovimientoPlata): { glifo: string; tono: TonoIcono } {
  switch (mov.tipo) {
    case "comprobante":
    case "cobro":
      return { glifo: "↗", tono: "success" };
    case "gasto":
    case "pago_deuda":
      return { glifo: "↑", tono: "neutro" };
    case "ajuste":
      return { glifo: "±", tono: "neutro" };
    case "rendicion":
      return { glifo: "$", tono: "neutro" };
    case "transferencia":
      return { glifo: "⇄", tono: "neutro" };
    case "deposito":
      return { glifo: "↓", tono: "info" };
    default: {
      const _exhaustivo: never = mov;
      return _exhaustivo;
    }
  }
}

const CLASE_LINK = "inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-primary hover:underline";

/**
 * Movimientos de plata (Plata, Mercado Pago / Banco, "en manos de") con el
 * renglón compartido `RenglonMovimiento`: ícono por tipo, título, monto con
 * signo (entrada en verde, transferencia neutra con "⇄"). Tocar el renglón
 * abre su detalle: ahí viven el link al comprobante/pedido y las acciones
 * (editar o eliminar ajuste, ver comprobante, eliminar, dónde se corrige).
 * Va dentro de una `Tarjeta`.
 */
export function ListaMovimientos({
  items,
  vacio,
}: {
  items: ItemMovimiento[];
  vacio: string;
}) {
  if (items.length === 0) {
    return <p className="py-3 text-[16px] text-text-muted">{vacio}</p>;
  }

  return (
    <ListaRenglones>
      {items.map(({ fila, montoCentavos, neutro = false, mostrarDonde = false }) => {
        const positivo = montoCentavos >= 0;
        const signo = neutro ? "⇄" : positivo ? "+" : "−";
        const monto = `${signo} ${formatCentavos(Math.abs(montoCentavos))}`;
        const montoAngosto = `${signo} ${formatCentavos(Math.abs(montoCentavos), { sinCentavosCeros: true })}`;

        return (
          <RenglonMovimiento
            key={fila.key}
            icono={iconoDe(fila.mov)}
            fecha={fila.fecha}
            frase={fila.titulo}
            sufijo={mostrarDonde ? fila.donde : undefined}
            monto={monto}
            montoAngosto={montoAngosto}
            tonoMonto={neutro ? "neutro" : positivo ? "positivo" : "negativo"}
          >
            {fila.detalle && <p>{fila.detalle}</p>}
            <p>{[fila.donde, formatFecha(fila.fecha)].filter(Boolean).join(" · ")}</p>
            {fila.href && fila.href !== fila.corregirEn?.href && (
              <Link prefetch={false} href={fila.href} className={CLASE_LINK}>
                Ver el detalle
              </Link>
            )}
            {fila.ajuste && (
              <AjusteCajaAcciones
                ajusteId={fila.id}
                medioPago={fila.ajuste.medioPago}
                montoCentavos={fila.ajuste.montoCentavos}
                nota={fila.ajuste.nota}
                fecha={fila.fecha}
                className="flex gap-3"
              />
            )}
            {fila.deposito && (
              <div className="flex gap-3">
                {fila.comprobanteUrl && (
                  <a
                    href={fila.comprobanteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-11 items-center text-[14px] text-text-muted hover:text-primary"
                  >
                    Ver comprobante
                  </a>
                )}
                {/* `contents`: el botón Eliminar queda en esta misma fila,
                    al lado del link, sin su propio contenedor. */}
                <EliminarDepositoAccion
                  depositoId={fila.id}
                  medioPago={fila.deposito.medioPago}
                  montoCentavos={fila.deposito.montoCentavos}
                  tenedor={fila.deposito.tenedor}
                  className="contents"
                />
              </div>
            )}
            {fila.eliminar && <EliminarMovimientoAccion id={fila.id} accion={fila.eliminar} className="flex gap-3" />}
            {fila.corregirEn && (
              <Link
                prefetch={false}
                href={fila.corregirEn.href}
                className="inline-flex min-h-11 items-center self-start break-words text-[14px] text-text-muted hover:text-primary"
              >
                {fila.corregirEn.texto}
              </Link>
            )}
          </RenglonMovimiento>
        );
      })}
    </ListaRenglones>
  );
}
