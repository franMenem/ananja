import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { BOTON_ACCION_TAREA, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { LinkBoton } from "@/components/ui/link-boton";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_PRIMERA_CON_LINK,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TOTAL,
} from "@/components/ui/tabla";
import { ANCHA_SM as ANCHA, MONTO, MONTO_EN_NOTA } from "@/components/plata/columnas-anchas";
import type { DeudaAnanja } from "@/lib/data/plata";
import { totalAnanjaDebe } from "@/lib/dominio/inicio";
import { fechaDeTabla, hoyISO } from "@/lib/fechas";
import { formatCentavos, formatMonto } from "@/lib/money";
import { NEGOCIO } from "@/lib/negocio";

type PersonaEnManos = { tenedor_id: string; nombre: string; total_centavos: number };
type Deudor = { vendedor_id: string; nombre: string; saldo_centavos: number };
type Clientes = { cantidad: number; totalCentavos: number };

/** Nombre en la primera columna cuando la celda entera es un link. */
const LINK_NOMBRE = "flex min-h-11 w-full flex-col justify-center px-4 py-2 wrap-anywhere lg:px-5";
const NOTA_FILA = "block text-[14px] font-normal text-text-muted";

function desdeTexto(dias: number): string {
  if (dias <= 0) return "desde hoy";
  if (dias === 1) return "hace 1 día";
  return `hace ${dias} días`;
}

/** Monto que el cliente DEBE: rojo solo si hay algo para pagar (> 0). Un cero
 * nunca va en rojo. */
function Deuda({ centavos, texto }: { centavos: number; texto: string }) {
  return <span className={centavos > 0 ? "text-accent" : "text-text"}>{texto}</span>;
}

function Avisos({ avisos }: { avisos: (string | false | null | undefined)[] }) {
  return avisos.filter(Boolean).map((aviso) => (
    <p key={aviso as string} role="alert" className="text-[14px] text-accent">
      {aviso}
    </p>
  ));
}

function Encabezado({ id, titulo, avisos }: { id: string; titulo: string; avisos: (string | false | null)[] }) {
  return (
    <>
      <h3 id={id} className="text-[17px] font-semibold text-text">
        {titulo}
      </h3>
      <Avisos avisos={avisos} />
    </>
  );
}

/** El botón de la fila: en la tarjeta angosta va debajo del monto y desde
 * `@sm` en su columna "Acción". */
function Accion({ href, children }: { href: string; children: ReactNode }) {
  return (
    <LinkBoton prefetch={false} href={href} className={BOTON_ACCION_TAREA}>
      {children}
    </LinkBoton>
  );
}

function ThAccion() {
  return (
    <th scope="col" className={`${ANCHA.th} text-left`}>
      <span className={ANCHA.ver}>Acción</span>
    </th>
  );
}

function FilaVacia({ columnas, children }: { columnas: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={columnas} className="border-b border-line px-4 py-3 text-text-muted lg:px-5">
        {children}
      </td>
    </tr>
  );
}

function FilaTotal({ etiqueta = "Total", columnas, children }: { etiqueta?: string; columnas: number; children: ReactNode }) {
  return (
    <tr className={FILA_TOTAL}>
      <th scope="row" className={TH_TOTAL}>
        {etiqueta}
      </th>
      <td className={`${CELDA_TOTAL} ${MONTO} whitespace-nowrap`}>{children}</td>
      {columnas > 2 && <td className={ANCHA.pie} />}
    </tr>
  );
}

/**
 * "Fuera de la cuenta" de `/plata`: toda la plata que no está en Mercado Pago
 * ni en el banco, en tres tablas con su fila Total.
 *  - En manos de personas (`v_plata_en_manos`): efectivo que alguien tiene y
 *    tiene que pasar a la cuenta.
 *  - Te deben (`v_deuda_vendedor` + `v_deuda_cliente`): misma cifra que Hoy
 *    (`totalLeDeben`).
 *  - Ananja debe: pedidos al proveedor y deudas del negocio, cada una con su
 *    "Pagar".
 * Un total `null` es una lectura que falló: se muestra "—" y el aviso, nunca
 * "no hay".
 */
export function FueraDeLaCuenta({
  personas,
  diasPorPersona,
  totalEnManos,
  efectivoSinDueno,
  deudores,
  clientes,
  totalLeDeben,
  errorRevendedoras = false,
  errorClientes = false,
  deudaAnanja,
}: {
  personas: PersonaEnManos[];
  diasPorPersona: Map<string, number | null>;
  totalEnManos: number | null;
  /** `null` = no se puede calcular (no se muestra la nota). */
  efectivoSinDueno: number | null;
  deudores: Deudor[];
  clientes: Clientes;
  totalLeDeben: number | null;
  errorRevendedoras?: boolean;
  errorClientes?: boolean;
  deudaAnanja: DeudaAnanja;
}) {
  const hoy = hoyISO();
  const { pedidosPorPagar, deudasNegocio, errorPedidos, errorDetallePedidos, errorDeudas } = deudaAnanja;
  const debe = totalAnanjaDebe(pedidosPorPagar, deudasNegocio);
  const errorAnanja = errorPedidos || errorDeudas;
  const sinNadaPorPagar = pedidosPorPagar.length === 0 && deudasNegocio.length === 0;
  const hayTeDeben = deudores.length > 0 || clientes.cantidad > 0;

  return (
    <section aria-labelledby="plata-fuera" className="flex min-w-0 flex-col gap-3">
      <h2 id="plata-fuera" className="text-[20px] leading-tight font-semibold text-text">
        Fuera de la cuenta
      </h2>

      <ContenedorTabla
        className="isolate"
        aria-labelledby="plata-en-manos"
        arriba={
          <Encabezado
            id="plata-en-manos"
            titulo="En manos de personas"
            avisos={[totalEnManos === null && "No se pudo cargar la plata en manos de cada persona."]}
          />
        }
        abajo={
          efectivoSinDueno !== null &&
          efectivoSinDueno !== 0 && (
            <p className="text-[14px] leading-relaxed text-text-muted">
              Además hay {formatCentavos(efectivoSinDueno)} en efectivo que no figura en manos de
              ningún admin (saldo inicial de efectivo o ventas en efectivo de alguien que no es
              admin). No está incluido en el total.
            </p>
          )
        }
      >
        <table className={TABLA_AJUSTADA}>
          <thead>
            <tr className={FILA_ENCABEZADO}>
              <th scope="col" className={TH_PRIMERA}>
                Persona
              </th>
              <th scope="col" className={TH_NUMERO}>
                Monto
              </th>
              <ThAccion />
            </tr>
          </thead>
          <tbody>
            {personas.map((p) => {
              const dias = diasPorPersona.get(p.tenedor_id);
              const negativo = p.total_centavos < 0;
              const detalle = negativo
                ? "Figura en negativo: revisá sus movimientos."
                : dias !== null && dias !== undefined
                  ? `Efectivo ${desdeTexto(dias)}`
                  : "Efectivo";
              return (
                <tr key={p.tenedor_id}>
                  <th scope="row" className={CELDA_PRIMERA_CON_LINK}>
                    <Link prefetch={false} href={`/plata/en-manos/${p.tenedor_id}`} className={LINK_NOMBRE}>
                      <span className="block underline decoration-border underline-offset-4">{p.nombre}</span>
                      <span className={NOTA_FILA}>{detalle}</span>
                    </Link>
                  </th>
                  <td className={`${CELDA_NUMERO} ${MONTO} ${negativo ? "text-accent" : ""}`}>
                    <span className="whitespace-nowrap">{formatCentavos(p.total_centavos)}</span>
                    {!negativo && (
                      <div className={`mt-1 ${ANCHA.angosta}`}>
                        <Accion href={`/plata/depositar?tenedor=${p.tenedor_id}&monto=${p.total_centavos}`}>
                          Pasar a la cuenta
                        </Accion>
                      </div>
                    )}
                  </td>
                  <td className={ANCHA.td}>
                    {!negativo && (
                      <div className={`whitespace-nowrap ${ANCHA.ver}`}>
                        <Accion href={`/plata/depositar?tenedor=${p.tenedor_id}&monto=${p.total_centavos}`}>
                          Pasar a la cuenta
                        </Accion>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {totalEnManos !== null && personas.length === 0 && (
              <FilaVacia columnas={3}>Nadie tiene plata en mano.</FilaVacia>
            )}
          </tbody>
          <tfoot>
            <FilaTotal columnas={3}>{totalEnManos === null ? "—" : formatCentavos(totalEnManos)}</FilaTotal>
          </tfoot>
        </table>
      </ContenedorTabla>

      <ContenedorTabla
        className="isolate"
        aria-labelledby="plata-te-deben"
        arriba={
          <Encabezado
            id="plata-te-deben"
            titulo="Te deben"
            avisos={[
              errorRevendedoras && "No se pudo cargar la deuda de las revendedoras.",
              errorClientes && "No se pudo cargar la deuda de los clientes.",
            ]}
          />
        }
      >
        <table className={TABLA_AJUSTADA}>
          <thead>
            <tr className={FILA_ENCABEZADO}>
              <th scope="col" className={TH_PRIMERA}>
                Quién
              </th>
              <th scope="col" className={TH_NUMERO}>
                Monto
              </th>
            </tr>
          </thead>
          <tbody>
            {deudores.map((d) => (
              <tr key={d.vendedor_id}>
                <th scope="row" className={CELDA_PRIMERA_CON_LINK}>
                  <Link prefetch={false} href={`/revendedores/${d.vendedor_id}`} className={LINK_NOMBRE}>
                    <span className="underline decoration-border underline-offset-4">{d.nombre}</span>
                  </Link>
                </th>
                <td className={`${CELDA_NUMERO} ${MONTO} whitespace-nowrap`}>
                  <Deuda centavos={d.saldo_centavos} texto={formatCentavos(d.saldo_centavos)} />
                </td>
              </tr>
            ))}
            {clientes.cantidad > 0 && (
              <tr>
                <th scope="row" className={CELDA_PRIMERA_CON_LINK}>
                  <Link prefetch={false} href="/clientes" className={LINK_NOMBRE}>
                    <span className="underline decoration-border underline-offset-4">Clientes ({clientes.cantidad})</span>
                  </Link>
                </th>
                <td className={`${CELDA_NUMERO} ${MONTO} whitespace-nowrap`}>
                  <Deuda centavos={clientes.totalCentavos} texto={formatCentavos(clientes.totalCentavos)} />
                </td>
              </tr>
            )}
            {totalLeDeben !== null && !hayTeDeben && (
              <FilaVacia columnas={2}>Nadie le debe plata a {NEGOCIO.nombre} en este momento.</FilaVacia>
            )}
          </tbody>
          <tfoot>
            <FilaTotal columnas={2}>
              {totalLeDeben === null ? "—" : <Deuda centavos={totalLeDeben} texto={formatCentavos(totalLeDeben)} />}
            </FilaTotal>
          </tfoot>
        </table>
      </ContenedorTabla>

      <ContenedorTabla
        className="isolate"
        aria-labelledby="plata-ananja-debe"
        arriba={
          <Encabezado
            id="plata-ananja-debe"
            titulo="Ananja debe"
            avisos={[
              errorPedidos && "No se pudieron cargar los pedidos por pagar.",
              !errorPedidos && errorDetallePedidos && "No se pudo cargar el detalle de los pedidos.",
              errorDeudas && "No se pudo cargar la lista de deudas.",
            ]}
          />
        }
        abajo={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              prefetch={false}
              href="/plata/deudas"
              className="inline-flex min-h-11 items-center text-[15px] text-text-muted hover:text-primary"
            >
              Ver todas las deudas
            </Link>
            <LinkBoton prefetch={false} href="/plata/deudas/nueva" className={`${BOTON_SECUNDARIO} flex px-4`}>
              + Nueva deuda
            </LinkBoton>
          </div>
        }
      >
        <table className={TABLA_AJUSTADA}>
          <thead>
            <tr className={FILA_ENCABEZADO}>
              <th scope="col" className={TH_PRIMERA}>
                Qué
              </th>
              <th scope="col" className={TH_NUMERO}>
                Monto
              </th>
              <ThAccion />
            </tr>
          </thead>
          <tbody>
            {pedidosPorPagar.map((p) => (
              <tr key={p.loteId}>
                <th scope="row" className={CELDA_PRIMERA}>
                  <span className="block wrap-anywhere">Pedido del {fechaDeTabla(p.fecha, hoy)}</span>
                  {p.conceptos.length > 0 && (
                    <span className={NOTA_FILA}>
                      {p.conceptos.map((c, i) => (
                        <Fragment key={`${c.etiqueta}-${i}`}>
                          {i > 0 && " · "}
                          {c.etiqueta} <span className={MONTO_EN_NOTA}>{formatCentavos(c.saldoCentavos)}</span>
                        </Fragment>
                      ))}
                    </span>
                  )}
                </th>
                <td className={`${CELDA_NUMERO} ${MONTO}`}>
                  <span className="whitespace-nowrap">
                    <Deuda centavos={p.saldoCentavos} texto={formatCentavos(p.saldoCentavos)} />
                  </span>
                  <div className={`mt-1 ${ANCHA.angosta}`}>
                    <Accion href={`/stock/lotes/${p.loteId}/pago`}>Pagar</Accion>
                  </div>
                </td>
                <td className={ANCHA.td}>
                  <div className={ANCHA.ver}>
                    <Accion href={`/stock/lotes/${p.loteId}/pago`}>Pagar</Accion>
                  </div>
                </td>
              </tr>
            ))}
            {deudasNegocio.map((d) => (
              <tr key={d.id}>
                <th scope="row" className={CELDA_PRIMERA}>
                  <span className="wrap-anywhere">{d.descripcion}</span>
                </th>
                <td className={`${CELDA_NUMERO} ${MONTO}`}>
                  <span className="whitespace-nowrap">
                    <Deuda centavos={d.restanteCentavos} texto={formatMonto(d.moneda, d.restanteCentavos)} />
                  </span>
                  <div className={`mt-1 ${ANCHA.angosta}`}>
                    <Accion href={`/plata/deudas/${d.id}/pago`}>Pagar</Accion>
                  </div>
                </td>
                <td className={ANCHA.td}>
                  <div className={ANCHA.ver}>
                    <Accion href={`/plata/deudas/${d.id}/pago`}>Pagar</Accion>
                  </div>
                </td>
              </tr>
            ))}
            {!errorAnanja && sinNadaPorPagar && <FilaVacia columnas={3}>No hay nada pendiente de pago.</FilaVacia>}
          </tbody>
          <tfoot>
            <FilaTotal columnas={3}>
              {errorAnanja ? "—" : <Deuda centavos={debe.pesosCentavos} texto={formatCentavos(debe.pesosCentavos)} />}
            </FilaTotal>
            {!errorAnanja && debe.usdCentavos > 0 && (
              <FilaTotal columnas={3} etiqueta="Total USD">
                <span className="text-accent">{formatMonto("USD", debe.usdCentavos)}</span>
              </FilaTotal>
            )}
          </tfoot>
        </table>
      </ContenedorTabla>
    </section>
  );
}
