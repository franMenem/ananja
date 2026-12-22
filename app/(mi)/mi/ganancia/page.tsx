import { MiGananciaVista } from "@/components/mi/ganancia-vista";
import { obtenerDeudaVendedor } from "@/lib/data/revendedores";
import { calcularDeudaConPendientes, historialPagos, ponerTextoDestino } from "@/lib/dominio/pagos-revendedor";
import { pagoComoHistorial, rendicionComoHistorial } from "@/lib/dominio/revendedores";
import {
  listarPagosRevendedor,
  obtenerMiEncargado,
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
  const [{ data: ventas }, { data: pagos }, { data: rendiciones }, deuda, encargado] = await Promise.all([
    revendedor ? listarVentasRevendedor(supabase, revendedor.id) : vacio,
    revendedor ? listarPagosRevendedor(supabase, revendedor.id) : vacio,
    revendedor ? listarRendicionesRevendedor(supabase, revendedor.id) : vacio,
    revendedor ? obtenerDeudaVendedor(supabase, revendedor.id) : Promise.resolve(null),
    revendedor ? obtenerMiEncargado(supabase) : Promise.resolve(null),
  ]);

  const historial = pagos.map(pagoComoHistorial);
  const resumenDeuda = calcularDeudaConPendientes(
    deuda ?? 0,
    historial.map((p) => ({ montoCentavos: p.montoCentavos, estado: p.estado })),
  );
  // A quién se lo dio: solo se conoce al encargado actual (RLS); cualquier
  // otro destinatario figura como "Un encargado de Ananja".
  const movimientos = ponerTextoDestino(
    historialPagos(historial, rendiciones.map(rendicionComoHistorial)),
    { nombrePorId: new Map(encargado ? [[encargado.id, encargado.nombre]] : []), contexto: "revendedora" },
  );

  return (
    <MiGananciaVista
      ventas={ventas.map((v) => ({
        fecha: v.fecha,
        cantidad: v.cantidad,
        precioVentaCentavos: v.precio_venta_centavos,
        precioCostoCentavos: v.precio_costo_centavos,
      }))}
      debeCentavos={resumenDeuda.debeCentavos}
      pendienteCentavos={resumenDeuda.pendienteCentavos}
      movimientos={movimientos}
    />
  );
}
