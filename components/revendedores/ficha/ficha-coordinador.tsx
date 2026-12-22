import { TablaRevendedoras } from "@/components/coordinador/tabla-revendedoras";
import { VentaCoordinador, type LoteDepositoAdmin } from "@/components/coordinador/venta-coordinador";
import { EliminarVentaButton } from "@/components/mi/eliminar-venta-button";
import { BotellasAdeudadas } from "@/components/revendedores/botellas-adeudadas";
import { Aviso } from "@/components/ui/aviso";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { NumeroGrande } from "@/components/ui/numero-grande";
import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_TEXTO,
  ContenedorTabla,
  FILA_ENCABEZADO,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
} from "@/components/ui/tabla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { EntregasCoordinadora } from "@/components/revendedores/ficha/entregas-coordinadora";
import type { ResumenBotellas } from "@/lib/dominio/botellas-adeudadas";
import type { RevendedoraCoordinador } from "@/lib/dominio/coordinador";
import type { EntregasCoordinadora as Entregas } from "@/lib/dominio/entregas-coordinador";
import { descripcionVentaPropia, type VentaPropiaFila } from "@/lib/dominio/venta-coordinador";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO } from "@/lib/negocio";

export type FichaCoordinadorProps = {
  coordinadorId: string;
  coordinadorNombre: string;
  /** Productos y lotes con stock (con costo) para la hoja "Vendió ella". */
  productos: { id: string; nombre: string }[];
  lotesAdmin: LoteDepositoAdmin[];
  /** Lo que vendió ella misma (0073); `null` si la lectura falló. */
  ventasPropias: VentaPropiaFila[] | null;
  /** `null` si no se pudo leer quiénes son. */
  revendedoras: RevendedoraCoordinador[] | null;
  /** Falló la lista o algún dato de sus filas. */
  avisoRevendedoras?: string | null;
  /** No se leyeron los nombres de productos que usan las tablas. */
  avisoProductos?: string | null;
  /** La hoja "Vendió ella" no tiene con qué armarse. */
  errorCargaVenta?: string | null;
  anioActual: string;
  /** Lo que este coordinador tiene que pasar a la cuenta de Ananja
   * (`v_plata_en_manos.total_centavos`, 0057) — desde 0058, YA es solo la
   * parte Ananja de lo que le rindieron sus revendedoras, sin su margen
   * propio (que no se muestra en ningún lado). `null` si no se pudo leer. */
  plataEnManoCentavos: number | null;
  /** Entregas y devoluciones a sus revendedoras a cargo; `null` si la
   * lectura falló. */
  entregas: Entregas | null;
  /** Botellas que se le deben a Ananja entre sus revendedoras a cargo y la
   * plata que cobró sin pasar (`cargarBotellasAdeudadas`); `null` si la
   * lectura falló. */
  botellas: ResumenBotellas | null;
};

/**
 * Cuerpo de la ficha de un coordinador (`/revendedores/[id]`,
 * 0057_coordinador_plata_stock.sql § hueco de navegación: antes de esto no
 * había forma de llegar acá). Reemplaza los bloques de una revendedora
 * (Acciones, En poder, Pagos, Movimientos, Ganancia) — ninguno le
 * corresponde: un coordinador no compra ni vende, solo reparte y cobra por
 * cuenta de {NEGOCIO.nombre}. Muestra en cambio lo que sí es suyo: sus
 * revendedoras a cargo (mismos números que ve él en `/mi`,
 * `armarRevendedorasCoordinador`) y cuánto tiene que pasar a la cuenta de
 * Ananja (0058: no es lo mismo que "tiene en mano" — puede tener más si
 * cobra con margen propio) y las entregas que les hizo, con su lote
 * (`EntregasCoordinadora`) y cuántas botellas se le deben a Ananja entre su
 * equipo y lo que cobró (`BotellasAdeudadas`) — el botón de cambio de rol ya vive en
 * `CabeceraFicha`, arriba de este bloque.
 */
export function FichaCoordinador({
  coordinadorId,
  coordinadorNombre,
  productos,
  lotesAdmin,
  ventasPropias,
  revendedoras,
  avisoRevendedoras = null,
  avisoProductos = null,
  errorCargaVenta = null,
  anioActual,
  plataEnManoCentavos,
  entregas,
  botellas,
}: FichaCoordinadorProps) {
  return (
    <div className="flex flex-col gap-6">
      <Tarjeta como="section" aria-label={`Lo que tiene que pasar a ${NEGOCIO.nombre}`} className="flex flex-col gap-3">
        <NumeroGrande etiqueta={`Tiene que pasar a ${NEGOCIO.nombre}`}>
          {plataEnManoCentavos === null ? "—" : formatCentavos(Math.max(plataEnManoCentavos, 0))}
        </NumeroGrande>
        {plataEnManoCentavos === null ? (
          <Aviso role="alert">No se pudo cargar la plata en mano.</Aviso>
        ) : plataEnManoCentavos > 0 ? (
          <div className="flex flex-col items-start gap-2">
            <Pastilla variante="aviso">Todavía no la pasó</Pastilla>
            <p className="text-[14px] text-text-muted">
              Es plata en mano que todavía no llegó a la cuenta de {NEGOCIO.nombre}.
            </p>
          </div>
        ) : (
          <Pastilla variante="ok" className="self-start">
            Al día
          </Pastilla>
        )}
      </Tarjeta>

      <BotellasAdeudadas
        resumen={botellas}
        variante="equipo"
        nota="Entre sus revendedoras y la plata que cobró."
      />

      <section aria-labelledby="coord-a-cargo" className="flex min-w-0 flex-col gap-3">
        <h2 id="coord-a-cargo" className="text-[20px] leading-tight font-semibold text-text">
          Revendedoras a cargo{revendedoras === null ? "" : ` (${revendedoras.length})`}
        </h2>
        {avisoRevendedoras && <Aviso role="alert">{avisoRevendedoras}</Aviso>}
        {revendedoras === null ? null : revendedoras.length === 0 ? (
          <p className="text-[16px] text-text-muted">Todavía no tiene ninguna revendedora asignada.</p>
        ) : (
          <TablaRevendedoras
            aria-labelledby="coord-a-cargo"
            filas={revendedoras}
            href={(r) => `/revendedores/${r.id}`}
          />
        )}
      </section>

      {avisoProductos && <Aviso role="alert">{avisoProductos}</Aviso>}

      <section aria-labelledby="coord-ventas" className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="coord-ventas" className="text-[20px] leading-tight font-semibold text-text">
            Ventas propias
          </h2>
          <VentaCoordinador
            coordinadorId={coordinadorId}
            coordinadorNombre={coordinadorNombre}
            productos={productos}
            modo="admin"
            lotesAdmin={lotesAdmin}
            errorCarga={errorCargaVenta}
            etiqueta="Vendió ella"
            className={`${BOTON_SECUNDARIO} flex px-4`}
          />
        </div>
        <p className="text-[14px] text-text-muted">
          Botellas que agarró del depósito y vendió ella misma. Se suman a lo que tiene que pasar a {NEGOCIO.nombre}.
        </p>
        <VentasPropias ventas={ventasPropias} coordinadorNombre={coordinadorNombre} anioActual={anioActual} />
      </section>

      <EntregasCoordinadora entregas={entregas} anioActual={anioActual} />
    </div>
  );
}

/** Menos margen lateral con la tarjeta angosta, para que entre a 320. */
const FINA = "@max-xl:px-2";

function VentasPropias({
  ventas,
  coordinadorNombre,
  anioActual,
}: {
  ventas: VentaPropiaFila[] | null;
  coordinadorNombre: string;
  anioActual: string;
}) {
  if (ventas === null) {
    return (
      <p role="alert" className="py-2 text-[16px] text-text-muted">
        No se pudieron cargar las ventas.
      </p>
    );
  }
  if (ventas.length === 0) {
    return <p className="py-2 text-[16px] text-text-muted">Todavía no cargó ventas propias.</p>;
  }
  /** En angosto va debajo del detalle; en ancho, en su columna. */
  const borrar = (ventaId: string) => (
    <EliminarVentaButton ventaId={ventaId} redirectHref={null} ventaCoordinadora={{ nombre: coordinadorNombre }} />
  );
  return (
    <ContenedorTabla
      aria-labelledby="coord-ventas"
      abajo={
        <p className="text-[14px] text-text-muted">
          Cada venta suma a lo que tiene que pasar. Ya generó una rendición, así que no se edita: para corregirla,
          borrala y cargala de nuevo.
        </p>
      }
    >
      <table className={`${TABLA_AJUSTADA} @xl:min-w-max`}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={`${TH_PRIMERA} ${FINA}`}>
              Fecha
            </th>
            <th scope="col" className={`${TH_TEXTO} ${FINA}`}>
              Qué
            </th>
            <th scope="col" className={`${TH_NUMERO} ${FINA}`}>
              Monto
            </th>
            <th scope="col" className={`${TH_TEXTO} hidden @xl:table-cell`}>
              Acción
            </th>
          </tr>
        </thead>
        <tbody>
          {ventas.map((v) => (
            <tr key={v.grupoId}>
              <th scope="row" className={`${CELDA_PRIMERA} ${FINA} @xl:whitespace-nowrap`}>
                {fechaDeTabla(v.fecha, anioActual)}
              </th>
              <td className={`${CELDA_TEXTO} ${FINA} text-text`}>
                <span className="block @xl:w-max @xl:max-w-[11rem]">{descripcionVentaPropia(v)}</span>
                <div className="@xl:hidden">{borrar(v.ventaId)}</div>
              </td>
              <td className={`${CELDA_NUMERO} ${FINA} whitespace-nowrap @max-xl:text-[15px]`}>
                {formatCentavos(v.montoCentavos)}
              </td>
              <td className={`${CELDA_TEXTO} hidden whitespace-nowrap @xl:table-cell`}>{borrar(v.ventaId)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ContenedorTabla>
  );
}
