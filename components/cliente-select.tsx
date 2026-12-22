"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { CLASE_ENTRADA, CLASE_ETIQUETA, MensajeError } from "@/components/ui/campo";
import { useEffect, useMemo, useRef, useState } from "react";

import { AvisoCarga } from "@/components/ui/aviso-carga";
import { useCarga } from "@/components/ui/use-carga";

import { BotonAccion } from "@/components/boton-accion";
import { listarClientesActivosCompletos, obtenerCliente, type Cliente } from "@/lib/data/clientes";
import { createClient } from "@/lib/supabase/client";

export type { Cliente };

const ERROR_AL_CREAR = "No se pudo crear el cliente. Probá de nuevo.";

/** Estos campos viven dentro del formulario de la venta: Enter la guardaría
 * por detrás de la hoja. */
function sinEnviarLaVenta(event: React.KeyboardEvent) {
  if (event.key === "Enter") event.preventDefault();
}

const FOCUSABLES = "button:not([disabled]), input:not([disabled])";

type ClienteSelectProps = {
  value: string | null;
  onChange: (clienteId: string | null, cliente: Cliente | null) => void;
};

/**
 * Selector OPCIONAL de cliente para el formulario de comprobante (US7).
 * Decisión del dueño: el cliente es "en caso de ser necesario" — nunca
 * bloquea guardar. Permite buscar entre los clientes activos o dar de alta
 * uno nuevo con solo el nombre (el resto de la ficha se completa después
 * desde /clientes/[id]).
 */
export function ClienteSelect({ value, onChange }: ClienteSelectProps) {
  const [open, setOpen] = useState(false);
  const hoja = useRef<HTMLDivElement>(null);
  // Clientes dados de alta en esta sesión del selector (se suman a la lista cargada).
  const [nuevos, setNuevos] = useState<Cliente[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Cliente | null>(null);

  // --- Alta rápida inline -------------------------------------------
  const [creating, setCreating] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [creatingError, setCreatingError] = useState<string | null>(null);
  const [savingNuevo, setSavingNuevo] = useState(false);

  // Se vuelve a pedir cada vez que se abre el selector. Un fallo no se
  // confunde con "no hay clientes": avisa y deja reintentar.
  const { estado: carga, reintentar } = useCarga(() => listarClientesActivosCompletos(createClient()), {
    activo: open,
  });
  const loading = carga.tipo === "cargando";
  const clientes = useMemo(() => {
    if (carga.tipo !== "listo") return nuevos;
    const ids = new Set(carga.datos.map((c) => c.id));
    return [...carga.datos, ...nuevos.filter((c) => !ids.has(c.id))].sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [carga, nuevos]);

  // Al editar un comprobante que ya tiene cliente asignado, `value` llega
  // con un id pero todavía no tenemos el objeto para mostrar el nombre en
  // el botón — se resuelve una sola vez al montar.
  useEffect(() => {
    if (!value) return;
    let cancelled = false;

    const supabase = createClient();
    obtenerCliente(supabase, value).then((data) => {
      if (cancelled || !data) return;
      setSelected(data);
    });

    return () => {
      cancelled = true;
    };
    // Solo al montar: si el usuario cambia el cliente desde el picker, el
    // estado ya queda actualizado por handleSelect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter((c) => c.nombre.toLowerCase().includes(q));
  }, [clientes, query]);

  /** Cerrar la hoja sin elegir. Mientras se crea un cliente no se puede: se
   * guardaría la venta sin él. */
  function cerrar() {
    if (!savingNuevo) setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function alTeclear(event: KeyboardEvent) {
      if (event.key === "Tab") {
        // Tab queda en la hoja: detrás está el botón que guarda la venta.
        const focos = [...(hoja.current?.querySelectorAll<HTMLElement>(FOCUSABLES) ?? [])];
        if (focos.length === 0) return;
        const actual = focos.indexOf(document.activeElement as HTMLElement);
        const borde = event.shiftKey ? 0 : focos.length - 1;
        if (actual === -1 || actual === borde) {
          event.preventDefault();
          focos[event.shiftKey ? focos.length - 1 : 0].focus();
        }
        return;
      }
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (!savingNuevo) setOpen(false);
    }
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [open, savingNuevo]);

  function handleSelect(cliente: Cliente | null) {
    setSelected(cliente);
    onChange(cliente?.id ?? null, cliente);
    setOpen(false);
    setQuery("");
    setCreating(false);
    setNuevoNombre("");
    setCreatingError(null);
  }

  async function handleCrearCliente() {
    const nombre = nuevoNombre.trim();
    if (!nombre) {
      setCreatingError("Ingresá un nombre.");
      return;
    }

    setSavingNuevo(true);
    setCreatingError(null);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("crear_cliente", { p_nombre: nombre });

      if (error || !data) {
        setCreatingError(ERROR_AL_CREAR);
        return;
      }

      setNuevos((prev) => [...prev, data]);
      handleSelect(data);
    } catch {
      setCreatingError(ERROR_AL_CREAR);
    } finally {
      setSavingNuevo(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span id="cliente-etiqueta" className={CLASE_ETIQUETA}>
        Cliente <span className="font-normal text-text-muted">(opcional)</span>
      </span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-labelledby="cliente-etiqueta cliente-valor"
        className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-[#d0cec8] bg-surface px-3 text-[16px] text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
      >
        <span id="cliente-valor" className={selected ? "text-text" : "text-text-muted"}>
          {selected ? selected.nombre : "Sin cliente"}
        </span>
        <span aria-hidden="true" className="text-[15px] font-semibold text-primary">
          {selected ? "Cambiar" : "Elegir"}
        </span>
      </button>

      {open && (
        <div
          ref={hoja}
          role="dialog"
          aria-modal="true"
          aria-label="Elegir cliente"
          className="fixed inset-0 z-50 flex items-end justify-center bg-scrim px-0 sm:items-center sm:px-4"
        >
          <div className="flex rounded-t-2xl bg-surface sm:rounded-2xl max-h-[80dvh] w-full flex-col gap-3 border-t-2 border-mark px-5 py-[22px] sm:max-w-sm sm:border-t-2">
            <div className="flex items-baseline justify-between">
              <span className="font-display text-[22px] text-text">
                Elegir cliente
              </span>
              <button
                type="button"
                onClick={cerrar}
                disabled={savingNuevo}
                className="inline-flex min-h-11 items-center px-2 text-[15px] text-text-muted disabled:opacity-45"
              >
                Cerrar
              </button>
            </div>

            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={sinEnviarLaVenta}
              placeholder="Buscar cliente…"
              autoFocus
              className={CLASE_ENTRADA}
            />

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
              <button
                type="button"
                onClick={() => handleSelect(null)}
                disabled={savingNuevo}
                className="disabled:opacity-45 flex min-h-12 items-center border-b border-border px-1 text-left text-[16px] text-text hover:bg-surface-raised"
              >
                Sin cliente
              </button>

              {carga.tipo === "error" ? (
                <div className="px-1 py-3">
                  <AvisoCarga mensaje={carga.mensaje} onReintentar={reintentar} />
                </div>
              ) : loading ? (
                <p className="px-1 py-3 text-[16px] text-text-muted">Cargando…</p>
              ) : filtered.length === 0 ? (
                <p className="px-1 py-3 text-[16px] text-text-muted">
                  No hay clientes que coincidan.
                </p>
              ) : (
                filtered.map((cliente) => (
                  <button
                    key={cliente.id}
                    type="button"
                    onClick={() => handleSelect(cliente)}
                    disabled={savingNuevo}
                    className="disabled:opacity-45 flex min-h-12 items-center border-b border-border px-1 text-left text-[16px] text-text hover:bg-surface-raised"
                  >
                    {cliente.nombre}
                  </button>
                ))
              )}
            </div>

            <div className="pt-1">
              {!creating ? (
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className={`${BOTON_SECUNDARIO} flex w-full px-3 text-primary`}
                >
                  + Nuevo cliente
                </button>
              ) : (
                <div className="flex flex-col gap-2">
                  <input
                    type="text"
                    value={nuevoNombre}
                    onChange={(event) => setNuevoNombre(event.target.value)}
                    onKeyDown={sinEnviarLaVenta}
                    placeholder="Nombre o empresa"
                    autoFocus
                    className={CLASE_ENTRADA}
                  />
                  {creatingError && (
                    <MensajeError>{creatingError}</MensajeError>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCreating(false);
                        setNuevoNombre("");
                        setCreatingError(null);
                      }}
                      disabled={savingNuevo}
                      className={`${BOTON_SECUNDARIO} flex flex-1 px-3 disabled:opacity-45`}
                    >
                      Cancelar
                    </button>
                    <BotonAccion
                      cargando={savingNuevo}
                      textoCargando="Creando…"
                      type="button"
                      onClick={() => void handleCrearCliente()}
                      className={`${BOTON_PRIMARIO} flex-1 px-3`}
                    >
                      Crear y usar
                    </BotonAccion>
                  </div>
                  <p className="text-[14px] text-text-muted">
                    El resto de los datos del cliente se puede completar
                    después desde su ficha.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
