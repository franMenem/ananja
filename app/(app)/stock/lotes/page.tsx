import { TablaPedidos } from "@/components/stock/pedido/tabla-pedidos";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { LinkBoton } from "@/components/ui/link-boton";
import { obtenerListaLotes } from "@/lib/data/lotes";
import { itemsDeLote } from "@/lib/dominio/pedidos-lote";
import { armarTablaListaPedidos } from "@/lib/dominio/pedidos-tabla";
import { hoyEnArgentina } from "@/lib/fechas";
import { leerFormasProveedor } from "@/lib/proveedor-servidor";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * "Pedidos": responde "¿qué le pedimos al proveedor y cuánto falta pagar?".
 * Una tabla con una fila por pedido (tamaños, cuánto queda sin vender, costo
 * total, pagado, falta pagar y estado) y una fila Total. Las cuentas están en
 * `armarTablaListaPedidos` (`lib/dominio/pedidos-tabla.ts`); "Quedan" usa el
 * mismo cálculo que la pantalla Botellas. El detalle (tamaños, costo por
 * concepto y pagos) vive en `/stock/lotes/[id]`.
 */
export default async function StockLotesPage() {
  const supabase = await createClient();

  const [datos, proveedor] = await Promise.all([obtenerListaLotes(supabase), leerFormasProveedor()]);
  const { lotesRows, error, vigente, saldos, stockPorLote, enManosFilas, enManosError, deudasAceite, stockActual, stockRevendedor } =
    datos;

  const tabla = armarTablaListaPedidos({
    lotes: lotesRows.map((l) => ({
      lote_id: l.lote_id,
      fecha: l.fecha,
      cantidad_total: l.cantidad_total,
      total_costos_centavos: l.total_costos_centavos,
      items: itemsDeLote(l),
    })),
    vigente,
    saldos,
    deudas: deudasAceite,
    stockPorLote,
    enManos: enManosFilas,
    stockActual,
    stockRevendedor,
    enManosError: enManosError !== null,
  });

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 pb-8">
      <EncabezadoPantalla
        titulo="Pedidos"
        pregunta={`¿Qué le pedimos ${proveedor.a} y cuánto falta pagar?`}
        acciones={
          <LinkBoton prefetch={false} href="/stock/lotes/nuevo" className={`${BOTON_SECUNDARIO} flex px-4`}>
            + Nuevo pedido
          </LinkBoton>
        }
      />

      {error && (
        <p role="alert" className="text-[16px] text-accent">
          No se pudo cargar el historial de pedidos.
        </p>
      )}

      {enManosError && (
        <p role="alert" className="text-[16px] text-accent">
          No se pudo leer cuántas tienen las revendedoras; Quedan muestra solo el depósito.
        </p>
      )}

      {!error && tabla.filas.length === 0 && (
        <p className="text-[16px] text-text-muted">
          Todavía no hay pedidos registrados. &ldquo;+ Nuevo pedido&rdquo; crea el primero.
        </p>
      )}

      {tabla.filas.length > 0 && (
        <TablaPedidos tabla={tabla} hoy={hoyEnArgentina()} enManosError={enManosError !== null} />
      )}
    </div>
  );
}
