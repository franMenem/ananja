import { LineaDestinoPago } from "@/components/pagos/linea-destino-pago";
import { ListaRenglones, RenglonMovimiento, type EstadoAngosto } from "@/components/ui/renglon-movimiento";
import { MEDIO_PAGO_LABELS } from "@/lib/dominio/caja";
import { formatCentavos } from "@/lib/money";
import {
  ESTADO_PAGO_LABELS,
  ESTADO_PAGO_VARIANTE,
  type MovimientoPago,
} from "@/lib/dominio/pagos-revendedor";

type HistorialPagosProps = {
  movimientos: MovimientoPago[];
  /** Muestra solo los primeros N (resumen en `/mi`). */
  limite?: number;
  vacio: string;
};

/** Cómo se ve el estado del pago en el renglón angosto (igual que en la ficha de admin). */
function estadoAngostoDePago(pago: MovimientoPago, texto: string): EstadoAngosto {
  if (pago.origen === "rendicion") return { tipo: "punto", texto, clase: "bg-text-muted" };
  if (pago.estado === "confirmado") return { tipo: "punto", texto, clase: "bg-secondary" };
  if (pago.estado === "pendiente") return { tipo: "palabra", texto, clase: "text-info" };
  return { tipo: "palabra", texto, clase: "text-accent" };
}

/**
 * Lista de pagos de una revendedora, un renglón por pago ("Pagó · medio",
 * monto y estado: por confirmar / confirmado / rechazado / registrado por un
 * admin). Tocar el renglón despliega el estado y, si fue rechazado, el motivo.
 * Es solo lectura. Las filas van sueltas: las envuelve la tarjeta de quien la
 * usa. Server Component.
 */
export function HistorialPagos({ movimientos, limite, vacio }: HistorialPagosProps) {
  const filas = limite ? movimientos.slice(0, limite) : movimientos;

  if (filas.length === 0) {
    return <p className="py-2 text-[16px] text-text-muted">{vacio}</p>;
  }

  return (
    <ListaRenglones>
      {filas.map((m) => {
        const registrado = m.origen === "rendicion";
        const estadoTexto = registrado ? "Registrado por un admin" : ESTADO_PAGO_LABELS[m.estado];
        return (
          <RenglonMovimiento
            key={m.id}
            icono={{ glifo: "$", tono: "neutro" }}
            fecha={m.fecha}
            frase={`Pagó · ${MEDIO_PAGO_LABELS[m.medioPago]}`}
            monto={formatCentavos(m.montoCentavos)}
            montoAngosto={formatCentavos(m.montoCentavos, { sinCentavosCeros: true })}
            estado={{ variante: registrado ? "neutra" : ESTADO_PAGO_VARIANTE[m.estado], texto: estadoTexto }}
            estadoAngosto={estadoAngostoDePago(m, estadoTexto)}
          >
            <p>
              <span className="font-semibold text-text">Estado:</span> {estadoTexto}
            </p>
            <LineaDestinoPago texto={m.destinoTexto} rotulo="Se lo diste a:" />
            {m.estado === "rechazado" && m.motivoRechazo && <p>Motivo: {m.motivoRechazo}</p>}
          </RenglonMovimiento>
        );
      })}
    </ListaRenglones>
  );
}
