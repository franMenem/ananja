import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { LinkBoton } from "@/components/ui/link-boton";
import { Pastilla } from "@/components/ui/pastilla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { estadoPedido } from "@/lib/dominio/pedidos-lote";
import { textoUsd } from "@/lib/dominio/pedidos-tabla";
import { formatCentavos } from "@/lib/money";
import Link from "next/link";

/**
 * Caja de acciones del detalle de un pedido: "Falta pagar" (rojo si hay algo
 * pendiente, en pesos o en dólares de aceite) y los botones Pagar, Actualizar
 * costos y el link Editar costos. A dónde va `Pagar`:
 *  - faltan pesos → `/stock/lotes/[id]/pago` (esa pantalla da 404 si no hay saldo en pesos);
 *  - pesos saldados y solo falta aceite en dólares → la deuda (`/plata/deudas/[id]/pago`).
 * Si faltan las dos cosas, `Pagar` va a los pesos y la fila Aceite de la tabla de
 * costo lleva su propio "Pagar". Sin costos, avisa en ámbar y lleva a completarlos.
 */
export function HeroePedido({
  pedidoId,
  tieneCostos,
  pendienteCentavos,
  usdPendienteCentavos = 0,
  deudaId = null,
  enDepositoTotal,
}: {
  pedidoId: string;
  tieneCostos: boolean;
  pendienteCentavos: number;
  /** `usdPendienteCentavos()` de `lib/dominio/pedidos-tabla.ts`. */
  usdPendienteCentavos?: number;
  deudaId?: string | null;
  /** Botellas en el depósito de este pedido (0 → aviso bajo "Actualizar costos"). */
  enDepositoTotal?: number;
}) {
  const { tipo } = estadoPedido({ tieneCostos, saldoCentavos: pendienteCentavos, usdPendienteCentavos });

  if (tipo === "sin-costos") {
    return (
      <Tarjeta como="section" aria-label="Estado del pedido" className="flex flex-col gap-3">
        <Pastilla variante="aviso" className="w-fit">
          Sin costos
        </Pastilla>
        <p className="text-[16px] text-text">Todavía no sabemos cuánto costó ni cuánto hay que pagar.</p>
        <LinkBoton prefetch={false} href={`/stock/lotes/${pedidoId}/costos`} className={`${BOTON_PRIMARIO} flex px-4 sm:w-fit`}>
          Completar costos
        </LinkBoton>
      </Tarjeta>
    );
  }

  const debe = tipo === "falta";
  const pagarHref =
    pendienteCentavos > 0
      ? `/stock/lotes/${pedidoId}/pago`
      : usdPendienteCentavos > 0 && deudaId
        ? `/plata/deudas/${deudaId}/pago`
        : null;
  return (
    <Tarjeta como="section" aria-label="Cuánto falta pagar" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-1">
          <span className="text-[14px] text-text-muted">Falta pagar</span>
          <span className={`text-[32px] leading-tight font-bold tabular-nums ${debe ? "text-accent" : "text-text"}`}>
            {formatCentavos(Math.max(pendienteCentavos, 0))}
          </span>
          {usdPendienteCentavos > 0 && (
            <span className="text-[16px] font-semibold text-accent tabular-nums">
              + {textoUsd(usdPendienteCentavos)} de aceite
            </span>
          )}
          {!debe && (
            <Pastilla variante="ok" className="mt-1 w-fit">
              Pagado
            </Pastilla>
          )}
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          {pagarHref && (
            <LinkBoton prefetch={false} href={pagarHref} className={`${BOTON_PRIMARIO} flex px-4`}>
              Pagar
            </LinkBoton>
          )}
          <LinkBoton prefetch={false} href={`/stock/lotes/${pedidoId}/actualizar-costos`} className={`${BOTON_SECUNDARIO} flex px-4`}>
            Actualizar costos
          </LinkBoton>
          <Link
            prefetch={false}
            href={`/stock/lotes/${pedidoId}/costos`}
            className="inline-flex min-h-11 items-center justify-center text-[16px] font-semibold text-primary underline decoration-mark underline-offset-4"
          >
            Editar costos
          </Link>
        </div>
      </div>
      {enDepositoTotal === 0 && (
        <p className="text-[14px] leading-snug text-text-muted">
          Este pedido no tiene botellas en el depósito: actualizar el costo no cambiaría nada de lo ya entregado o
          vendido.
        </p>
      )}
    </Tarjeta>
  );
}
