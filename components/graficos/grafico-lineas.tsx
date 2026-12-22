"use client";

import { useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";

import { NOMBRES_MES, NOMBRES_MES_ABREV } from "@/lib/fechas";
import {
  formatCentavosCompacto,
  formatCentavosEje,
  ladoEtiqueta,
  mesesConEtiqueta,
  mesesEjeX,
  seleccionInicial,
  ticksEjeY,
} from "@/lib/dominio/graficos";
import { formatCentavos } from "@/lib/money";

export type SerieLinea = {
  /** Año como string, ej. "2026" — también sirve de `key`/identificador
   * único dentro de `series` (un año no se repite). */
  etiqueta: string;
  /** 12 valores, enero (índice 0) a diciembre (índice 11), en centavos. */
  valores: number[];
  color: string;
};

type GraficoLineasProps = {
  /** Todos los años con datos, ya ordenados de más reciente a más viejo
   * (lo arma la página con `aniosDisponibles`) — el componente decide acá
   * adentro cuáles están activos, no la página. */
  series: SerieLinea[];
  /** Alto del `viewBox`, en píxeles — por defecto 340 (`ALTO`). Bajarlo da
   * un gráfico más compacto sin tocar el ancho (sigue siendo 100% fluido
   * via `viewBox`). Opcional y con ese mismo default: no rompe a quien ya
   * usaba el componente sin pasarlo. */
  alto?: number;
  /** Oculta los chips de selección de año — pensado para un resumen
   * embebido en otra pantalla (ej. "Tu ganancia" de la revendedora,
   * `components/revendedores/ganancia-revendedor.tsx`) donde `series` ya
   * viene acotada de antemano (típicamente año actual + año anterior) y no
   * hace falta la interacción completa de `/ganancia`. Todas las series
   * quedan activas (no hay chips para desactivarlas). El eje, la leyenda,
   * los números sobre los puntos y el tooltip se muestran en los dos modos
   * (2026-09-11: "no explica nada" era el problema, no el modo compacto en
   * sí) — solo la tabla completa se reemplaza por una versión `sr-only` en
   * este modo. Por defecto `false` — comportamiento de `/ganancia`, sin
   * cambios. */
  compacto?: boolean;
  /** Año calendario "actual" — decide qué serie se dibuja sólida (la del
   * año en curso; el resto, punteada) y qué mes se resalta. Es un número
   * plano, no una función, así que un Server Component lo puede pasar sin
   * problema (ver nota del componente sobre no pasar funciones). Por
   * defecto, el año del reloj al momento de renderizar. */
  anioActual?: number;
  /** Mes calendario "actual", 0-11. Mismo criterio que `anioActual`. */
  mesActual?: number;
  /** Frase que explica qué se grafica, arriba del gráfico. Por defecto la
   * de ventas de Ananja; "Tu ganancia" de la revendedora pasa la suya. */
  leyenda?: string;
};

const MAX_ACTIVOS = 10;
const ANCHO = 700;
const ALTO = 340;
const PAD_IZQ = 12;
const PAD_DER = 12;
const PAD_ARRIBA = 28;
const PAD_ABAJO = 32;
/** Cantidad de intervalos que le pedimos a `ticksEjeY` — ver ahí por qué el
 * resultado puede tener uno más o uno menos. */
const INTERVALOS_EJE_Y = 3;
/** Ancho mínimo, en px reales de pantalla (no unidades de `viewBox`), para
 * el que asumimos que entran los 12 meses del eje X sin amontonarse. Por debajo, se muestra un mes de cada dos (siempre
 * incluyendo el actual) — spec del 2026-09-11 "on narrow widths it's OK to
 * show every other label, but never overlap". */
const ANCHO_ANGOSTO_PX = 480;
const MEDIA_ANGOSTO = `(max-width: ${ANCHO_ANGOSTO_PX}px)`;

function suscribirseAngosto(avisar: () => void): () => void {
  const mq = window.matchMedia(MEDIA_ANGOSTO);
  mq.addEventListener("change", avisar);
  return () => mq.removeEventListener("change", avisar);
}

function leerAngosto(): boolean {
  return window.matchMedia(MEDIA_ANGOSTO).matches;
}

/** En el servidor no hay viewport: se asume ancho (igual que antes). */
function leerAngostoServidor(): boolean {
  return false;
}

function xDeMes(mes: number): number {
  const ancho = ANCHO - PAD_IZQ - PAD_DER;
  return PAD_IZQ + (ancho * mes) / 11;
}

function yDeValor(valor: number, max: number, alto: number): number {
  const altoUtil = alto - PAD_ARRIBA - PAD_ABAJO;
  if (max <= 0) return alto - PAD_ABAJO;
  return alto - PAD_ABAJO - (altoUtil * valor) / max;
}

/** Posición horizontal de un mes, en % del ancho del área de trazado —
 * mismo espaciado que `xDeMes`, para overlays HTML (texto que no debe
 * escalar con el `viewBox`, ver comentario grande más abajo). */
function pctX(mes: number): number {
  return (xDeMes(mes) / ANCHO) * 100;
}

/** Posición vertical de un valor, en % del alto del área de trazado. */
function pctY(valor: number, max: number, alto: number): number {
  return (yDeValor(valor, max, alto) / alto) * 100;
}

/** Cómo centrar horizontalmente una etiqueta HTML anclada a un mes: en
 * enero y diciembre, centrarla (`translateX(-50%)`, lo normal) la haría
 * invadir la columna fija del eje Y a la izquierda o desbordar el borde
 * derecho del gráfico — ahí se ancla del lado de adentro en cambio. */
function translateXDeMes(mes: number, angosto = false): string {
  // En angosto el eje X salta de a dos meses y "ene" (anclado a la
  // izquierda) quedaría pegado a "mar": se corre un poco hacia afuera.
  if (mes === 0) return angosto ? "translateX(-35%)" : "translateX(0)";
  if (mes === 11) return "translateX(-100%)";
  return "translateX(-50%)";
}

/** Lo mismo para las etiquetas de valor, que son más anchas que el nombre
 * del mes: febrero se ancla como enero y noviembre como diciembre (centradas,
 * en celular tapaban los números del eje Y). */
function translateXDeValor(mes: number): string {
  if (mes <= 1) return translateXDeMes(0);
  if (mes >= 10) return translateXDeMes(11);
  return translateXDeMes(mes);
}

/** Borde entre los "carriles" de hit-area de cada mes (mitad de camino
 * entre un mes y el siguiente) — el hit-area de enero llega hasta el borde
 * izquierdo del gráfico, el de diciembre hasta el derecho. */
function bordeMes(mes: number, lado: "izq" | "der"): number {
  if (lado === "izq") return mes === 0 ? 0 : (xDeMes(mes - 1) + xDeMes(mes)) / 2;
  return mes === 11 ? ANCHO : (xDeMes(mes) + xDeMes(mes + 1)) / 2;
}

/** En la tabla visible, las columnas de los años anteriores (todas menos la
 * primera) solo aparecen con lugar. */
function claseColumna(compacto: boolean, indice: number): string {
  return !compacto && indice > 0 ? " hidden pl-3 @xl:table-cell" : "";
}

/**
 * Gráfico de líneas de ventas por mes, una línea por año
 *. SVG propio con
 * `viewBox` (responsivo sin JS de resize) para las formas (grilla, líneas,
 * puntos) — pero todo el TEXTO (eje Y, eje X, etiquetas de valor, tooltip)
 * se dibuja como overlay HTML posicionado en % sobre un contenedor con la
 * misma relación de aspecto que el `viewBox`, no como `<text>` adentro del
 * SVG: un `<text>` de SVG se escala junto con todo el `viewBox` cuando el
 * ancho real de pantalla es menor a `ANCHO` (700), y a 375px de ancho eso
 * deja el texto ilegible. Un `<span>` posicionado con `left/top` en % en
 * cambio solo cambia de POSICIÓN con el tamaño del contenedor — su
 * `font-size` es el de siempre, nunca se achica.
 *
 * La selección de qué años se muestran (chips) es estado interno de este
 * componente, no de la página — por defecto los 3 años más recientes de
 * `series` (que ya viene ordenada desc), hasta un máximo de 10 líneas
 * activas a la vez.
 */
export function GraficoLineas({
  series,
  alto = ALTO,
  compacto = false,
  anioActual,
  mesActual,
  leyenda = "Ventas por mes (tuyas + revendedoras).",
}: GraficoLineasProps) {
  // Fallback al reloj del cliente cuando la página no pasa un año/mes
  // explícito (son números planos, no funciones — ver nota de arriba sobre
  // por qué eso es seguro pasado desde un Server Component). `useMemo` sin
  // dependencias: una sola lectura del reloj por montaje, no en cada
  // render.
  const ahora = useMemo(() => new Date(), []);
  const anio = anioActual ?? ahora.getFullYear();
  const mes = mesActual ?? ahora.getMonth();
  const etiquetaAnioActual = String(anio);

  const [activos, setActivos] = useState<Set<string>>(
    () =>
      new Set(
        seleccionInicial(series.map((s) => Number(s.etiqueta)), 3).map(String),
      ),
  );
  // Ancho real angosto: heurística simple sin ResizeObserver — el
  // componente se usa en exactamente dos contextos (el bloque compacto de
  // "Tu ganancia" en la ficha de la revendedora, siempre angosto, y
  // `/ganancia`/bloque escritorio, con lugar de sobra), así que
  // `matchMedia` sobre el viewport alcanza sin arriesgar mediciones
  // erróneas del contenedor en el primer render.
  //
  // Con `useSyncExternalStore` y no con un `useState` que lee `matchMedia`
  // al inicializar: eso daba `false` en el servidor y `true` en un celular,
  // el eje X salía distinto (12 meses vs. uno de cada dos) y React tiraba
  // "Hydration failed" (Inicio de admin y "Tu ganancia" en mobile). Así la
  // hidratación usa el valor del servidor y enseguida corrige al real.
  const angosto = useSyncExternalStore(
    suscribirseAngosto,
    leerAngosto,
    leerAngostoServidor,
  );
  const [mesTooltip, setMesTooltip] = useState<number | null>(null);
  const [tooltipFijado, setTooltipFijado] = useState(false);

  // En modo compacto no hay chips para desactivar años: todas las series
  // que llegan quedan siempre activas (la página ya las acota de antemano).
  const seriesActivas = compacto ? series : series.filter((s) => activos.has(s.etiqueta));
  const valorMaximo = Math.max(0, ...seriesActivas.flatMap((s) => s.valores));
  const ticks = ticksEjeY(valorMaximo, INTERVALOS_EJE_Y);
  const graphMax = ticks[ticks.length - 1];
  const etiquetaEjeMasLarga = ticks
    .map(formatCentavosEje)
    .reduce((a, b) => (b.length > a.length ? b : a), "");
  const enElTope = activos.size >= MAX_ACTIVOS;
  const haySerieAnterior = seriesActivas.some((s) => s.etiqueta !== etiquetaAnioActual);

  function alternar(etiqueta: string) {
    setActivos((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(etiqueta)) {
        siguiente.delete(etiqueta);
      } else if (siguiente.size < MAX_ACTIVOS) {
        siguiente.add(etiqueta);
      }
      return siguiente;
    });
  }

  function mostrarTooltip(mesHover: number) {
    if (!tooltipFijado) setMesTooltip(mesHover);
  }
  function ocultarTooltip() {
    if (!tooltipFijado) setMesTooltip(null);
  }
  function alternarTooltip(mesClick: number) {
    if (tooltipFijado && mesTooltip === mesClick) {
      setTooltipFijado(false);
      setMesTooltip(null);
    } else {
      setTooltipFijado(true);
      setMesTooltip(mesClick);
    }
  }

  const serieActual = seriesActivas.find((s) => s.etiqueta === etiquetaAnioActual);
  const otrasSeries = seriesActivas.filter((s) => s.etiqueta !== etiquetaAnioActual);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-text-muted">
        {leyenda}
        {haySerieAnterior && " La línea punteada es el año pasado."}
      </p>

      {/* Chips de selección de año — solo en modo no compacto, donde tiene
          sentido elegir qué líneas ver. También muestran el total del año
          y, con el filete, el estilo de línea (sólido = año en curso). */}
      {!compacto && (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Años a mostrar">
            {series.map((serie) => {
              const activo = activos.has(serie.etiqueta);
              const deshabilitado = !activo && enElTope;
              const total = serie.valores.reduce((acc, v) => acc + v, 0);
              return (
                <button
                  key={serie.etiqueta}
                  type="button"
                  onClick={() => alternar(serie.etiqueta)}
                  disabled={deshabilitado}
                  aria-pressed={activo}
                  className={`flex min-h-11 items-center gap-1.5 rounded-full border border-border px-2.5 py-1.5 text-[14px] disabled:opacity-40 ${
                    activo ? "bg-primary text-primary-foreground" : "bg-surface-raised text-text"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0"
                    style={{ backgroundColor: serie.color }}
                  />
                  <span className="tabular-nums">
                    {serie.etiqueta} · {formatCentavosCompacto(total)}
                  </span>
                </button>
              );
            })}
          </div>
          {enElTope && (
            <p className="text-[13px] text-text-muted">Máximo 10 años a la vez.</p>
          )}
        </>
      )}

      {/* Leyenda no interactiva — en modo compacto es la única forma de ver
          qué año es cuál (no hay chips); en modo no compacto complementa a
          los chips con el estilo de línea (sólido/punteado). */}
      {compacto && seriesActivas.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
          {seriesActivas.map((serie) => {
            const esActual = serie.etiqueta === etiquetaAnioActual;
            const total = serie.valores.reduce((acc, v) => acc + v, 0);
            return (
              <li key={serie.etiqueta} className="flex items-center gap-1.5 text-[14px] text-text">
                <span
                  aria-hidden="true"
                  className="inline-block w-4"
                  style={{
                    borderTop: `2px ${esActual ? "solid" : "dashed"} ${serie.color}`,
                  }}
                />
                <span className="tabular-nums">
                  {serie.etiqueta} · {formatCentavosCompacto(total)}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {/* Gráfico — si no hay ningún año activo (el usuario desmarcó todos
          los chips), no hay nada que dibujar: se avisa en el área del
          gráfico sin bloquear la interacción (los chips de arriba siguen
          activos). En modo compacto siempre hay al menos las series que
          llegaron. */}
      {seriesActivas.length === 0 ? (
        <p className="py-6 text-[16px] text-text-muted">Elegí al menos un año.</p>
      ) : (
        <div className="flex gap-2">
          {/* Columna del eje Y — su ancho sale de la etiqueta más larga (un
              espaciador invisible con ese texto, así mide lo que realmente
              ocupa en la tipografía, sin números mágicos) y nunca escala con
              el `viewBox`. Las etiquetas van pegadas a la derecha de la
              columna; el `gap-2` del contenedor deja aire contra el área de
              trazado. Sin alto propio (sus hijos son `absolute`): el flex la
              estira hasta el alto del área de trazado de al lado, así los
              `top` en % de acá y de allá miden sobre el mismo alto real. */}
          <div className="relative shrink-0 text-[13px] tabular-nums" aria-hidden="true">
            <span className="invisible block h-0 overflow-hidden whitespace-nowrap">
              {etiquetaEjeMasLarga}
            </span>
            {ticks.map((tick) => (
              <span
                key={tick}
                className="absolute right-0 whitespace-nowrap text-text-muted"
                style={{
                  top: `${pctY(tick, graphMax, alto)}%`,
                  transform: "translateY(-50%)",
                }}
              >
                {formatCentavosEje(tick)}
              </span>
            ))}
          </div>

          {/* Área de trazado: el SVG dibuja grilla/líneas/puntos (formas,
              está bien que escalen); todo el texto y la interacción de
              tooltip van como overlay HTML encima, en un contenedor con la
              misma relación de aspecto para que las posiciones en %
              coincidan exactamente con las del `viewBox`. */}
          <div
            className="relative h-(--alto-trazado) min-w-0 flex-1 min-[481px]:h-auto"
            style={
              {
                aspectRatio: `${ANCHO} / ${alto}`,
                "--alto-trazado": `${alto}px`,
              } as CSSProperties
            }
          >
            <svg
              viewBox={`0 0 ${ANCHO} ${alto}`}
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              {/* Grilla horizontal — una línea por tick del eje Y */}
              {ticks.map((tick) => (
                <line
                  key={tick}
                  x1={PAD_IZQ}
                  x2={ANCHO - PAD_DER}
                  y1={yDeValor(tick, graphMax, alto)}
                  y2={yDeValor(tick, graphMax, alto)}
                  stroke="var(--color-border)"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              ))}

              {/* Una polilínea + puntos por año activo. El año en curso va
                  sólido; el resto, punteado (spec: "la línea punteada es
                  el año pasado"). */}
              {seriesActivas.map((serie) => {
                const esActual = serie.etiqueta === etiquetaAnioActual;
                const puntos = serie.valores
                  .map((valor, mesPunto) => `${xDeMes(mesPunto)},${yDeValor(valor, graphMax, alto)}`)
                  .join(" ");
                return (
                  <g key={serie.etiqueta}>
                    <polyline
                      points={puntos}
                      fill="none"
                      stroke={serie.color}
                      strokeWidth={2}
                      vectorEffect="non-scaling-stroke"
                      strokeDasharray={esActual ? undefined : "7 5"}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Puntos — HTML y no `<circle>`: en angosto el SVG se estira
                solo en horizontal (ver `preserveAspectRatio="none"`), y un
                círculo SVG saldría ovalado. */}
            {seriesActivas.flatMap((serie) => {
              const esActual = serie.etiqueta === etiquetaAnioActual;
              return serie.valores.map((valor, mesPunto) => {
                const esMesActual = esActual && mesPunto === mes;
                const diametro = esMesActual ? 10 : 6;
                return (
                  <span
                    key={`${serie.etiqueta}-${mesPunto}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute rounded-full"
                    style={{
                      left: `${pctX(mesPunto)}%`,
                      top: `${pctY(valor, graphMax, alto)}%`,
                      width: diametro,
                      height: diametro,
                      transform: "translate(-50%, -50%)",
                      backgroundColor: esMesActual ? "var(--color-background)" : serie.color,
                      border: esMesActual ? `2px solid ${serie.color}` : undefined,
                    }}
                  />
                );
              });
            })}

            {/* Etiquetas del eje X — nombre corto de mes. En angosto se
                muestra uno de cada dos, siempre incluyendo el mes actual. */}
            {NOMBRES_MES_ABREV.map((nombre, mesEtiqueta) => {
              if (!mesesEjeX(angosto).includes(mesEtiqueta)) return null;
              return (
                <span
                  key={nombre}
                  className="absolute text-[13px] whitespace-nowrap text-text-muted"
                  style={{
                    left: `${pctX(mesEtiqueta)}%`,
                    top: `${((alto - PAD_ABAJO + 8) / alto) * 100}%`,
                    transform: translateXDeMes(mesEtiqueta, angosto),
                  }}
                >
                  {nombre}
                </span>
              );
            })}

            {/* Números sobre los puntos del año en curso — solo el máximo y,
                si entra, el último (ver `mesesConEtiqueta`). */}
            {serieActual &&
              mesesConEtiqueta(serieActual.valores).map((mesEtiqueta) => {
                const abajo = ladoEtiqueta(serieActual.valores, mesEtiqueta, graphMax, alto) === "abajo";
                return (
                  <span
                    key={mesEtiqueta}
                    data-etiqueta-valor={mesEtiqueta}
                    className="absolute bg-background px-0.5 text-[13px] font-medium whitespace-nowrap text-text tabular-nums"
                    style={{
                      left: `${pctX(mesEtiqueta)}%`,
                      top: `${pctY(serieActual.valores[mesEtiqueta], graphMax, alto)}%`,
                      transform: `${translateXDeValor(mesEtiqueta)} ${
                        abajo ? "translateY(6px)" : "translateY(calc(-100% - 6px))"
                      }`,
                    }}
                  >
                    {formatCentavosCompacto(serieActual.valores[mesEtiqueta])}
                  </span>
                );
              })}

            {/* Hit-areas de tooltip, un "carril" vertical por mes — cubren
                todo el alto del área de trazado para que sea fácil de
                tocar en celular. Foco con teclado + tap fijan el tooltip;
                hover con mouse lo muestra sin fijar. */}
            {NOMBRES_MES.map((_, mesHit) => {
              const izq = (bordeMes(mesHit, "izq") / ANCHO) * 100;
              const der = (bordeMes(mesHit, "der") / ANCHO) * 100;
              const valorActual = serieActual?.valores[mesHit];
              const detalle = [
                serieActual
                  ? `${NOMBRES_MES[mesHit]} ${etiquetaAnioActual}: ${formatCentavos(valorActual ?? 0)}`
                  : `${NOMBRES_MES[mesHit]}: ${formatCentavos(seriesActivas[0]?.valores[mesHit] ?? 0)}`,
                ...otrasSeries.map((s) => `${s.etiqueta}: ${formatCentavos(s.valores[mesHit])}`),
              ].join(" · ");
              return (
                <button
                  key={mesHit}
                  type="button"
                  aria-label={detalle}
                  aria-pressed={tooltipFijado && mesTooltip === mesHit}
                  onMouseEnter={() => mostrarTooltip(mesHit)}
                  onMouseLeave={ocultarTooltip}
                  onFocus={() => mostrarTooltip(mesHit)}
                  onBlur={ocultarTooltip}
                  onClick={() => alternarTooltip(mesHit)}
                  className="absolute inset-y-0"
                  style={{ left: `${izq}%`, width: `${der - izq}%` }}
                />
              );
            })}

            {/* Tooltip flotante del mes activo (hover, foco o tap). */}
            {mesTooltip !== null && (
              <div
                role="status"
                className="pointer-events-none absolute top-1 z-10 flex flex-col gap-0.5 border border-border bg-surface-raised px-2.5 py-1.5 text-[14px] whitespace-nowrap text-text shadow-sm rounded-xl"
                style={
                  mesTooltip === 0
                    ? { left: 0 }
                    : mesTooltip === 11
                      ? { right: 0 }
                      : { left: `${pctX(mesTooltip)}%`, transform: "translateX(-50%)" }
                }
              >
                <span className="font-medium tabular-nums">
                  {NOMBRES_MES[mesTooltip]}{" "}
                  {serieActual ? etiquetaAnioActual : seriesActivas[0]?.etiqueta}:{" "}
                  {formatCentavos(
                    (serieActual ?? seriesActivas[0])?.valores[mesTooltip] ?? 0,
                  )}
                </span>
                {otrasSeries.map((s) => (
                  <span key={s.etiqueta} className="text-text-muted tabular-nums">
                    {s.etiqueta}: {formatCentavos(s.valores[mesTooltip])}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tabla accesible — meses × años activos. Visible en modo no
          compacto (detalle completo de /ganancia); en compacto queda
          `sr-only` (el resumen embebido ya tiene el número grande arriba,
          pero un lector de pantalla igual debe poder acceder al detalle
          mes a mes — spec 2026-09-11 punto 5). En angosto, la tabla visible
          deja una sola columna de año (el más reciente) y los demás van
          debajo de ese monto; lo oculto es `display:none`, así cada monto
          se lee una sola vez. */}
      {seriesActivas.length > 0 && (
        <div className={compacto ? "sr-only" : "@container overflow-x-auto"}>
          <table className={compacto ? undefined : "w-full text-[16px]"}>
            <caption className="sr-only">{leyenda}</caption>
            <thead>
              <tr className="border-b border-border text-[13px] text-text-muted">
                <th scope="col" className="py-2 text-left font-normal">
                  Mes
                </th>
                {seriesActivas.map((serie, i) => (
                  <th
                    key={serie.etiqueta}
                    scope="col"
                    className={`py-2 text-right font-normal${claseColumna(compacto, i)}`}
                  >
                    {serie.etiqueta}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {NOMBRES_MES.map((nombre, mesFila) => (
                <tr key={nombre} className="border-b border-border">
                  <th scope="row" className="py-2 text-left align-top font-normal text-text">
                    {nombre}
                  </th>
                  {seriesActivas.map((serie, i) => (
                    <td
                      key={serie.etiqueta}
                      className={`py-2 text-right align-top whitespace-nowrap tabular-nums text-text-muted${claseColumna(compacto, i)}`}
                    >
                      {formatCentavos(serie.valores[mesFila])}
                      {!compacto &&
                        i === 0 &&
                        seriesActivas.slice(1).map((otra) => (
                          <span key={otra.etiqueta} className="block text-[13px] @xl:hidden">
                            {otra.etiqueta} {formatCentavos(otra.valores[mesFila])}
                          </span>
                        ))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
