import Link from "next/link";

import { EliminarMovimientoStockAccion } from "@/components/stock/eliminar-movimiento-stock-accion";
import { Pastilla, type VariantePastilla } from "@/components/ui/pastilla";
import type { EntregaParaMovimientos, QuienDeMovimientos } from "@/lib/data/movimientos-stock";
import {
  etiquetaTipo,
  motivoDeSalida,
  type FilaMovimiento,
  type TipoMovimientoStock,
} from "@/lib/dominio/cuadre-stock";
import { esMovimientoStockBorrable } from "@/lib/dominio/movimientos-stock";
import { formatDiaMesAbrev, formatFecha, formatFechaHora } from "@/lib/fechas";

// Mismo criterio que el cuadre: texto en el `td` (`CELDA`), contenido con
// botón/link en `p-0` (`CELDA_CON_BOTON`, el padding lo pone el hijo). Nunca
// `px-*` y `p-0` juntos en un mismo className.
const CELDA = "border-b border-line px-3 py-2 align-middle";
const CELDA_CON_BOTON = "border-b border-line p-0 align-middle";
const TH = "border-b border-line px-3 py-2 font-normal whitespace-normal";
const LINK = "inline-flex min-h-11 items-center text-text underline decoration-[#d0cec8] underline-offset-4";
const LINK_ACCION = "inline-flex min-h-11 items-center text-[15px] font-medium text-primary underline underline-offset-4";

const VARIANTE: Record<TipoMovimientoStock, VariantePastilla> = {
  entrada: "ok",
  entrega: "aviso",
  venta: "aviso",
  devolucion: "confirmar",
  salida: "neutra",
};

function Persona({ id, nombre }: { id: string | null; nombre: string | null }) {
  if (!nombre) return <span className="text-text-muted">—</span>;
  if (!id) return <span>{nombre}</span>;
  return (
    <Link prefetch={false} href={`/revendedores/${id}`} className={LINK}>
      {nombre}
    </Link>
  );
}

function Quien({
  f,
  entrega,
  quien,
}: {
  f: FilaMovimiento;
  entrega: EntregaParaMovimientos | undefined;
  quien: QuienDeMovimientos;
}) {
  const personaId = entrega?.vendedor_id ?? null;
  const persona = personaId ? (quien.personas.get(personaId) ?? null) : null;

  if (f.clase === "entrada") return <span className="text-text-muted">—</span>;

  if (f.clase === "salida") {
    const motivo = motivoDeSalida(f);
    const cargo = f.vendedorId ? quien.personas.get(f.vendedorId) : null;
    return (
      <div className="flex flex-col gap-0.5">
        <span>{motivo ? (f.motivo === "venta" ? "Salida · Venta" : motivo) : "Salida"}</span>
        {f.nota && (
          <span title={f.nota} className="line-clamp-2 text-[14px] text-text-muted">
            {f.nota}
          </span>
        )}
        {cargo && <span className="text-[13px] text-text-muted">Cargó {cargo}</span>}
      </div>
    );
  }

  if (f.clase === "venta" && f.comprobanteId) {
    const c = quien.comprobantes.get(f.comprobanteId);
    return (
      <div className="flex flex-col">
        {c?.clienteId && c.cliente ? (
          <Link prefetch={false} href={`/clientes/${c.clienteId}`} className={LINK}>
            {c.cliente}
          </Link>
        ) : (
          <span className="text-text-muted">{c ? "Sin cliente" : "—"}</span>
        )}
        <Link prefetch={false} href={`/comprobantes/${f.comprobanteId}`} className={LINK_ACCION}>
          Ver la venta
        </Link>
      </div>
    );
  }

  // Entrega, devolución, venta deshecha o venta "agarra directo": la persona de la entrega.
  return (
    <div className="flex flex-col gap-0.5">
      <Persona id={personaId} nombre={persona} />
      {(f.clase === "entrega" || f.clase === "devolucion") && entrega && !entrega.automatica && persona && (
        <span className="text-[13px] text-text-muted">Se corrige desde la ficha de {persona}</span>
      )}
      {f.clase === "venta" && !f.deshecha && <span className="text-[13px] text-text-muted">agarró del depósito</span>}
    </div>
  );
}

/**
 * Lista de movimientos de `/stock/movimientos`: Fecha | Qué pasó | Tamaño |
 * Pedido | Cantidad | Quién | acciones. Recibe las filas ya filtradas y
 * recortadas; los nombres vienen resueltos (`resolverQuien`).
 */
export function TablaMovimientosStock({
  filas,
  nombresProducto,
  entregas,
  quien,
}: {
  filas: FilaMovimiento[];
  nombresProducto: ReadonlyMap<string, string>;
  entregas: ReadonlyMap<string, EntregaParaMovimientos>;
  quien: QuienDeMovimientos;
}) {
  return (
    <section aria-label="Movimientos de botellas" className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="@container">
        <div className="isolate overflow-x-auto">
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-[16px]">
            <thead>
              <tr className="text-left text-[14px] text-text-muted">
                <th
                  scope="col"
                  className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left font-normal lg:px-5"
                >
                  Fecha
                </th>
                <th scope="col" className={`${TH} text-left`}>
                  Qué pasó
                </th>
                <th scope="col" className={`${TH} text-left`}>
                  Tamaño
                </th>
                <th scope="col" className={`${TH} text-left`}>
                  Pedido
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  Cantidad
                </th>
                <th scope="col" className={`${TH} text-left`}>
                  Quién
                </th>
                <th scope="col" className="relative border-b border-line py-2 pl-3 pr-4 text-right font-normal lg:pr-5">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const entrega = f.entregaId ? entregas.get(f.entregaId) : undefined;
                const nombre = nombresProducto.get(f.productoId) ?? "Producto";
                const fechaLote = f.loteId ? (quien.lotes.get(f.loteId) ?? null) : null;
                const entra = f.tipoBase === "ingreso";
                const titulo =
                  formatFechaHora(f.createdAt) +
                  (entrega && entrega.fecha !== f.fecha ? ` · Fecha de la entrega: ${formatFecha(entrega.fecha)}` : "");
                const borrable = esMovimientoStockBorrable({
                  tipo: f.tipoBase,
                  comprobante_id: f.comprobanteId,
                  entrega_id: f.entregaId,
                });
                return (
                  <tr key={f.id}>
                    <th
                      scope="row"
                      title={titulo}
                      className="sticky left-0 z-10 max-w-[9rem] border-b border-line bg-surface px-4 py-2 text-left align-middle font-normal break-words text-text lg:px-5"
                    >
                      {formatDiaMesAbrev(f.fecha)}
                    </th>
                    <td className={CELDA}>
                      <div className="flex flex-col items-start gap-1">
                        <Pastilla variante={VARIANTE[f.clase]}>{etiquetaTipo(f.clase)}</Pastilla>
                        {f.deshecha && <span className="text-[13px] text-text-muted">Venta deshecha</span>}
                      </div>
                    </td>
                    <td className={`${CELDA} break-words`}>{nombre}</td>
                    <td className={CELDA_CON_BOTON}>
                      {f.loteId ? (
                        <Link
                          prefetch={false}
                          href={`/stock/lotes/${f.loteId}`}
                          className="flex min-h-11 items-center px-3 text-[15px] font-medium whitespace-nowrap text-primary underline underline-offset-4"
                        >
                          {fechaLote ? `Pedido ${formatDiaMesAbrev(fechaLote)}` : "Pedido"}
                        </Link>
                      ) : (
                        <div className="flex min-h-11 items-center px-3 text-text-muted">—</div>
                      )}
                    </td>
                    <td
                      className={`${CELDA} text-right font-semibold tabular-nums ${entra ? "text-secondary" : "text-text"}`}
                    >
                      {entra ? "+" : "−"}
                      {f.cantidad}
                    </td>
                    <td className={`${CELDA} max-w-[14rem] break-words`}>
                      <Quien f={f} entrega={entrega} quien={quien} />
                    </td>
                    <td className="border-b border-line py-2 pl-3 pr-4 text-right align-middle lg:pr-5">
                      {borrable && (
                        <EliminarMovimientoStockAccion
                          movimientoId={f.id}
                          cantidad={f.cantidad}
                          producto={nombre}
                          fechaLote={fechaLote}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
