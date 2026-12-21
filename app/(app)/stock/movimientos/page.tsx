import { VistaMovimientosStock } from "@/components/stock/movimientos/vista-movimientos";
import { leerHistorialStock, resolverQuien } from "@/lib/data/movimientos-stock";
import { listarMovimientosStockBorrados } from "@/lib/data/stock";
import { paramsDeNext, parsearFiltroMovimientos } from "@/lib/dominio/cuadre-stock";
import { hoyEnArgentina } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function StockMovimientosPage({ searchParams }: PageProps<"/stock/movimientos">) {
  const pedido = parsearFiltroMovimientos(paramsDeNext(await searchParams));
  const supabase = await createClient();
  const [historial, borrados] = await Promise.all([leerHistorialStock(supabase), listarMovimientosStockBorrados(supabase)]);
  return (
    <VistaMovimientosStock
      historial={historial}
      borrados={borrados}
      pedido={pedido}
      hoy={hoyEnArgentina()}
      resolverQuien={(visibles, entregas) => resolverQuien(supabase, visibles, entregas)}
    />
  );
}
