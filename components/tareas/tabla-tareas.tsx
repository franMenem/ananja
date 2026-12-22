import { AccionDeTarea } from "@/components/tareas/fila-tarea";
import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_PRIMERA,
  CELDA_TEXTO,
  ContenedorTabla,
  FILA_ENCABEZADO,
  TH_PRIMERA,
  TH_TEXTO,
  TABLA_AJUSTADA,
} from "@/components/ui/tabla";
import type { MedioPago } from "@/lib/dominio/caja";
import type { Tarea } from "@/lib/dominio/tareas";

/** Columnas que solo entran con la tabla ancha. */
const SOLO_ANCHA = "hidden @xl:table-cell";

/**
 * Tabla "Para hacer" (`Qué | Tipo | Acción`), la misma en Inicio y en
 * `/tareas`. "Urgente" y el detalle entero van con el título; las acciones son
 * las de `AccionDeTarea`. Sin fila Total.
 */
export function TablaTareas({
  tareas,
  medioDeposito,
  etiqueta,
}: {
  tareas: Tarea[];
  /** Cuenta preseleccionada en "Pasar a la cuenta"; `null` = no se pudo leer. */
  medioDeposito: MedioPago | null;
  /** `aria-label` de la tarjeta, si no hay un título que la nombre. */
  etiqueta?: string;
}) {
  return (
    <ContenedorTabla aria-label={etiqueta}>
      <table className={`${TABLA_AJUSTADA} @max-md:text-[15px] @max-md:[&_td]:px-2! @max-md:[&_th]:px-3!`}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={TH_PRIMERA}>
              Qué
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHA}`}>
              Tipo
            </th>
            <th scope="col" className={TH_TEXTO}>
              Acción
            </th>
          </tr>
        </thead>
        <tbody>
          {tareas.map((t) => (
            <tr key={t.id}>
              <th scope="row" className={`${CELDA_PRIMERA} max-w-none!`}>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 leading-snug [overflow-wrap:anywhere]">{t.titulo}</span>
                  {t.urgencia === "urgente" && <Pastilla variante="debe">Urgente</Pastilla>}
                </span>
                <span className="mt-1 block text-[14px] font-normal text-text-muted">{t.detalle}</span>
              </th>
              <td className={`${CELDA_TEXTO} ${SOLO_ANCHA} text-text-muted`}>{t.etiqueta}</td>
              <td className={`${CELDA_TEXTO} w-[40%] @xl:w-56`}>
                {/* Apiladas: dos botones lado a lado no entran en la columna. */}
                <div className="flex flex-col items-stretch gap-2 py-1 [&_a]:w-full [&_a]:px-2 [&_button]:w-full [&_button]:px-2">
                  <AccionDeTarea tarea={t} medioDeposito={medioDeposito} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ContenedorTabla>
  );
}
