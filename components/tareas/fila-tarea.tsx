
import { ConfirmarDepositoRapido } from "@/components/tareas/confirmar-deposito-rapido";
import { ConfirmarPagoRapido } from "@/components/tareas/confirmar-pago-rapido";
import { DepositarRapido } from "@/components/tareas/depositar-rapido";
import { BOTON_ACCION_TAREA } from "@/components/ui/boton";
import type { MedioPago } from "@/lib/dominio/caja";
import type { Tarea } from "@/lib/dominio/tareas";
import { LinkBoton } from "@/components/ui/link-boton";

/**
 * La acción de una tarea (botón rápido o "Ver"), sin contenedor: la usa
 * `TablaTareas` (Inicio y `/tareas`). "Confirmar" y "Pasar a la cuenta" (o
 * "Registrar que lo pasó", si la plata es de otra persona, con un "Ver" al
 * detalle en /plata) se resuelven en el lugar (BottomSheet); el resto lleva a
 * su pantalla con "Ver". Server Component: a los botones de acción solo les
 * pasa datos planos.
 */
export function AccionDeTarea({ tarea, medioDeposito }: { tarea: Tarea; medioDeposito: MedioPago | null }) {
  const { accion } = tarea;
  return accion?.tipo === "confirmar_pago" ? (
    <ConfirmarPagoRapido
      pagoId={accion.pagoId}
      montoCentavos={accion.montoCentavos}
      medioPago={accion.medioPago}
      fecha={accion.fecha}
      vendedorNombre={accion.vendedorNombre}
      destino={accion.destino}
      avisoDestinatario={accion.avisoDestinatario}
      comprobanteUrl={accion.comprobanteUrl ?? null}
      tieneComprobante={accion.imagenPath !== null}
    />
  ) : accion?.tipo === "confirmar_deposito" ? (
    <ConfirmarDepositoRapido
      depositoInformadoId={accion.depositoInformadoId}
      montoCentavos={accion.montoCentavos}
      medioPago={accion.medioPago}
      tenedorNombre={accion.tenedorNombre}
      comprobanteUrl={accion.comprobanteUrl ?? null}
      tieneComprobante={accion.imagenPath !== null}
    />
  ) : accion?.tipo === "depositar" ? (
    <>
      {accion.tenedorNombre !== null && (
        <LinkBoton prefetch={false} href={tarea.href} className={BOTON_ACCION_TAREA}>
          Ver
        </LinkBoton>
      )}
      <DepositarRapido
        tenedorId={accion.tenedorId}
        montoCentavos={accion.montoCentavos}
        tenedorNombre={accion.tenedorNombre}
        medioInicial={medioDeposito}
      />
    </>
  ) : (
    <LinkBoton prefetch={false} href={tarea.href} className={BOTON_ACCION_TAREA}>
      Ver
    </LinkBoton>
  );
}
