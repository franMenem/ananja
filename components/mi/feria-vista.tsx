import { BOTON_PRIMARIO } from "@/components/ui/boton";
import { LinkBoton } from "@/components/ui/link-boton";
import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TOTAL,
} from "@/components/ui/tabla";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { diferenciaPlata } from "@/lib/dominio/feria";
import { sePuedeCerrarMiFeria, textoDegustacionMi, tituloFeria } from "@/lib/dominio/feria-mi";
import { totalesProductosFeria } from "@/lib/dominio/feria-tabla";
import { formatFecha, hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { envase } from "@/lib/negocio";

export type ProductoFeriaMi = {
  productoId: string;
  nombre: string;
  entregadas: number;
  /** Pendiente: ventas normales ya cargadas. Cerrada: todo lo vendido. */
  vendidas: number;
  devueltas: number;
  /** Total: la que cargó el admin de antemano + la del cierre. */
  degustadas: number;
  /** Cargada de antemano por el admin, a cargo de Ananja (no es suya ni suma deuda). */
  degustadasCarga: number;
  degustadasCierre: number;
  precioFeriaCentavos: number | null;
};

export type FeriaMiDatos = {
  nombre: string;
  fecha: string;
  lugar: string | null;
  cerrada: boolean;
  productos: ProductoFeriaMi[];
  totalVendidoCentavos: number;
  efectivoCentavos: number;
  mercadoPagoCentavos: number;
  bancoCentavos: number;
};

/** Texto de la diferencia entre lo que juntó y lo que vendió. */
export function textoDiferencia(diferenciaCentavos: number): string {
  if (diferenciaCentavos === 0) return "Cuadra justo";
  return diferenciaCentavos < 0
    ? `Te faltan ${formatCentavos(-diferenciaCentavos)}`
    : `Te sobran ${formatCentavos(diferenciaCentavos)}`;
}

/** Celdas un poco más juntas en celular. */
const CHICA = "@max-md:px-1.5! @max-md:text-[14px] @max-[20rem]:px-1! @max-[20rem]:text-[13px]";
const NUMERO = `${CELDA_NUMERO} ${CHICA}`;
const TH = `${TH_NUMERO} ${CHICA}`;
const PIE = `${CELDA_TOTAL} ${CHICA}`;
const PRIMERA = `${CELDA_PRIMERA} ${CHICA}`;
const TITULO = "font-display text-[20px] leading-tight font-bold text-text";

/** Contenido de `/mi/feria` (los datos los arma la página). `hoy` lo pasa la página, calculado una sola vez; el valor por defecto es solo para tests. */
export function FeriaMiVista({ feria, hoy = hoyISO() }: { feria: FeriaMiDatos | null; hoy?: string }) {
  if (!feria) {
    return (
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 pb-8">
        <p className="text-[16px] text-text-muted">No tenés ninguna feria en curso.</p>
      </div>
    );
  }

  const productos = feria.productos.filter((p) => p.entregadas > 0 || p.vendidas > 0 || p.degustadasCarga > 0);
  const total = totalesProductosFeria(productos);
  const juntado = feria.efectivoCentavos + feria.mercadoPagoCentavos + feria.bancoCentavos;
  const subtitulo = [formatFecha(feria.fecha), feria.lugar].filter(Boolean).join(" · ");

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 pb-8">
      <EncabezadoPantalla
        titulo={tituloFeria(feria.nombre)}
        pregunta={subtitulo}
        acciones={
          feria.cerrada ? (
            <Pastilla variante="ok">Ya cerraste tu feria</Pastilla>
          ) : (
            <Pastilla variante="aviso">Pendiente de cerrar</Pastilla>
          )
        }
      />

      {!feria.cerrada ? (
        <>
          {productos.length === 0 ? (
            <ContenedorTabla arriba={<h2 className={TITULO}>Lo que te llevaste</h2>}>
              <p className="px-4 py-2 text-[16px] text-text-muted lg:px-5">Todavía no te cargaron {envase(2)}.</p>
            </ContenedorTabla>
          ) : (
            <ContenedorTabla
              arriba={<h2 className={TITULO}>Lo que te llevaste</h2>}
              abajo={
                total.degustadasCarga > 0 ? (
                  <p className="text-[14px] text-text-muted">La degustación cargada es a cargo de Ananja.</p>
                ) : undefined
              }
            >
              <table className={TABLA_AJUSTADA}>
                <thead>
                  <tr className={FILA_ENCABEZADO}>
                    <th scope="col" className={`${TH_PRIMERA} ${CHICA}`}>Tamaño</th>
                    <th scope="col" className={TH}>Precio de feria</th>
                    <th scope="col" className={TH}>Llevaste</th>
                    <th scope="col" className={TH}>Vendiste</th>
                    <th scope="col" className={TH}>{"Degus\u00ADtación"}</th>
                  </tr>
                </thead>
                <tbody>
                  {productos.map((p) => (
                    <tr key={p.productoId}>
                      <th scope="row" className={PRIMERA}>{p.nombre}</th>
                      <td className={`${NUMERO} whitespace-nowrap`}>
                        {p.precioFeriaCentavos === null ? "—" : formatCentavos(p.precioFeriaCentavos)}
                      </td>
                      <td className={NUMERO}>{p.entregadas}</td>
                      <td className={NUMERO}>{p.vendidas}</td>
                      <td className={NUMERO}>{p.degustadasCarga}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className={FILA_TOTAL}>
                    <th scope="row" className={`${TH_TOTAL} ${CHICA}`}>Total</th>
                    <td className={PIE} />
                    <td className={PIE}>{total.entregadas}</td>
                    <td className={PIE}>{total.vendidas}</td>
                    <td className={PIE}>{total.degustadasCarga}</td>
                  </tr>
                </tfoot>
              </table>
            </ContenedorTabla>
          )}
          {productos.length > 0 &&
            (sePuedeCerrarMiFeria(null, feria.fecha, hoy) ? (
              <LinkBoton href="/mi/feria/cerrar" className={`${BOTON_PRIMARIO} flex w-full px-4`}>
                Cerrar mi feria
              </LinkBoton>
            ) : (
              <p className="text-[16px] text-text-muted">Vas a poder cerrar tu feria el día de la feria.</p>
            ))}
        </>
      ) : (
        <>
          <ContenedorTabla
            arriba={<h2 className={TITULO}>Cómo te fue</h2>}
            abajo={
              <p className="text-[16px] text-text">
                Vendiste {total.vendidas} {envase(total.vendidas)} por{" "}
                <span className="font-semibold tabular-nums">{formatCentavos(feria.totalVendidoCentavos)}</span>.
              </p>
            }
          >
            <table className={TABLA_AJUSTADA}>
              <thead>
                <tr className={FILA_ENCABEZADO}>
                  <th scope="col" className={`${TH_PRIMERA} ${CHICA}`}>Tamaño</th>
                  <th scope="col" className={TH}>Llevaste</th>
                  <th scope="col" className={TH}>Vendiste</th>
                  <th scope="col" className={TH}>{"Devol\u00ADviste"}</th>
                  <th scope="col" className={TH}>{"Degus\u00ADtación"}</th>
                </tr>
              </thead>
              <tbody>
                {productos.map((p) => (
                  <tr key={p.productoId}>
                    <th scope="row" className={PRIMERA}>{p.nombre}</th>
                    <td className={NUMERO}>{p.entregadas}</td>
                    <td className={NUMERO}>{p.vendidas}</td>
                    <td className={NUMERO}>{p.devueltas}</td>
                    <td className={NUMERO}>
                      {textoDegustacionMi(p.degustadasCarga, p.degustadasCierre)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className={FILA_TOTAL}>
                  <th scope="row" className={`${TH_TOTAL} ${CHICA}`}>Total</th>
                  <td className={PIE}>{total.entregadas}</td>
                  <td className={PIE}>{total.vendidas}</td>
                  <td className={PIE}>{total.devueltas}</td>
                  <td className={PIE}>
                    {textoDegustacionMi(total.degustadasCarga, total.degustadasCierre)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </ContenedorTabla>

          <ContenedorTabla
            arriba={<h2 className={TITULO}>La plata que juntaste</h2>}
            abajo={
              <p className="text-[15px] text-text-muted">
                {textoDiferencia(diferenciaPlata(feria.totalVendidoCentavos, juntado))}
              </p>
            }
          >
            <table className={TABLA_AJUSTADA}>
              <thead>
                <tr className={FILA_ENCABEZADO}>
                  <th scope="col" className={TH_PRIMERA}>Medio</th>
                  <th scope="col" className={TH_NUMERO}>Monto</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Efectivo", feria.efectivoCentavos],
                    ["Mercado Pago", feria.mercadoPagoCentavos],
                    ["Banco", feria.bancoCentavos],
                  ] as const
                ).map(([medio, centavos]) => (
                  <tr key={medio}>
                    <th scope="row" className={CELDA_PRIMERA}>{medio}</th>
                    <td className={`${CELDA_NUMERO} whitespace-nowrap`}>{formatCentavos(centavos)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className={FILA_TOTAL}>
                  <th scope="row" className={TH_TOTAL}>Total</th>
                  <td className={`${CELDA_TOTAL} whitespace-nowrap`}>{formatCentavos(juntado)}</td>
                </tr>
              </tfoot>
            </table>
          </ContenedorTabla>

          <p className="text-[14px] text-text-muted">
            Si algo está mal, pedile a un admin que reabra tu participación.
          </p>
        </>
      )}
    </div>
  );
}
