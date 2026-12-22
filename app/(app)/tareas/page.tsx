import Link from "next/link";

import { NotificacionesBanner } from "@/components/notificaciones-banner";
import { InformarTareasPendientes } from "@/components/tareas-badge";
import { TablaTareas } from "@/components/tareas/tabla-tareas";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import {
  CELDA_PRIMERA,
  CELDA_TEXTO,
  ContenedorTabla,
  FILA_ENCABEZADO,
  TABLA_AJUSTADA,
  TH_PRIMERA,
  TH_TEXTO,
} from "@/components/ui/tabla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { hoyISO } from "@/lib/fechas";
import { cargarTareas, completarComprobantes } from "@/lib/data/tareas";
import { leerDestinoEfectivo } from "@/lib/data/plata";
import { DESTINO_EFECTIVO_DEFAULT } from "@/lib/dominio/transferencias";
import { cuandoAviso } from "@/lib/dominio/tareas-tabla";
import { leerAvisos } from "@/lib/notificaciones";
import { sesionActual } from "@/lib/sesion-actual";
import { createClient } from "@/lib/supabase/server";
import { contarTareasPendientes, type Tarea } from "@/lib/dominio/tareas";

// Las tareas se calculan sobre datos en vivo — no se pueden cachear.
export const dynamic = "force-dynamic";

/**
 * `/tareas` — una sola tabla (sin grupos por sector, pedido del dueño), la
 * misma de Inicio (`TablaTareas`), ordenada por urgencia y después por
 * antigüedad (`lib/dominio/tareas.ts`). Solo aparecen las tareas que le tocan
 * a quien mira. "Confirmar" pagos y "Pasar a la cuenta" se resuelven en el
 * lugar; el resto lleva a su pantalla.
 *
 * Aparte: la tabla "Avisos" (`stock_bajo`/`gasto_nuevo`,
 * `lib/notificaciones.ts`), el banner de permiso de push
 * (`NotificacionesBanner`) y el link discreto "Cambiar contraseña" —
 * pantalla `/notificaciones` retirada 2026-09-16, fundida acá (Avisos se
 * fusiona en Tareas, decisión del dueño); el link de cambio de contraseña
 * voluntario vivía al pie de esa pantalla y no tenía ninguna otra entrada
 * en la app, así que viaja acá con el resto.
 */
export default async function TareasPage() {
  const supabase = await createClient();
  const { vendedor: yo } = await sesionActual();

  const hoy = hoyISO();

  const [resultado, destino, avisos] = await Promise.all([
    cargarTareas(supabase, { miVendedorId: yo?.id ?? null, hoy }).catch(
      (err: unknown) => {
        console.error("TareasPage", err);
        return null;
      },
    ),
    leerDestinoEfectivo(supabase),
    leerAvisos(supabase),
  ]);
  // Si falla, se muestra el error en vez de "Todo al día" sobre datos incompletos.
  const error = resultado ? null : "No se pudieron cargar las tareas.";
  const tareas: Tarea[] = resultado ? await completarComprobantes(supabase, resultado.tareas) : [];
  // Lectura parcial: se muestra lo que hay, con aviso y sin contarlo como total.
  const aviso = resultado?.fuentes.aviso ?? null;
  const completas = resultado?.fuentes.completas ?? false;

  const urgentes = tareas.filter((t) => t.urgencia === "urgente").length;

  return (
    <div className="@container w-full">
      {/* El número ya está calculado: el badge no lo pide de nuevo. */}
      {resultado && completas && <InformarTareasPendientes cantidad={contarTareasPendientes(resultado.tareas)} />}
      {/*
        Encabezado y contenido comparten el mismo contenedor (`max-w` +
        `mx-auto`) para que "N pendientes" quede alineado con el borde
        derecho de la tabla, no con el de la ventana. Lo secundario (Avisos,
        instalar app y cambiar contraseña) va debajo; recién desde `@6xl`
        (ancho real del contenido, no del viewport — ahí entra el rail) va al
        costado: con menos ancho la tabla perdería la columna "Tipo".
      */}
      <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5 pb-8 @6xl:grid @6xl:max-w-[1400px] @6xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] @6xl:items-start @6xl:gap-x-16">
        <EncabezadoPantalla
          titulo="Para hacer"
          pregunta="¿Qué te toca resolver?"
          className="@6xl:col-span-2"
          acciones={
            completas &&
            tareas.length > 0 && (
              <p className="text-[16px] text-text-muted tabular-nums">
                {tareas.length} {tareas.length === 1 ? "pendiente" : "pendientes"}
                {urgentes > 0 && (
                  <>
                    {" · "}
                    <span className="font-medium text-accent">
                      {urgentes} {urgentes === 1 ? "urgente" : "urgentes"}
                    </span>
                  </>
                )}
              </p>
            )
          }
        />

        {/* Columna principal: tareas */}
        <div className="flex min-w-0 flex-col gap-5">
          {aviso && (
            <p role="alert" className="text-[16px] text-accent">
              {aviso}
            </p>
          )}
          {error ? (
            <p role="alert" className="py-6 text-[16px] text-accent">
              {error}
            </p>
          ) : tareas.length === 0 ? (
            completas && (
            <Tarjeta className="flex items-center gap-2.5 text-[16px] text-text">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="h-6 w-6 shrink-0 text-secondary"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="m8 12.5 2.8 2.8L16 9.5" />
              </svg>
              No hay nada pendiente.
            </Tarjeta>
            )
          ) : (
            <TablaTareas
              tareas={tareas}
              medioDeposito={destino.error ? null : (destino.data ?? DESTINO_EFECTIVO_DEFAULT)}
              etiqueta="Para hacer"
            />
          )}
        </div>

        {/* Columna lateral: avisos, instalar app y cambiar contraseña */}
        <div className="mt-2 flex min-w-0 flex-col gap-5 @6xl:mt-0">
          {avisos.error ? (
            <p role="alert" className="text-[16px] text-accent">
              {avisos.error}
            </p>
          ) : (
            avisos.data &&
            avisos.data.length > 0 && (
              <ContenedorTabla
                aria-labelledby="tareas-avisos"
                arriba={
                  <h2 id="tareas-avisos" className="font-display text-[20px] leading-tight text-text">
                    Avisos
                  </h2>
                }
              >
                <table className={TABLA_AJUSTADA}>
                  <thead>
                    <tr className={FILA_ENCABEZADO}>
                      <th scope="col" className={TH_PRIMERA}>
                        Cuándo
                      </th>
                      <th scope="col" className={TH_TEXTO}>
                        Aviso
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {avisos.data.map((aviso) => (
                      <tr key={aviso.id}>
                        <th scope="row" className={`${CELDA_PRIMERA} w-px font-normal! whitespace-nowrap`}>
                          {cuandoAviso(aviso.created_at, hoy)}
                        </th>
                        <td className={`${CELDA_TEXTO} text-text [overflow-wrap:anywhere]`}>{aviso.frase}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ContenedorTabla>
            )
          )}

          <NotificacionesBanner />

          <Link
            prefetch={false}
            href="/cambiar-password"
            className="mb-4 inline-flex min-h-11 items-center self-start text-[14px] text-text-muted underline-offset-2 hover:text-text hover:underline"
          >
            Cambiar contraseña
          </Link>
        </div>
      </div>
    </div>
  );
}
