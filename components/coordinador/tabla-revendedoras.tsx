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
  TABLA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
  TH_TOTAL,
} from "@/components/ui/tabla";
import type { RevendedoraCoordinador } from "@/lib/dominio/coordinador";
import { totalesDeRevendedoras } from "@/lib/dominio/coordinador-tabla";
import { formatCentavos } from "@/lib/money";

const Raya = () => <span className="text-text-muted">—</span>;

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
  nombre,
  nombreEsLink = false,
  accion,
  arriba,
  "aria-labelledby": etiquetadaPor,
}: {
  filas: RevendedoraCoordinador[];
  /** Contenido de la primera celda; con `nombreEsLink`, el `<Link>` entero. */
  nombre: (fila: RevendedoraCoordinador) => ReactNode;
  nombreEsLink?: boolean;
  /** Columna final "Entregar" (solo `/mi`). */
  accion?: (fila: RevendedoraCoordinador) => ReactNode;
  arriba?: ReactNode;
  "aria-labelledby": string;
}) {
  const totales = totalesDeRevendedoras(filas);
  const plata = (n: number | null) => (n === null ? "—" : formatCentavos(n));
  return (
    <ContenedorTabla aria-labelledby={etiquetadaPor} arriba={arriba}>
      <table className={TABLA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={TH_PRIMERA}>
              Revendedora
            </th>
            <th scope="col" className={TH_NUMERO}>
              Botellas
            </th>
            <th scope="col" className={TH_NUMERO}>
              Valor
            </th>
            <th scope="col" className={TH_NUMERO}>
              Debe
            </th>
            {accion && (
              <th scope="col" className={TH_TEXTO}>
                Entregar
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {filas.map((r) => (
            <tr key={r.id}>
              <th scope="row" className={nombreEsLink ? CELDA_PRIMERA_CON_LINK : CELDA_PRIMERA}>
                {nombre(r)}
              </th>
              <td className={CELDA_NUMERO}>{r.enPoder === null ? <Raya /> : r.enPoder}</td>
              <td className={`${CELDA_NUMERO} whitespace-nowrap`}>
                {r.valorEnPoderCentavos !== null && r.valorEnPoderCentavos > 0 ? (
                  formatCentavos(r.valorEnPoderCentavos)
                ) : (
                  <Raya />
                )}
              </td>
              <td className={CELDA_NUMERO}>
                <Debe centavos={r.debeCentavos} />
              </td>
              {accion && <td className={CELDA_TEXTO}>{accion(r)}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={TH_TOTAL}>
              Total
            </th>
            <td className={CELDA_TOTAL}>{totales.botellas ?? "—"}</td>
            <td className={`${CELDA_TOTAL} whitespace-nowrap`}>{plata(totales.valorCentavos)}</td>
            <td className={`${CELDA_TOTAL} whitespace-nowrap`}>{plata(totales.debeCentavos)}</td>
            {accion && <td className={CELDA_TOTAL} />}
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}
