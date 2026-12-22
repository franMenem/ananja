import Link from "next/link";

import { AlcanceInsumo } from "@/components/stock/insumos/alcance-insumo";
import { Pastilla } from "@/components/ui/pastilla";
import { Tarjeta } from "@/components/ui/tarjeta";
import type { AlcancePresentacion } from "@/lib/dominio/botellas";
import { formatCantidadConUnidad } from "@/lib/dominio/insumos";
import { formatDiaMesAbrev } from "@/lib/fechas";

export type FilaTablaInsumo = {
  id: string;
  nombre: string;
  tipoNombre: string;
  stock: number;
  unidad: string;
  umbralMinimo: number;
  bajoUmbral: boolean;
  alcance: AlcancePresentacion[];
  /** Última COMPRA (con gasto); `null` si no tiene (un ajuste no cuenta). */
  ultimaCompra: { fecha: string; cantidad: number } | null;
};

const CELDA = "border-b border-line px-3 py-2 align-middle";
// La celda con link (Insumo) lleva `p-0` y el padding lo pone el link: nunca `px-3` y `p-0` juntos.
const ENCABEZADO = "border-b border-line px-3 py-2 font-normal";

/** Estado del insumo: sin stock, queda poco o bien. */
export function EstadoInsumo({ stock, bajoUmbral }: { stock: number; bajoUmbral: boolean }) {
  // Con umbral 0 (insumos recién dados de alta) `bajo_umbral` nunca es true aunque el stock sea 0.
  if (stock <= 0) return <Pastilla variante="aviso">Sin stock</Pastilla>;
  if (bajoUmbral) return <Pastilla variante="aviso">Queda poco</Pastilla>;
  return <Pastilla variante="ok">Bien</Pastilla>;
}

/** Lista de `/stock/insumos`: una fila por insumo, la primera columna queda fija al deslizar. */
export function TablaInsumos({ filas }: { filas: FilaTablaInsumo[] }) {
  return (
    <Tarjeta como="section" aria-label="Insumos" className="flex flex-col gap-3">
      <p className="text-[14px] text-text-muted xl:hidden">Deslizá la tabla hacia los costados. El insumo queda fijo.</p>
      {/* `@container` evita que `min-w-max` ensanche la página: el scroll queda dentro de la tarjeta. */}
      <div className="@container">
        <div className="isolate -mx-4 overflow-x-auto lg:-mx-5">
          <table className="w-full min-w-[820px] border-separate border-spacing-0 text-[16px]">
            <thead>
              <tr className="text-[14px] text-text-muted">
                <th
                  scope="col"
                  className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left font-normal lg:px-5"
                >
                  Insumo
                </th>
                <th scope="col" className={`${ENCABEZADO} text-left`}>
                  Tipo
                </th>
                <th scope="col" className={`${ENCABEZADO} text-right`}>
                  Queda
                </th>
                <th scope="col" className={`${ENCABEZADO} text-left`}>
                  Alcanza para
                </th>
                <th scope="col" className={`${ENCABEZADO} text-right`}>
                  Mínimo
                </th>
                <th scope="col" className={`${ENCABEZADO} text-left`}>
                  Estado
                </th>
                <th scope="col" className={`${ENCABEZADO} text-left pr-4 lg:pr-5`}>
                  Última compra
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const aviso = f.stock <= 0 || f.bajoUmbral;
                const fondo = aviso ? "bg-warning-tint" : "bg-surface";
                return (
                  <tr key={f.id} className={aviso ? "bg-warning-tint" : ""}>
                    <th
                      scope="row"
                      className={`sticky left-0 z-10 max-w-[12rem] border-b border-line p-0 text-left align-middle font-semibold ${fondo}`}
                    >
                      <Link
                        prefetch={false}
                        href={`/stock/insumos/${f.id}`}
                        className="flex min-h-11 items-center px-4 py-2 break-words text-primary hover:underline lg:px-5"
                      >
                        {f.nombre}
                      </Link>
                    </th>
                    <td className={`${CELDA} text-text-muted`}>{f.tipoNombre}</td>
                    <td className={`${CELDA} text-right font-bold tabular-nums ${aviso ? "text-warning" : "text-text"}`}>
                      {formatCantidadConUnidad(f.stock, f.unidad)}
                    </td>
                    <td className={CELDA}>
                      <AlcanceInsumo alcance={f.alcance} />
                    </td>
                    <td className={`${CELDA} text-right tabular-nums text-text-muted`}>
                      {formatCantidadConUnidad(f.umbralMinimo, f.unidad)}
                    </td>
                    <td className={CELDA}>
                      <EstadoInsumo stock={f.stock} bajoUmbral={f.bajoUmbral} />
                    </td>
                    <td className={`${CELDA} pr-4 lg:pr-5`}>
                      {f.ultimaCompra ? (
                        <>
                          <span className="whitespace-nowrap">{formatDiaMesAbrev(f.ultimaCompra.fecha)}</span>
                          <span className="block text-[13px] leading-tight text-text-muted tabular-nums">
                            {formatCantidadConUnidad(f.ultimaCompra.cantidad, f.unidad)}
                          </span>
                        </>
                      ) : (
                        <span className="text-text-muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-[14px] text-text-muted">
        Alcanza para = cuántas botellas se pueden hacer con lo que queda de ESE insumo, según la receta de cada
        tamaño. Para hacer una botella hacen falta todos los insumos de su receta. Queda poco = menos que el mínimo
        que fijaste.
      </p>
    </Tarjeta>
  );
}
