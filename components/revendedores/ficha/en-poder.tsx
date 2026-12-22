import { PrecioRevendedorRow } from "@/components/revendedores/precio-revendedor-row";
import { Aviso } from "@/components/ui/aviso";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TOTAL,
} from "@/components/ui/tabla";
import type { ColumnaEnMano, TablaEnMano } from "@/lib/dominio/ficha-botellas";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO } from "@/lib/negocio";

function rotuloColumna(c: ColumnaEnMano, anioActual: string): string {
  if (c.tipo === "anteriores") return "Anteriores";
  if (c.tipo === "sin-pedido") return "Sin pedido";
  return c.fecha === null ? "Pedido sin fecha" : `Pedido ${fechaDeTabla(c.fecha, anioActual)}`;
}

const Raya = () => <span className="text-text-muted">—</span>;
const plata = (n: number | null) => (n === null ? "—" : formatCentavos(n));

/** "Lo que tiene en la mano": tamaño × pedido, con "Tiene" y lo que vale a
 * costo de Ananja. "Tiene" va pegado a Tamaño para que se vea sin deslizar. */
export function EnPoderFicha({
  tabla,
  anioActual,
  avisos = [],
}: {
  tabla: TablaEnMano;
  anioActual: string;
  /** Lecturas que fallaron. */
  avisos?: string[];
}) {
  const vacia = avisos.length === 0 && tabla.totalTiene !== null && tabla.filas.length === 0;
  return (
    <section aria-labelledby="ficha-tiene" className="flex min-w-0 flex-col gap-2">
      <h2 id="ficha-tiene" className="text-[20px] leading-tight font-semibold text-text">
        Lo que tiene en la mano
      </h2>
      {avisos.map((a) => (
        <Aviso key={a} role="alert">
          {a}
        </Aviso>
      ))}
      {tabla.repartoInconsistente && (
        <Aviso role="alert">El reparto por pedido no coincide con lo que tiene: se muestra solo el total.</Aviso>
      )}
      {vacia ? (
        <p className="py-2 text-[16px] text-text-muted">No tiene botellas ahora</p>
      ) : (
        <ContenedorTabla aria-labelledby="ficha-tiene">
          <table className={TABLA}>
            <thead>
              <tr className={FILA_ENCABEZADO}>
                <th scope="col" className={TH_PRIMERA}>
                  Tamaño
                </th>
                <th scope="col" className={TH_NUMERO}>
                  Tiene
                </th>
                {tabla.columnas.map((c) => (
                  <th key={c.clave} scope="col" className={TH_NUMERO}>
                    {rotuloColumna(c, anioActual)}
                  </th>
                ))}
                <th scope="col" className={TH_NUMERO}>
                  Vale a costo
                </th>
              </tr>
            </thead>
            <tbody>
              {tabla.filas.map((f) => (
                <tr key={f.productoId}>
                  <th scope="row" className={CELDA_PRIMERA}>
                    {f.etiqueta}
                  </th>
                  <td className={`${CELDA_NUMERO} font-bold`}>{f.tiene ?? <Raya />}</td>
                  {f.porColumna.map((n, i) => (
                    <td key={tabla.columnas[i].clave} className={CELDA_NUMERO}>
                      {n === 0 ? <Raya /> : n}
                    </td>
                  ))}
                  <td className={`${CELDA_NUMERO} whitespace-nowrap`}>{plata(f.valeCentavos)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={FILA_TOTAL}>
                <th scope="row" className={TH_TOTAL}>
                  Total
                </th>
                <td className={CELDA_TOTAL}>{tabla.totalTiene ?? "—"}</td>
                {tabla.totalPorColumna.map((n, i) => (
                  <td key={tabla.columnas[i].clave} className={CELDA_TOTAL}>
                    {n}
                  </td>
                ))}
                <td className={`${CELDA_TOTAL} whitespace-nowrap`}>{plata(tabla.totalValeCentavos)}</td>
              </tr>
            </tfoot>
          </table>
        </ContenedorTabla>
      )}
    </section>
  );
}

export type ProductoConPrecio = {
  id: string;
  nombre: string;
  enPoder: number;
  precioActualCentavos: number | null;
  precioMayoristaCentavos: number | null;
  /** Costo REAL de Ananja de lo que tiene; `null` si no se sabe. */
  valorEnPoderCentavos: number | null;
};

/**
 * Contenido del plegado "Precio para entregas viejas": el precio manual por
 * botella (`revendedor_precios`), que usan los formularios de carga cuando una
 * entrega anterior a 0040 no tiene costo aprobado por ítem.
 */
export function PreciosViejos({
  vendedorId,
  productos,
  aviso,
}: {
  vendedorId: string;
  productos: ProductoConPrecio[];
  /** No se pudo leer lo necesario: se muestra esto en vez de las filas. */
  aviso: string | null;
}) {
  if (aviso) return <Aviso role="alert">{aviso}</Aviso>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col divide-y divide-line">
        {productos.map((p) => (
          <PrecioRevendedorRow
            key={p.id}
            vendedorId={vendedorId}
            productoId={p.id}
            productoNombre={p.nombre}
            enPoder={p.enPoder}
            valorEnPoderCentavos={p.valorEnPoderCentavos}
            precioActualCentavos={p.precioActualCentavos}
            precioMayoristaCentavos={p.precioMayoristaCentavos}
          />
        ))}
      </div>
      <p className="text-[14px] text-text-muted">
        Lo que le debe a {NEGOCIO.nombre} por cada {NEGOCIO.envase.singular} se aprueba en cada entrega. El precio de acá
        solo se usa para entregas viejas que no lo tienen.
      </p>
    </div>
  );
}
