import Link from "next/link";

import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA_CON_LINK,
  CELDA_TEXTO,
  ContenedorTabla,
  FILA_ENCABEZADO,
  LINK_PRIMERA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
} from "@/components/ui/tabla";
import type { FeriaConTotales } from "@/lib/data/ferias-admin";
import { fechaDeTabla } from "@/lib/dominio/clientes";
import { feriaAbierta, ordenarFerias, textoParticipantes } from "@/lib/dominio/feria-admin";
import { hoyISO } from "@/lib/fechas";

/** Sin `min-w-max` (a diferencia de `TABLA`): los textos largos bajan de línea para que entren las 8 columnas. */
const TABLA_AJUSTADA = "w-full border-separate border-spacing-0 text-[16px]";
/** Columnas que en angosto pasan a la sublínea de la primera. */
const SOLO_ANCHO = "hidden @3xl:table-cell";
/** Menos relleno en angosto, para que las tres cantidades entren sin deslizar. */
const COMPACTA = "@max-3xl:px-1.5 @max-xs:px-1";
const NUMERO = `${CELDA_NUMERO} ${COMPACTA}`;
const TH_CANTIDAD = `${TH_NUMERO} ${COMPACTA} @max-3xl:text-[12px] @max-xs:text-[11px]`;

/** Lista de ferias en tabla: abiertas primero. El nombre lleva al detalle. */
export function ListaFerias({ ferias, hoy = hoyISO() }: { ferias: FeriaConTotales[]; hoy?: string }) {
  if (ferias.length === 0) {
    return <p className="text-[16px] text-text-muted">Todavía no armaste ninguna feria.</p>;
  }
  return (
    <ContenedorTabla
      aria-label="Ferias"
      abajo={
        <p className="text-[14px] text-text-muted">
          Abiertas primero. Tocá una feria para entregar, cerrar o editar.
        </p>
      }
    >
      <table className={TABLA_AJUSTADA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={TH_PRIMERA}>
              Feria
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Fecha
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Lugar
            </th>
            <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
              Revendedoras
            </th>
            <th scope="col" className={TH_CANTIDAD}>
              Llevaron
            </th>
            <th scope="col" className={TH_CANTIDAD}>
              Vendieron
            </th>
            <th scope="col" className={TH_CANTIDAD}>
              Volvieron
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Estado
            </th>
          </tr>
        </thead>
        <tbody>
          {ordenarFerias(ferias).map((f) => {
            const abierta = feriaAbierta(f.estado);
            const fecha = fechaDeTabla(f.fecha, hoy);
            const estado = abierta ? "Abierta" : "Cerrada";
            return (
              <tr key={f.id}>
                <th scope="row" className={`${CELDA_PRIMERA_CON_LINK} @3xl:max-w-[18rem]`}>
                  <Link prefetch={false} href={`/ferias/${f.id}`} className={`${LINK_PRIMERA} @max-3xl:pr-1.5 @max-xs:pl-3`}>
                    <span className="flex min-w-[4.5rem] @3xl:min-w-[11rem] flex-col gap-0.5">
                      <span className="text-primary [overflow-wrap:anywhere]">{f.nombre}</span>
                      <span className="text-[13px] font-normal text-text-muted @3xl:hidden">
                        {[fecha, estado, f.lugar, textoParticipantes(f.participantes)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </Link>
                </th>
                <td className={`${CELDA_TEXTO} ${SOLO_ANCHO} whitespace-nowrap`}>{fecha}</td>
                <td className={`${CELDA_TEXTO} ${SOLO_ANCHO}`}>{f.lugar || "—"}</td>
                <td className={`${CELDA_NUMERO} ${SOLO_ANCHO}`}>{f.participantes}</td>
                <td className={NUMERO}>{f.llevaron}</td>
                <td className={NUMERO}>{abierta ? "—" : f.vendieron}</td>
                <td className={NUMERO}>{abierta ? "—" : f.volvieron}</td>
                <td className={`${CELDA_TEXTO} ${SOLO_ANCHO}`}>
                  <Pastilla variante={abierta ? "ok" : "neutra"}>{estado}</Pastilla>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ContenedorTabla>
  );
}
