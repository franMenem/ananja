import Link from "next/link";
import type { ReactNode } from "react";

import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_PRIMERA_CON_LINK,
  CELDA_TEXTO,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  LINK_PRIMERA,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
  TH_TOTAL,
} from "@/components/ui/tabla";
import type { RevendedoraCoordinador } from "@/lib/dominio/coordinador";
import { totalesDeRevendedoras } from "@/lib/dominio/coordinador-tabla";
import { formatCentavos } from "@/lib/money";
import { envase } from "@/lib/negocio";

const Raya = () => <span className="text-text-muted">—</span>;

/**
 * Angosto (la tarjeta mide menos de 36rem): la tabla entra sin deslizar, con
 * dos columnas — nombre (debajo botellas y valor) y Debe (debajo "Entregar").
 * Desde `@xl`, una columna por dato.
 */
const SOLO_ANCHO = "hidden @xl:table-cell";
const SOLO_ANGOSTO = "@xl:hidden";
/** Menos margen lateral en angosto, para que entre a 320. */
const FINA = "@max-xl:px-2";
const SUBLINEA = `block text-[13px] leading-snug font-normal text-text-muted tabular-nums ${SOLO_ANGOSTO}`;

function Debe({ centavos }: { centavos: number | null }) {
  if (centavos === null) return <Raya />;
  return centavos > 0 ? (
    <Pastilla variante="debe">{formatCentavos(centavos)}</Pastilla>
  ) : (
    <Pastilla variante="ok">Al día</Pastilla>
  );
}

/**
 * "Revendedora | Botellas | Valor | Debe" con fila Total — la usan la ficha
 * de una coordinadora (el nombre es un link) y su `/mi` (con "Entregar").
 */
export function TablaRevendedoras({
  filas,
  href,
  accion,
  "aria-labelledby": etiquetadaPor,
}: {
  filas: RevendedoraCoordinador[];
  /** Si está, la primera celda entera es un link. */
  href?: (fila: RevendedoraCoordinador) => string;
  /** "Entregar" (solo `/mi`): columna propia en ancho, bajo "Debe" en angosto. */
  accion?: (fila: RevendedoraCoordinador) => ReactNode;
  "aria-labelledby": string;
}) {
  const totales = totalesDeRevendedoras(filas);
  const plata = (n: number | null) => (n === null ? "—" : formatCentavos(n));
  return (
    <ContenedorTabla aria-labelledby={etiquetadaPor}>
      <table className={`${TABLA_AJUSTADA} @xl:min-w-max`}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={`${TH_PRIMERA} ${FINA}`}>
              Revendedora
            </th>
            <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
              Botellas
            </th>
            <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
              Valor
            </th>
            <th scope="col" className={`${TH_NUMERO} ${FINA}`}>
              Debe
            </th>
            {accion && (
              <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
                Entregar
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {filas.map((r) => {
            const valor = r.valorEnPoderCentavos;
            const contenido = (
              <span className="flex min-w-0 flex-col [overflow-wrap:anywhere] @xl:min-w-[6rem]">
                <span className={href ? "text-primary" : ""}>{r.nombre}</span>
                <span className={SUBLINEA}>
                  {r.enPoder === null ? "— botellas" : `${r.enPoder} ${envase(r.enPoder)}`}
                </span>
                {(valor === null || valor > 0) && (
                  <span className={SUBLINEA}>Valor {valor === null ? "—" : formatCentavos(valor)}</span>
                )}
              </span>
            );
            return (
              <tr key={r.id}>
                <th scope="row" className={href ? CELDA_PRIMERA_CON_LINK : `${CELDA_PRIMERA} ${FINA}`}>
                  {href ? (
                    <Link prefetch={false} href={href(r)} className={`${LINK_PRIMERA} ${FINA} hover:bg-background`}>
                      {contenido}
                    </Link>
                  ) : (
                    contenido
                  )}
                </th>
                <td className={`${CELDA_NUMERO} ${SOLO_ANCHO}`}>{r.enPoder === null ? <Raya /> : r.enPoder}</td>
                <td className={`${CELDA_NUMERO} ${SOLO_ANCHO} whitespace-nowrap`}>
                  {valor !== null && valor > 0 ? formatCentavos(valor) : <Raya />}
                </td>
                <td className={`${CELDA_NUMERO} ${FINA} whitespace-nowrap`}>
                  <Debe centavos={r.debeCentavos} />
                  {accion && <div className={`mt-1 flex justify-end ${SOLO_ANGOSTO}`}>{accion(r)}</div>}
                </td>
                {accion && <td className={`${CELDA_TEXTO} ${SOLO_ANCHO}`}>{accion(r)}</td>}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={`${TH_TOTAL} ${FINA}`}>
              Total
              <span className={SUBLINEA}>
                {totales.botellas === null ? "— botellas" : `${totales.botellas} ${envase(totales.botellas)}`}
              </span>
              <span className={SUBLINEA}>Valor {plata(totales.valorCentavos)}</span>
            </th>
            <td className={`${CELDA_TOTAL} ${SOLO_ANCHO}`}>{totales.botellas ?? "—"}</td>
            <td className={`${CELDA_TOTAL} ${SOLO_ANCHO} whitespace-nowrap`}>{plata(totales.valorCentavos)}</td>
            <td className={`${CELDA_TOTAL} ${FINA} whitespace-nowrap`}>{plata(totales.debeCentavos)}</td>
            {accion && <td className={`${CELDA_TOTAL} ${SOLO_ANCHO}`} />}
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}
