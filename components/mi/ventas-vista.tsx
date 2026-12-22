
import { BOTON_PRIMARIO } from "@/components/ui/boton";
import { MensajeError } from "@/components/ui/campo";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { VentasFiltradas } from "@/components/mi/ventas-filtradas";
import type { MesVentasMi, VentaAgrupadaMi } from "@/lib/dominio/filtro-ventas-mi";
import { hoyISO } from "@/lib/fechas";
import { LinkBoton } from "@/components/ui/link-boton";

export type { MesVentasMi, VentaAgrupadaMi };

/**
 * Contenido de `/mi/ventas` (los datos los arma `app/(mi)/mi/ventas/page.tsx`):
 * ventas propias en una tabla agrupada por mes, más reciente primero, con el
 * total de cada mes y el de lo filtrado. En escritorio se limita a 760px para que el
 * monto no quede lejos del producto.
 */
export function MisVentasVista({
  meses,
  sinProductos = false,
}: {
  /** `null` = no se pudieron leer las ventas. */
  meses: MesVentasMi[] | null;
  /** No se pudieron leer los tamaños: las ventas salen sin su nombre. */
  sinProductos?: boolean;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 pb-8">
      <EncabezadoPantalla titulo="Mis ventas" pregunta="¿Qué vendiste?" />

      <LinkBoton prefetch={false} href="/mi/ventas/nueva" className={`${BOTON_PRIMARIO} flex w-full px-4`}>
        Registré una venta
      </LinkBoton>

      {meses === null ? (
        <MensajeError>No se pudieron cargar tus ventas.</MensajeError>
      ) : (
        <>
          {sinProductos && <MensajeError>No se pudieron cargar los tamaños.</MensajeError>}
          <VentasFiltradas meses={meses} hoy={hoyISO()} sinProductos={sinProductos} />
        </>
      )}
    </div>
  );
}
