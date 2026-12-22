"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { CLASE_ENTRADA, CLASE_ETIQUETA, MensajeError } from "@/components/ui/campo";
import { useEffect, useMemo, useRef, useState } from "react";

import { AvisoCarga } from "@/components/ui/aviso-carga";
import { useCarga } from "@/components/ui/use-carga";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { listarClientesActivosCompletos, obtenerCliente, type Cliente } from "@/lib/data/clientes";
import { esCorte } from "@/lib/dominio/corte";
import { createClient } from "@/lib/supabase/client";

export type { Cliente };

const ERROR_AL_CREAR = "No se pudo crear el cliente. Probá de nuevo.";
const SIN_RESPUESTA = "No sabemos si se creó. Fijate en la lista antes de repetir.";
const ESPERA_MS = 20_000;

/** Estos campos viven dentro del formulario de la venta: Enter la guardaría
 * por detrás de la hoja. */
function sinEnviarLaVenta(event: React.KeyboardEvent) {
  if (event.key === "Enter") event.preventDefault();
}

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
  // Clientes dados de alta en esta sesión del selector (se suman a la lista cargada).
  const [nuevos, setNuevos] = useState<Cliente[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Cliente | null>(null);

  // --- Alta rápida inline -------------------------------------------
  const [creating, setCreating] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [creatingError, setCreatingError] = useState<string | null>(null);
  const [savingNuevo, setSavingNuevo] = useState(false);
  const buscador = useRef<HTMLInputElement>(null);
  const campoNombre = useRef<HTMLInputElement>(null);
  // La persona ya eligió (también "Sin cliente"): la lectura del cliente
  // original, si llega después, no la pisa.
  const yaEligio = useRef(false);
  const [falloOriginal, setFalloOriginal] = useState(false);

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

    async function leer(id: string) {
      const data = await obtenerCliente(createClient(), id).catch(() => null);
      if (cancelled || yaEligio.current) return;
      if (data) setSelected(data);
      else setFalloOriginal(true);
    }
    void leer(value);
    // Sin respuesta no queda en "Cargando…"; si llega después, se muestra.
    const espera = setTimeout(() => setFalloOriginal(true), ESPERA_MS);

    return () => {
      cancelled = true;
      clearTimeout(espera);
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

  // Los botones que se bloquean o desaparecen ("Crear y usar", "Probar de
  // nuevo") sueltan el foco: vuelve a un campo de la hoja.
  useEffect(() => {
    if (!open || savingNuevo || document.activeElement !== document.body) return;
    (campoNombre.current ?? buscador.current)?.focus({ preventScroll: true });
  }, [open, savingNuevo, creating, carga.tipo]);

  function handleSelect(cliente: Cliente | null) {
    yaEligio.current = true;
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

    let espera: ReturnType<typeof setTimeout> | undefined;
    let pedido;
    try {
      // `Promise.resolve`: el pedido de supabase-js sale cada vez que se le
      // hace `then`, así que se le hace una sola.
      pedido = Promise.resolve(createClient().rpc("crear_cliente", { p_nombre: nombre }));
      const respuesta = await Promise.race([
        pedido,
        new Promise<null>((resolver) => {
          espera = setTimeout(() => resolver(null), ESPERA_MS);
        }),
      ]);

      if (respuesta === null) {
        // Si llega tarde se suma a la lista, pero no se elige solo.
        void pedido.then(
          ({ data }) => {
            if (data) setNuevos((prev) => [...prev, data]);
          },
          () => {},
        );
        noSeSabe();
        return;
      }

      const { data, error } = respuesta;
      if (error && esCorte(error)) {
        noSeSabe();
        return;
      }
      if (error || !data) {
        setCreatingError(ERROR_AL_CREAR);
        return;
      }

      setNuevos((prev) => [...prev, data]);
      handleSelect(data);
    } catch {
      noSeSabe();
    } finally {
      clearTimeout(espera);
      setSavingNuevo(false);
    }
  }

  function noSeSabe() {
    setCreatingError(SIN_RESPUESTA);
    // La búsqueda puesta podría esconder justo al que se creó.
    setQuery("");
    reintentar();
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
          {selected
            ? selected.nombre
            : !value
              ? "Sin cliente"
              : falloOriginal
                ? "No se pudo cargar el cliente"
                : "Cargando…"}
        </span>
        <span aria-hidden="true" className="text-[15px] font-semibold text-primary">
          {selected || value ? "Cambiar" : "Elegir"}
        </span>
      </button>

      <BottomSheet open={open} ariaLabel="Elegir cliente" onClose={cerrar} bloqueada={savingNuevo}>
        {/* 46px: el relleno y el filete de la hoja. */}
        <div className="flex max-h-[calc(80dvh-46px)] flex-col gap-3">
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
            ref={buscador}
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
                  ref={campoNombre}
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
      </BottomSheet>
    </div>
  );
}
