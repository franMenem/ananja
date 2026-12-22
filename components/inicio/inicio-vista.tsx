import Link from "next/link";
import type { ReactNode } from "react";

import { AccionDeTarea } from "@/components/tareas/fila-tarea";
import { BOTON_ACCION_TAREA } from "@/components/ui/boton";
import { LinkBoton } from "@/components/ui/link-boton";
import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_CON_LINK,
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_PRIMERA_CON_LINK,
  CELDA_TEXTO,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  LINK_CELDA,
  LINK_PRIMERA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
  TH_TOTAL,
} from "@/components/ui/tabla";
import type { GananciaInicio, InicioDatos } from "@/lib/data/inicio";
import type { AceiteInicio, CuantoQueda } from "@/lib/dominio/inicio";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO, capitalizar, envase, formatPresentacion } from "@/lib/negocio";

/** Sin `min-w-max` (a diferencia de `TABLA`): acá los textos bajan de línea. */
const TABLA_INICIO = "w-full border-separate border-spacing-0 text-[16px]";
/** Columnas que solo entran con la tabla ancha. */
const SOLO_ANCHA = "hidden @xl:table-cell";
/** Celdas apretadas y encabezado chico en celular, para que no haga falta deslizar. */
const APRETADA = "@max-md:text-[15px] @max-md:[&_td]:px-1.5! @max-md:[&_th]:px-1.5! @max-md:[&_thead_th]:text-[13px]";

function cifra(n: number | null): string {
  return n === null ? "—" : n.toLocaleString("es-AR");
}

function plata(centavos: number | null): string {
  return centavos === null ? "—" : formatCentavos(centavos);
}

function Alerta({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-[16px] text-accent">
      {children}
    </p>
  );
}

function Titulo({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="font-display text-[20px] leading-tight font-bold text-text">
      {children}
    </h2>
  );
}

function Seccion({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <Titulo id={id}>{titulo}</Titulo>
      {children}
    </section>
  );
}

function CuantoQuedaTabla({ stock }: { stock: CuantoQueda | null }) {
  return (
    <ContenedorTabla>
      <table className={`${TABLA_INICIO} ${APRETADA}`}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={TH_PRIMERA}>
              Tamaño
            </th>
            <th scope="col" className={TH_NUMERO}>
              <span className="@xl:hidden">Depósito</span>
              <span className="hidden @xl:inline">En depósito</span>
            </th>
            <th scope="col" className={TH_NUMERO}>
              <span className="@xl:hidden">
                Revend<span aria-hidden="true">.</span>
                <span className="sr-only">edoras</span>
              </span>
              <span className="hidden @xl:inline">En revendedoras</span>
            </th>
            <th scope="col" className={TH_NUMERO}>
              Total
            </th>
            <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHA}`}>
              Mínimo en depósito
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHA}`}>
              Estado
            </th>
          </tr>
        </thead>
        <tbody>
          {stock?.filas.map((f) => (
            <tr key={f.productoId}>
              <th scope="row" className={CELDA_PRIMERA}>
                <span className="whitespace-nowrap">{formatPresentacion(f.presentacionMl)}</span>
                {f.quedanPocas && (
                  <span className="block text-[12px] font-normal text-warning @xl:hidden">Quedan pocas</span>
                )}
              </th>
              <td className={CELDA_NUMERO}>
                <span className={f.quedanPocas ? "font-bold text-warning" : "font-bold"}>{cifra(f.deposito)}</span>
              </td>
              <td className={CELDA_NUMERO}>{cifra(f.revendedoras)}</td>
              <td className={CELDA_NUMERO}>{cifra(f.total)}</td>
              <td className={`${CELDA_NUMERO} ${SOLO_ANCHA} text-text-muted`}>{cifra(f.minimo)}</td>
              <td className={`${CELDA_TEXTO} ${SOLO_ANCHA}`}>
                <Pastilla variante={f.quedanPocas ? "aviso" : "ok"}>{f.quedanPocas ? "Quedan pocas" : "Bien"}</Pastilla>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={TH_TOTAL}>
              Total
            </th>
            <td className={CELDA_TOTAL}>{cifra(stock?.deposito ?? null)}</td>
            <td className={CELDA_TOTAL}>{cifra(stock?.revendedoras ?? null)}</td>
            <td className={CELDA_TOTAL}>{cifra(stock?.total ?? null)}</td>
            <td className={`${CELDA_TOTAL} ${SOLO_ANCHA}`} />
            <td className={`${CELDA_TOTAL} ${SOLO_ANCHA}`} />
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}

interface FilaPorAcabarse {
  id: string;
  que: string;
  queda: number;
  minimo: number;
  /** "L", "kg" o nada. */
  unidad: string;
  accion: string;
  href: string;
}

const UNIDAD_CORTA: Record<string, string> = { litro: " L", kilo: " kg" };

function filasPorAcabarse({ stock, insumosBajos }: InicioDatos): FilaPorAcabarse[] {
  const botellas = (stock?.filas ?? [])
    .filter((f) => f.quedanPocas)
    .map((f) => ({
      id: f.productoId,
      que: `${capitalizar(envase(2))} de ${formatPresentacion(f.presentacionMl)}`,
      queda: f.deposito,
      minimo: f.minimo,
      unidad: "",
      accion: "+ Nuevo pedido",
      href: "/stock/lotes/nuevo",
    }));
  const insumos = (insumosBajos ?? []).map((i) => ({
    id: i.insumoId,
    que: i.nombre,
    queda: i.stock,
    minimo: i.minimo,
    unidad: UNIDAD_CORTA[i.unidad ?? ""] ?? "",
    accion: "Cargar compra",
    href: `/stock/insumos/factura?insumo=${i.insumoId}`,
  }));
  return [...botellas, ...insumos];
}

/** Número de "Por acabarse": en celular la celda es parte del link de la fila. */
function CeldaPorAcabarse({ href, className = "", children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <td className={CELDA_CON_LINK}>
      <Link prefetch={false} href={href} tabIndex={-1} className={`${LINK_CELDA} justify-end text-right tabular-nums ${className}`}>
        {children}
      </Link>
    </td>
  );
}

function TablaPorAcabarse({ filas }: { filas: FilaPorAcabarse[] }) {
  return (
    <ContenedorTabla>
      <table className={TABLA_INICIO}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={TH_PRIMERA}>
              Qué
            </th>
            <th scope="col" className={TH_NUMERO}>
              Queda
            </th>
            <th scope="col" className={TH_NUMERO}>
              Mínimo
            </th>
            <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHA}`}>
              Faltan
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHA}`}>
              Acción
            </th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.id}>
              <th scope="row" className={`${CELDA_PRIMERA_CON_LINK} max-w-none!`}>
                <Link prefetch={false} href={f.href} className={`${LINK_PRIMERA} py-2`}>
                  <span>
                    {f.que}
                    <span className="sr-only @xl:hidden">: {f.accion}</span>
                  </span>
                </Link>
              </th>
              <CeldaPorAcabarse href={f.href} className="font-bold text-warning">
                {cifra(f.queda)}
                {f.unidad}
              </CeldaPorAcabarse>
              <CeldaPorAcabarse href={f.href}>
                {cifra(f.minimo)}
                {f.unidad}
              </CeldaPorAcabarse>
              <td className={`${CELDA_NUMERO} ${SOLO_ANCHA}`}>
                {cifra(Math.max(0, Math.round((f.minimo - f.queda) * 100) / 100))}
                {f.unidad}
              </td>
              <td className={`${CELDA_TEXTO} ${SOLO_ANCHA}`}>
                <LinkBoton prefetch={false} href={f.href} className={`${BOTON_ACCION_TAREA} whitespace-nowrap`}>
                  {f.accion}
                </LinkBoton>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ContenedorTabla>
  );
}

/** "Aceite: N L, alcanza para A botellas de 250 ml o B de 500 ml." `null` (no
 * se pudo leer) deja la línea con "—"; sin aceite no hay línea. */
function LineaAceite({ aceite }: { aceite: AceiteInicio | null }) {
  const nombre = capitalizar(NEGOCIO.materiaPrima.nombre);
  if (!aceite) {
    return (
      <>
        <p className="text-[14px] text-text-muted">{nombre}: —</p>
        <Alerta>No se pudo calcular cuánto {NEGOCIO.materiaPrima.nombre} queda.</Alerta>
      </>
    );
  }
  if (aceite.litros <= 0) return null;
  const alcance = aceite.alcance
    .map((a, i) => `${cifra(a.unidades)}${i === 0 ? ` ${envase(a.unidades)}` : ""} de ${formatPresentacion(a.presentacionMl)}`)
    .join(" o ");
  return (
    <p className="text-[14px] text-text-muted">
      {nombre}: {cifra(aceite.litros)} L{alcance && `, alcanza para ${alcance}`}.
    </p>
  );
}

function TablaParaHacer({ datos }: { datos: InicioDatos }) {
  return (
    <ContenedorTabla>
      <table className={`${TABLA_INICIO} @max-md:text-[15px] @max-md:[&_td]:px-2! @max-md:[&_th]:px-3!`}>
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
          {datos.tareasTop.map((t) => (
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
                  <AccionDeTarea tarea={t} medioDeposito={datos.medioDeposito} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ContenedorTabla>
  );
}

/**
 * Inicio del admin: cuánto queda, qué está por acabarse, qué hay que hacer y
 * la plata en una línea. Cada cifra sale de la misma función que la pantalla
 * de origen (ver `lib/data/inicio.ts`); `null` = no se pudo leer ("—").
 *
 * La plata son dos bloques que se muestran por ancho: una línea en celular y
 * un recuadro en escritorio. `ganancia` (la cifra del mes, dentro de
 * `<Suspense>` con {@link EsqueletoGananciaInicio}) va solo en el recuadro:
 * así el resto de Inicio no espera la lectura lenta de `v_margen_ventas`.
 *
 * Server Component: los datos llegan armados por `cargarInicio`; a los
 * componentes cliente solo se les pasan datos planos.
 */
export function InicioVista({ datos, ganancia = null }: { datos: InicioDatos; ganancia?: ReactNode }) {
  const { stock, insumosBajos } = datos;
  const porAcabarse = filasPorAcabarse(datos);

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 pb-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-[28px] leading-[1.1] font-bold text-text">Inicio</h1>
        <p className="text-[15px] text-text-muted">
          {datos.fechaLarga} · {stock?.deposito === 1 ? "queda" : "quedan"} {cifra(stock?.deposito ?? null)}{" "}
          {envase(stock?.deposito ?? 2)} en el depósito
        </p>
      </header>

      <Seccion id="inicio-cuanto" titulo="Cuánto queda">
        {!stock && <Alerta>No se pudo cargar el stock.</Alerta>}
        {stock && stock.revendedoras === null && <Alerta>No se pudo cargar lo que tienen las revendedoras.</Alerta>}
        <CuantoQuedaTabla stock={stock} />
      </Seccion>

      <Seccion id="inicio-acabarse" titulo="Por acabarse">
        {!stock && <Alerta>No se pudieron revisar las {envase(2)}.</Alerta>}
        {!insumosBajos && <Alerta>No se pudieron revisar los insumos.</Alerta>}
        {porAcabarse.length > 0 ? (
          <TablaPorAcabarse filas={porAcabarse} />
        ) : (
          stock && insumosBajos && <p className="text-[16px] text-text">No hay nada por acabarse.</p>
        )}
        <LineaAceite aceite={datos.aceite} />
      </Seccion>

      <Seccion id="inicio-para-hacer" titulo="Para hacer">
        {datos.errorTareas ? (
          <Alerta>No se pudieron cargar las tareas.</Alerta>
        ) : datos.tareasTop.length === 0 ? (
          <p className="text-[16px] text-text">No hay nada pendiente.</p>
        ) : (
          <>
            <TablaParaHacer datos={datos} />
            <Link
              prefetch={false}
              href="/tareas"
              className="inline-flex min-h-11 w-fit items-center text-[16px] font-semibold text-primary"
            >
              Ver las {datos.totalTareas} cosas ›
            </Link>
          </>
        )}
      </Seccion>

      <Link prefetch={false} href="/plata" className="inline-flex min-h-11 w-fit items-center text-[14px] text-text-muted lg:hidden">
        Plata: {plata(datos.cuentaTotalCentavos)} en la cuenta · te deben {plata(datos.leDebenCentavos)}
      </Link>

      <div className="hidden flex-wrap items-center gap-x-5 gap-y-1 rounded-2xl border border-border bg-surface px-5 py-2 text-[14px] text-text-muted lg:flex">
        <b className="text-text">Plata</b>
        <span>En la cuenta {plata(datos.cuentaTotalCentavos)}</span>
        <span>En mano {plata(datos.enManosCentavos)}</span>
        <span>Te deben {plata(datos.leDebenCentavos)}</span>
        {ganancia}
        <Link prefetch={false} href="/plata" className="inline-flex min-h-11 items-center font-semibold text-primary">
          Ver plata ›
        </Link>
      </div>
    </div>
  );
}

/** "Ganaste en diciembre …" del recuadro de plata — solo muestra; el dato lo
 * trae `cargarGananciaInicio`. `null` (no se pudo leer) = "—". */
export function TarjetaGananciaInicio({
  ganancia,
  nombreMes,
}: {
  ganancia: GananciaInicio | null;
  nombreMes: string;
}) {
  return (
    <span className="inline-flex min-h-6 flex-wrap items-center gap-2">
      {!ganancia ? (
        `Ganaste en ${nombreMes} —`
      ) : ganancia.algunCostoCargado ? (
        <>
          <span>
            Ganaste en {nombreMes}{" "}
            <span className={ganancia.centavos < 0 ? "text-accent" : undefined}>{formatCentavos(ganancia.centavos)}</span>
          </span>
          {ganancia.variacionPct !== null && (
            <Pastilla variante={ganancia.variacionPct >= 0 ? "ok" : "debe"}>
              {ganancia.variacionPct >= 0 ? "+" : "−"}
              {Math.abs(ganancia.variacionPct)}% vs. {ganancia.nombreMesAnterior.toLowerCase()}
            </Pastilla>
          )}
        </>
      ) : (
        "Este mes todavía no hay ganancia con costos cargados"
      )}
    </span>
  );
}

/** Esqueleto de {@link TarjetaGananciaInicio}, del mismo alto. */
export function EsqueletoGananciaInicio() {
  return (
    <span
      aria-hidden="true"
      data-testid="ganancia-esqueleto"
      className="inline-block h-6 w-44 rounded bg-surface-raised"
    />
  );
}
