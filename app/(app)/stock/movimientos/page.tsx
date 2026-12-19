import { FormPage } from "@/components/app/form-page";
import {
  HistorialMovimientosStock,
  ListaMovimientosStockEliminados,
} from "@/components/stock/historial-movimientos-stock";
import { listarMovimientosStock, listarMovimientosStockBorrados } from "@/lib/data/stock";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function StockMovimientosPage() {
  const supabase = await createClient();

  const [{ data: movimientos, error }, borrados] = await Promise.all([
    listarMovimientosStock(supabase),
    listarMovimientosStockBorrados(supabase),
  ]);

  return (
    <FormPage
      title="Movimientos"
      backHref="/stock"
      backLabel="Volver a botellas"
      pregunta="¿Qué entró y qué salió de las botellas?"
      maxWidth="none"
      pb
    >
      {error && (
        <p role="alert" className="text-[16px] text-accent">
          No se pudo cargar el historial.
        </p>
      )}

      {!error && (movimientos ?? []).length === 0 && (
        <p className="text-[16px] text-text-muted">
          Todavía no hay movimientos de stock registrados.
        </p>
      )}

      <HistorialMovimientosStock movimientos={movimientos ?? []} />

      <ListaMovimientosStockEliminados borrados={borrados} />
    </FormPage>
  );
}
