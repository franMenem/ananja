"use client";

import { BOTON_PRIMARIO } from "@/components/ui/boton";
import { claseChip } from "@/components/ui/chip";
import { AvisoCarga } from "@/components/ui/aviso-carga";
import { useCarga } from "@/components/ui/use-carga";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { NumeroGrande } from "@/components/ui/numero-grande";
import { Tarjeta } from "@/components/ui/tarjeta";
import { TablaGastos } from "@/components/gastos/tabla-gastos";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";

import { listarCategorias, listarGastos, type GastoRow } from "@/lib/data/gastos";
import { categoriaVigente, parsearFiltroGastos, serializarFiltroGastos, type FiltroGastos } from "@/lib/dominio/filtro-gastos";
import { NOMBRES_MES_MAYUS, hoyISO } from "@/lib/fechas";
import { agruparGastosPorMes, rangoDeMes, resumenMesGastos } from "@/lib/dominio/gastos";
import { totalGastos } from "@/lib/dominio/gastos-ganancia-tabla";
import { formatCentavos } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import { LinkBoton } from "@/components/ui/link-boton";

function todayYYYYMM(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

const SIN_GASTOS: GastoRow[] = [];

/** `useSearchParams` pide un límite de Suspense para no cortar el prerenderizado. */
export default function GastosPage() {
  return (
    <Suspense fallback={<p className="py-6 text-[16px] text-text-muted">Cargando…</p>}>
      <GastosContenido />
    </Suspense>
  );
}

/**
 * Los filtros APLICADOS (categoría y mes) viven en la URL (`?c=&m=`), como el
 * de `/mi/ventas`: así sobreviven a abrir un gasto y volver con "atrás". Se
 * escriben con `window.history.replaceState` (Next lo integra con
 * `useSearchParams`) sin pedirle la página al servidor; lo que sí cambia es
 * la consulta de gastos, que se vuelve a hacer con el filtro nuevo.
 */
function GastosContenido() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams?.toString() ?? "";
  const { categoriaId: categoriaDeLaUrl, mes: mesFiltro } = useMemo(
    () => parsearFiltroGastos(new URLSearchParams(query)),
    [query],
  );

  function aplicarFiltro(nuevo: FiltroGastos) {
    const qs = serializarFiltroGastos(nuevo);
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  }

  // Independiente del filtro de gastos: se carga una sola vez al montar.
  const { estado: cargaCategorias, reintentar: reintentarCategorias } = useCarga(() => listarCategorias(createClient()));
  const categorias = cargaCategorias.tipo === "listo" ? cargaCategorias.datos : [];
  // Una categoría de la URL que no existe se ignora (solo si las categorías cargaron bien).
  const categoriaFiltro = categoriaVigente(categoriaDeLaUrl, cargaCategorias.tipo === "listo" ? categorias : null);
  // Con una categoría en la URL se espera a saber si existe antes de pedir los gastos.
  const categoriasResueltas = !categoriaDeLaUrl || cargaCategorias.tipo !== "cargando";

  const { estado: carga, reintentar } = useCarga(
    () =>
      listarGastos(createClient(), {
        categoriaId: categoriaFiltro || undefined,
        rango: mesFiltro ? rangoDeMes(mesFiltro) : undefined,
      }),
    { clave: `${categoriaFiltro}|${mesFiltro}`, activo: categoriasResueltas },
  );
  const loading = carga.tipo === "cargando";
  const gastos = carga.tipo === "listo" ? carga.datos : SIN_GASTOS;

  const mesHeader = mesFiltro || todayYYYYMM();

  const { totalMesCentavos, categoriaMasPesada } = useMemo(() => {
    const delMes = gastos.filter((g) => g.fecha.startsWith(mesHeader));
    const { totalCentavos, categoriaMasPesada } = resumenMesGastos(delMes);
    return { totalMesCentavos: totalCentavos, categoriaMasPesada };
  }, [gastos, mesHeader]);

  const grupos = useMemo(() => agruparGastosPorMes(gastos), [gastos]);

  const hayFiltro = Boolean(categoriaFiltro || mesFiltro);

  const nombreMesHeader = NOMBRES_MES_MAYUS[Number(mesHeader.slice(5, 7)) - 1].toLowerCase();

  /* El <input type="month"> nativo se ve tosco vacío (appearance-none sin
     valor no muestra nada); se envuelve en un control propio que siempre
     exhibe "MM/AAAA ▾" y el input queda invisible encima, capturando el click
     para abrir el selector nativo. */
  const selectorMes = (
    <div className="relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface px-3">
      <span className="text-[16px] text-text tabular-nums">
        {mesHeader.slice(5, 7)}/{mesHeader.slice(0, 4)}
      </span>
      <span aria-hidden="true" className="text-[14px] text-text-muted">
        ▾
      </span>
      <input
        type="month"
        aria-label="Filtrar por mes"
        value={mesFiltro}
        onChange={(event) => aplicarFiltro({ categoriaId: categoriaFiltro, mes: event.target.value })}
        className="absolute -inset-px cursor-pointer opacity-0"
      />
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-5 pb-8">
      <EncabezadoPantalla
        titulo="Gastos"
        pregunta="¿En qué se fue la plata este mes?"
        acciones={
          <div className="hidden items-center gap-3 md:flex">
            {selectorMes}
            <LinkBoton prefetch={false} href="/gastos/nuevo" className={`${BOTON_PRIMARIO} flex px-5`}>
              + Registrar gasto
            </LinkBoton>
          </div>
        }
      />

      {carga.tipo !== "error" && (
      <Tarjeta className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-x-8">
        <NumeroGrande etiqueta={`Gastado en ${nombreMesHeader}`}>{formatCentavos(totalMesCentavos)}</NumeroGrande>
        <div className="flex min-w-0 flex-col gap-0.5">
          {categoriaMasPesada && (
            <>
              <span className="text-[15px] text-text-muted">Categoría más pesada</span>
              <span className="text-[18px] font-semibold break-words text-text">{categoriaMasPesada}</span>
            </>
          )}
          <span className="text-[14px] text-text-muted">
            {gastos.length} registro{gastos.length === 1 ? "" : "s"}
          </span>
        </div>
      </Tarjeta>
      )}

      {/* Chips de categoría */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por categoría">
        <button type="button" onClick={() => aplicarFiltro({ categoriaId: "", mes: mesFiltro })} aria-pressed={categoriaFiltro === ""} className={claseChip(categoriaFiltro === "")}>
          Todas
        </button>
        {categorias.map((categoria) => (
          <button
            key={categoria.id}
            type="button"
            onClick={() => aplicarFiltro({ categoriaId: categoria.id, mes: mesFiltro })}
            aria-pressed={categoriaFiltro === categoria.id}
            className={claseChip(categoriaFiltro === categoria.id)}
          >
            {categoria.nombre}
          </button>
        ))}
      </div>

      {cargaCategorias.tipo === "error" && (
        <AvisoCarga mensaje={cargaCategorias.mensaje} onReintentar={reintentarCategorias} />
      )}

      {/* Celular: fuera de la rama cargando/vacío/error, así se puede cambiar
          de mes aunque el elegido no tenga gastos. */}
      <div className="self-start md:hidden">{selectorMes}</div>

      {carga.tipo === "error" ? (
        <AvisoCarga variante="pagina" mensaje={carga.mensaje} onReintentar={reintentar} />
      ) : loading ? (
        <p className="py-6 text-[16px] text-text-muted">Cargando…</p>
      ) : gastos.length === 0 ? (
        <Tarjeta className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <p className="text-[20px] leading-[1.25] font-semibold text-text text-balance">
            {hayFiltro ? "No hay gastos que coincidan con el filtro." : "Todavía no registraste ningún gasto."}
          </p>
          {!hayFiltro && (
            <p className="max-w-sm text-[16px] leading-[1.5] text-text-muted">
              Cuando registres el primero, acá vas a ver el monto, la categoría y quién lo cargó.
            </p>
          )}
          <LinkBoton prefetch={false} href="/gastos/nuevo" className={`${BOTON_PRIMARIO} mt-2 flex px-6`}>
            + Registrar {hayFiltro ? "un gasto" : "el primero"}
          </LinkBoton>
        </Tarjeta>
      ) : (
        <>
          <TablaGastos
            grupos={grupos}
            hoy={hoyISO()}
            totalCentavos={totalGastos(gastos)}
            etiquetaTotal={mesFiltro ? "Total" : "Total (todos los meses)"}
          />

          <LinkBoton prefetch={false} href="/gastos/nuevo" className={`${BOTON_PRIMARIO} flex md:hidden`}>
            + Registrar gasto
          </LinkBoton>
        </>
      )}
    </div>
  );
}
