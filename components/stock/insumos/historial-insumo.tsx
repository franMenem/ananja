import Link from "next/link";

import { EliminarAjusteInsumoAccion } from "@/components/stock/eliminar-ajuste-insumo-accion";
import { ListaRenglones, RenglonMovimiento } from "@/components/ui/renglon-movimiento";
import type { MovimientoInsumoConVendedor } from "@/lib/data/insumos";
import { esAjusteInsumoEliminable, formatCantidadConUnidad } from "@/lib/dominio/insumos";
import { fechaArgentinaDeTimestamp, formatFechaHora } from "@/lib/fechas";

const CLASE_LINK = "inline-flex min-h-11 items-center text-[15px] font-semibold text-primary hover:underline";

/** Origen del movimiento en una palabra: Compra, Consumo de pedido o Ajuste. */
export function fraseMovimientoInsumo(m: { gasto_id: string | null; lote_id: string | null }): string {
  if (m.gasto_id) return "Compra";
  if (m.lote_id) return "Consumo de pedido";
  return "Ajuste";
}

/** Historial de un insumo (`/stock/insumos/[id]`), un renglón por movimiento. */
export function HistorialInsumo({
  movimientos,
  unidad,
  nombreInsumo,
}: {
  movimientos: MovimientoInsumoConVendedor[];
  unidad: string;
  nombreInsumo: string;
}) {
  return (
    <ListaRenglones>
      {movimientos.map((m) => {
        const esIngreso = m.tipo === "ingreso";
        const frase = fraseMovimientoInsumo(m);
        const cantidad = formatCantidadConUnidad(m.cantidad, unidad);
        return (
          <RenglonMovimiento
            key={m.id}
            icono={esIngreso ? { glifo: "+", tono: "success" } : { glifo: "−", tono: "warning" }}
            fecha={fechaArgentinaDeTimestamp(m.created_at)}
            frase={frase}
            fraseAngosta={`${frase} · ${esIngreso ? "+" : "−"}${cantidad}`}
            cantidad={`${esIngreso ? "+" : "−"}${cantidad}`}
          >
            <p>Cargado el {formatFechaHora(m.created_at)}</p>
            {m.vendedores?.nombre && <p>Por {m.vendedores.nombre}</p>}
            {m.nota && <p>{m.nota}</p>}
            {m.gasto_id && (
              <Link prefetch={false} href={`/gastos/${m.gasto_id}`} className={`${CLASE_LINK} self-start`}>
                Ver la compra
              </Link>
            )}
            {!m.gasto_id && m.lote_id && (
              <Link prefetch={false} href={`/stock/lotes/${m.lote_id}`} className={`${CLASE_LINK} self-start`}>
                Ver el pedido
              </Link>
            )}
            {esAjusteInsumoEliminable(m) && (
              <div>
                <EliminarAjusteInsumoAccion
                  movimientoId={m.id}
                  tipo={esIngreso ? "ingreso" : "egreso"}
                  cantidad={m.cantidad}
                  unidad={unidad}
                  nombreInsumo={nombreInsumo}
                />
              </div>
            )}
          </RenglonMovimiento>
        );
      })}
    </ListaRenglones>
  );
}
