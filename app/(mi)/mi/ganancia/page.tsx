import { MiGananciaVista } from "@/components/mi/ganancia-vista";
import { leerDeudaVendedor } from "@/lib/data/revendedores";
import { calcularDeudaConPendientes, historialPagos, ponerTextoDestino } from "@/lib/dominio/pagos-revendedor";
import { pagoComoHistorial, rendicionComoHistorial } from "@/lib/dominio/revendedores";
import {
  listarPagosRevendedor,
  leerMiEncargado,
  listarRendicionesRevendedor,
  listarVentasRevendedor,
} from "@/lib/revendedores";
import { sesionActual } from "@/lib/sesion-actual";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * `/mi/ganancia` — "Tu ganancia" completa (total, gráfico y por mes, ver
 * `GananciaRevendedor`) más lo que le debe a Ananja y todos sus pagos con su
 * estado (pendiente de confirmar / confirmado / rechazado), incluidas las
 * rendiciones que un admin cargó directo. La vista está en
 * `components/mi/ganancia-vista.tsx`.
 */
export default async function MiGananciaPage() {
  const supabase = await createClient();
  const { vendedor: revendedor } = await sesionActual();

  // `app/(mi)/layout.tsx` ya garantiza acceso — `revendedor` nunca
  // debería ser `null` acá, pero se cubre igual (todo en 0) en vez de
  // asumirlo con `!`.
  const vacio = Promise.resolve({ data: [], error: null });
  const sinDato = Promise.resolve({ data: null, error: null });
  // Cada lectura conserva su `error`: la vista muestra "—" o un aviso, nunca
  // $0, "Al día" ni "Todavía no…".
  const [ventas, pagos, rendiciones, deuda, encargado] = await Promise.all([
    revendedor ? listarVentasRevendedor(supabase, revendedor.id) : vacio,
    revendedor ? listarPagosRevendedor(supabase, revendedor.id) : vacio,
    revendedor ? listarRendicionesRevendedor(supabase, revendedor.id) : vacio,
    revendedor ? leerDeudaVendedor(supabase, revendedor.id) : sinDato,
    revendedor ? leerMiEncargado(supabase) : sinDato,
  ]);

  const historial = pagos.data.map(pagoComoHistorial);
  const resumenDeuda = calcularDeudaConPendientes(
    deuda.data ?? 0,
    historial.map((p) => ({ montoCentavos: p.montoCentavos, estado: p.estado })),
  );
  // A quién se lo dio: solo se conoce al encargado actual (RLS); cualquier
  // otro destinatario figura como "Un encargado de Ananja".
  const movimientos = ponerTextoDestino(
    historialPagos(historial, rendiciones.data.map(rendicionComoHistorial)),
    {
      nombrePorId: new Map(encargado.data ? [[encargado.data.id, encargado.data.nombre]] : []),
      contexto: "revendedora",
    },
  );

  return (
    <MiGananciaVista
      ventas={
        ventas.error
          ? null
          : ventas.data.map((v) => ({
              fecha: v.fecha,
              cantidad: v.cantidad,
              precioVentaCentavos: v.precio_venta_centavos,
              precioCostoCentavos: v.precio_costo_centavos,
            }))
      }
      debeCentavos={deuda.error ? null : resumenDeuda.debeCentavos}
      pendienteCentavos={pagos.error ? null : resumenDeuda.pendienteCentavos}
      // Sin encargado leído no se nombra a quién fue la plata (como en `/mi`).
      movimientos={
        pagos.error || rendiciones.error
          ? null
          : encargado.error
            ? movimientos.map((m) => ({ ...m, destinoTexto: null }))
            : movimientos
      }
    />
  );
}
