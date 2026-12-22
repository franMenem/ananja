import type { ReactNode } from "react";

import { AsignarRolButton } from "@/components/revendedores/asignar-rol-button";
import { ListaRevendedores } from "@/components/personas/lista-revendedores";
import { BotellasAdeudadas } from "@/components/revendedores/botellas-adeudadas";
import { EspacioRevendedorButton } from "@/components/revendedores/espacio-revendedor-button";
import { RechazarPendienteButton } from "@/components/revendedores/rechazar-pendiente-button";
import { Aviso } from "@/components/ui/aviso";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { LinkBoton } from "@/components/ui/link-boton";
import { Plegado } from "@/components/revendedores/plegado";
import {
  armarFilasRevendedoras,
  idsConBotellas,
  textoBotellas,
  totalesDeLista,
} from "@/lib/dominio/personas";
import { sumarPendientesPorVendedor } from "@/lib/data/pagos-revendedor";
import { cargarBotellasAdeudadas, datosParaTablaPorLote, leerDatosBotellas } from "@/lib/data/botellas-adeudadas";
import { tablaPorLote } from "@/lib/dominio/botellas-por-lote";
import { TablaBotellasPorLote } from "@/components/personas/tabla-botellas-por-lote";
import {
  listarAdminsActivos,
  listarAdminsConEspacio,
  listarCoordinadoresActivos,
  listarEncargadoIdsActivos,
  listarPendientesAprobacion,
  listarPersonasPorIds,
  listarProductos,
  listarResumenRevendedorTodos,
  listarRevendedoresRol,
  listarStockRevendedorTodos,
} from "@/lib/data/revendedores";
import { formatFechaHora, hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { capitalizar, concordar, envase, formatPresentacion } from "@/lib/negocio";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * `/revendedores` — panel de admin para el ciclo de vida de un usuario
 * (reglas de negocio en
 * `0026_roles_pendiente_espacio_revendedor.sql`):
 *
 *  1. Pendientes de aprobar (`rol = 'pendiente'`): aviso arriba de la tabla,
 *     solo si hay alguno.
 *  2. La tabla: `rol = 'revendedor'`, admins con su propio espacio,
 *     coordinadoras activas y cualquier otra persona con botellas en poder
 *     (así el Total cierra con "En revendedoras" de Botellas e Inicio).
 *  3. "Equipo: admins", con el toggle de su espacio. Un admin NUNCA se pasa a
 *     revendedor.
 *
 * Una lectura fallida nunca se muestra como 0, $0 o "Al día".
 */
export default async function RevendedoresPage() {
  const supabase = await createClient();

  // Una sola lectura para "Última entrega", "Botellas adeudadas" y la tabla
  // por lote. Cada uno la atrapa por separado.
  const lecturaBotellas = leerDatosBotellas(supabase, { tipo: "todo" });

  const [
    pendientes,
    revendedoresRol,
    adminsConEspacio,
    admins,
    coordinadores,
    encargados,
    stock,
    resumenes,
    productos,
    botellas,
    porConfirmar,
    datosBotellas,
  ] = await Promise.all([
    listarPendientesAprobacion(supabase),
    listarRevendedoresRol(supabase),
    listarAdminsConEspacio(supabase),
    listarAdminsActivos(supabase),
    listarCoordinadoresActivos(supabase),
    listarEncargadoIdsActivos(supabase),
    listarStockRevendedorTodos(supabase),
    listarResumenRevendedorTodos(supabase),
    listarProductos(supabase),
    cargarBotellasAdeudadas(supabase, { tipo: "todo" }, lecturaBotellas).catch((error) => {
      console.error("cargarBotellasAdeudadas", error);
      return null;
    }),
    sumarPendientesPorVendedor(supabase),
    lecturaBotellas.catch((error) => {
      console.error("leerDatosBotellas", error);
      return null;
    }),
  ]);

  const porRol = [...revendedoresRol.data, ...adminsConEspacio.data, ...coordinadores.data];
  const filasStock = stock.error ? null : stock.data;
  // Quienes tienen botellas sin ser fila por su rol (p. ej. un admin con el espacio apagado).
  const porBotellas = await listarPersonasPorIds(supabase, idsConBotellas(filasStock, new Set(porRol.map((p) => p.id))));
  const incompleta = Boolean(
    revendedoresRol.error || adminsConEspacio.error || coordinadores.error || porBotellas.error,
  );

  const filas = armarFilasRevendedoras({
    porRol,
    porBotellas: porBotellas.data,
    stock: filasStock,
    resumenes: resumenes.error ? null : resumenes.data,
    porConfirmar: porConfirmar.data,
    encargados: encargados.error ? null : encargados.data,
    entregas: datosBotellas?.entregasDb ?? null,
  });
  const totales = totalesDeLista(filas, !resumenes.error, !stock.error);

  let tablaLotes = null;
  if (datosBotellas && !incompleta) {
    try {
      const { enManos, ventas, lotes } = datosParaTablaPorLote(datosBotellas);
      tablaLotes = tablaPorLote(
        filas.filter((f) => f.porRol).map((f) => ({ id: f.id, nombre: f.nombre })),
        enManos,
        ventas,
        lotes,
        hoyISO(),
      );
    } catch (error) {
      console.error("tablaPorLote", error);
    }
  }

  const avisos = [
    incompleta && "No se pudo cargar la lista completa.",
    productos.error && "No se pudieron cargar los tamaños.",
    stock.error && "No se pudo cargar cuántas botellas tiene cada una.",
    resumenes.error && "No se pudo cargar lo que deben.",
    porConfirmar.error,
    !datosBotellas && "No se pudo cargar la última entrega.",
  ].filter((a): a is string => Boolean(a));

  const hayAdeudadas =
    botellas === null || botellas.total > 0 || botellas.coordinadoras.some((c) => c.sinBotellaCentavos !== 0);

  const botonSumar = (
    <LinkBoton prefetch={false} href="/revendedores/invitar" className={`${BOTON_SECUNDARIO} flex px-4`}>
      + Sumar persona
    </LinkBoton>
  );

  return (
    <div className="flex flex-col gap-4 pb-8">
      <EncabezadoPantalla
        titulo="Revendedoras"
        pregunta={
          <>
            Entre todas tienen{" "}
            <span className="font-semibold text-text tabular-nums">
              {incompleta || totales.total === null ? "—" : textoBotellas(totales.total)}
            </span>{" "}
            · deben{" "}
            <span className="font-semibold text-text tabular-nums">
              {incompleta || totales.debeCentavos === null ? "—" : formatCentavos(totales.debeCentavos)}
            </span>
          </>
        }
        acciones={<div className="hidden md:flex">{botonSumar}</div>}
      />

      <AvisoPendientes pendientes={pendientes} />

      {avisos.map((a) => (
        <Aviso key={a} role="alert">
          {a}
        </Aviso>
      ))}

      <ListaRevendedores
        filas={filas}
        tamanos={productos.data.map((p) => ({ id: p.id, etiqueta: formatPresentacion(p.presentacion_ml) }))}
        anioActual={hoyISO().slice(0, 4)}
        incompleta={incompleta}
        stockLeido={!stock.error}
        resumenLeido={!resumenes.error}
      />

      <div className="flex flex-col md:hidden">{botonSumar}</div>

      <Plegado titulo={`${capitalizar(envase(2))} ${concordar("vendidos", "vendidas")} por lote`}>
        <TablaBotellasPorLote tabla={tablaLotes} />
      </Plegado>

      {hayAdeudadas && (
        <Plegado titulo={`${capitalizar(envase(2))} adeudadas`}>
          <BotellasAdeudadas resumen={botellas} variante="equipo" mostrarPorPersona />
        </Plegado>
      )}

      <Equipo admins={admins} />
    </div>
  );
}

type Pendientes = Awaited<ReturnType<typeof listarPendientesAprobacion>>;

/** Quién espera aprobación, con sus acciones. Sin pendientes no se dibuja nada. */
function AvisoPendientes({ pendientes }: { pendientes: Pendientes }): ReactNode {
  if (pendientes.error) return <Aviso role="alert">No se pudo cargar quién espera aprobación.</Aviso>;
  const lista = pendientes.data;
  if (lista.length === 0) return null;
  return (
    <section
      aria-labelledby="esperan-aprobacion"
      className="flex flex-col gap-2 rounded-2xl border border-[#fec84b] bg-warning-tint px-4 py-3 lg:px-5"
    >
      <h2 id="esperan-aprobacion" className="text-[16px] font-semibold text-text">
        {lista.length === 1 ? "1 persona espera aprobación" : `${lista.length} personas esperan aprobación`}
      </h2>
      <div className="flex flex-col divide-y divide-line">
        {lista.map((p) => (
          <div key={p.id} className="flex flex-col gap-2 py-3 lg:flex-row lg:items-center lg:justify-between lg:gap-3">
            <div className="flex min-w-0 flex-col">
              <span className="text-[16px] font-semibold break-words text-text">{p.nombre}</span>
              <span className="text-[14px] break-words text-text-muted">{p.email ?? "—"}</span>
              <span className="text-[14px] text-text-muted">
                Se registró {p.creado_en ? formatFechaHora(p.creado_en) : "—"}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <AsignarRolButton
                vendedorId={p.id}
                nombre={p.nombre}
                rolDestino="revendedor"
                label="Hacer revendedor"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-primary bg-surface px-4 text-[15px] font-semibold text-primary"
              />
              <AsignarRolButton
                vendedorId={p.id}
                nombre={p.nombre}
                rolDestino="admin"
                label="Hacer admin"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#d0cec8] bg-surface px-4 text-[15px] font-semibold text-text hover:bg-background"
              />
              <RechazarPendienteButton
                vendedorId={p.id}
                nombre={p.nombre}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#d0cec8] bg-surface px-4 text-[15px] font-semibold text-text-muted hover:bg-background hover:text-accent"
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

type Admins = Awaited<ReturnType<typeof listarAdminsActivos>>;

function Equipo({ admins }: { admins: Admins }) {
  return (
    <Plegado titulo={`Equipo: admins (${admins.error ? "—" : admins.data.length})`} conTarjeta>
      {admins.error ? (
        <Aviso role="alert">No se pudo cargar la lista de admins.</Aviso>
      ) : admins.data.length === 0 ? (
        <p className="text-[16px] text-text-muted">No hay admins activos.</p>
      ) : (
        <div className="flex flex-col divide-y divide-line">
          {admins.data.map((a) => (
            <div key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <div className="flex min-w-0 flex-col">
                <span className="text-[16px] font-semibold break-words text-text">{a.nombre}</span>
                <span className="text-[14px] break-words text-text-muted">{a.email ?? "—"}</span>
                <span className="text-[14px] text-text-muted">
                  Espacio de revendedor: {a.revende ? "habilitado" : "apagado"}
                </span>
              </div>
              {a.revende ? (
                <EspacioRevendedorButton
                  vendedorId={a.id}
                  nombre={a.nombre}
                  habilitar={false}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-[#d0cec8] bg-surface px-4 text-[15px] font-semibold text-text-muted hover:bg-background hover:text-accent"
                />
              ) : (
                <EspacioRevendedorButton
                  vendedorId={a.id}
                  nombre={a.nombre}
                  habilitar={true}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-primary px-4 text-[15px] font-semibold text-primary"
                />
              )}
            </div>
          ))}
        </div>
      )}
    </Plegado>
  );
}
