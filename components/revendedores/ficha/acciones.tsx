import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { LinkBoton } from "@/components/ui/link-boton";

/** Adónde lleva cada botón de la ficha. Las secciones son las del formulario
 * único `/revendedores/[id]/carga` (`?seccion=entrega|ventas|pago`). */
export function hrefsAcciones(vendedorId: string) {
  const base = `/revendedores/${vendedorId}`;
  return {
    entregar: `${base}/carga?seccion=entrega`,
    pago: `${base}/carga?seccion=pago`,
    venta: `${base}/carga?seccion=ventas`,
    devolucion: `${base}/devolucion`,
  };
}

// Sin `nowrap`: a 320 el texto baja de línea antes de salirse del botón.
const SECUNDARIO = `${BOTON_SECUNDARIO} flex px-2 text-[15px] leading-tight sm:px-4`;
const PRIMARIO = `${BOTON_PRIMARIO} flex px-2 text-[15px] leading-tight sm:px-4`;

/**
 * Acciones de la ficha de una revendedora: cuatro botones en una fila (2×2 en
 * celular), con "Entregar botellas" como principal.
 */
export function AccionesFicha({ vendedorId }: { vendedorId: string }) {
  const href = hrefsAcciones(vendedorId);
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      <LinkBoton prefetch={false} href={href.entregar} className={PRIMARIO}>
        Entregar botellas
      </LinkBoton>
      <LinkBoton prefetch={false} href={href.venta} className={SECUNDARIO}>
        Registrar venta
      </LinkBoton>
      <LinkBoton prefetch={false} href={href.pago} className={SECUNDARIO}>
        Registrar pago
      </LinkBoton>
      <LinkBoton prefetch={false} href={href.devolucion} className={SECUNDARIO}>
        Devolución
      </LinkBoton>
    </div>
  );
}
