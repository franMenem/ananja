"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useEffect, useMemo, useState } from "react";

import { CLASE_ETIQUETA, MensajeError } from "@/components/ui/campo";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useEnvio } from "@/components/ui/use-envio";
import { BotonAccion } from "@/components/boton-accion";
import { AvisoCarga } from "@/components/ui/aviso-carga";
import { useCarga } from "@/components/ui/use-carga";
import { listarCategoriasActivas, obtenerCategoria, type CategoriaGasto } from "@/lib/data/gastos";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { borrarPendiente } from "@/lib/guardados-pendientes";
import { createClient } from "@/lib/supabase/client";

const NUEVA_VALUE = "__nueva__";
const YA_CREADA = "Ya se había creado con el nombre anterior: elegila de la lista.";

type CategoriaSelectProps = {
  /** Id de la categoría seleccionada, o `null` si todavía no hay selección. */
  value: string | null;
  /** Se llama con el id de la categoría elegida (o recién creada). */
  onChange: (categoriaId: string) => void;
  className?: string;
  /** Avisa mientras el campo de categoría nueva está abierto (o agregándose):
   * el formulario no se manda así, porque `value` sigue siendo la anterior. */
  onAltaAbierta?: (abierta: boolean) => void;
};

/** Lo que dice el formulario si se lo quiere mandar con el alta abierta. */
export const MENSAJE_ALTA_ABIERTA = "Terminá de agregar la categoría o tocá Cancelar.";

/**
 * Selector de categoría de gasto con alta rápida inline ("+ Nueva
 * categoría").
 *
 * El alta usa clave contra duplicados. Con un corte sin resolver, "Cancelar"
 * conserva el nombre; elegir una categoría de la lista lo da por resuelto.
 */
export function CategoriaSelect({
  value,
  onChange,
  className,
  onAltaAbierta,
}: CategoriaSelectProps) {
  // Categorías dadas de alta desde este selector (se suman a la lista cargada).
  const [nuevas, setNuevas] = useState<CategoriaGasto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const envio = useEnvio();
  const saving = envio.ocupado;
  const clave = useClaveGuardado<ArgsUnaVez<"crear_categoria_gasto">>({ aLaVista: adding });

  useEffect(() => {
    onAltaAbierta?.(adding);
    return () => onAltaAbierta?.(false);
  }, [adding, onAltaAbierta]);

  // Un fallo de la lista no se confunde con "no hay categorías": en el lugar
  // del select se avisa y se puede reintentar, sin trabar el resto del form.
  const { estado: carga, reintentar } = useCarga(async () => {
    const supabase = createClient();
    const { data, error: fetchError } = await listarCategoriasActivas(supabase);
    if (fetchError) return { data, error: "No se pudo cargar la lista de categorías." };
    let list = data;
    // Si la categoría actual (ej. en edición) ya no está activa, la
    // agregamos igual para no perderla de la lista.
    if (value && !list.some((c) => c.id === value)) {
      const current = await obtenerCategoria(supabase, value);
      if (current) list = [...list, current];
    }
    return { data: list, error: null };
  });
  const loading = carga.tipo === "cargando";
  const categorias = useMemo(() => {
    const base = carga.tipo === "listo" ? carga.datos : [];
    const ids = new Set(base.map((c) => c.id));
    return [...base, ...nuevas.filter((c) => !ids.has(c.id))].sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [carga, nuevas]);

  function handleSelect(id: string) {
    if (id === NUEVA_VALUE) {
      setAdding(true);
      return;
    }
    // Elegir una de la lista da el alta cortada por resuelta.
    borrarPendiente(clave.estado.clave);
    clave.renovar();
    setNewName("");
    setError(null);
    onChange(id);
  }

  async function handleAdd() {
    let args = clave.envioAReintentar();
    if (!args) {
      const nombre = newName.trim();
      if (!nombre) return;
      args = { p_nombre: nombre };
    }
    if (!envio.empezar()) return;
    setError(null);

    const { data, error: insertError } = await guardarUnaVez(
      createClient(),
      clave.clave(),
      "crear_categoria_gasto",
      args,
    );
    const resultado = clave.recibir(insertError, args);
    envio.liberar();

    if (resultado === "exito" && data) {
      setNuevas((prev) => [...prev, data]);
      setNewName("");
      setAdding(false);
      onChange(data.id);
      return;
    }
    if (resultado === "corte") {
      reintentar();
      return;
    }
    if (resultado === "ya_guardada") {
      clave.renovar();
      setNewName("");
      setAdding(false);
      setError(YA_CREADA);
      reintentar();
      return;
    }
    setError("No se pudo agregar la categoría.");
  }

  return (
    <div className={className}>
      <label htmlFor="categoria-select" className={CLASE_ETIQUETA}>
        Categoría
      </label>

      {carga.tipo === "error" && !adding ? (
        <div className="mt-1.5">
          <AvisoCarga mensaje={carga.mensaje} onReintentar={reintentar} />
        </div>
      ) : !adding ? (
        <select
          id="categoria-select"
          required
          disabled={loading}
          value={value ?? ""}
          onChange={(event) => handleSelect(event.target.value)}
          className="mt-1.5 min-h-12 w-full border border-[#d0cec8] bg-surface px-3 text-[16px] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60 rounded-xl"
        >
          <option value="" disabled>
            {loading ? "Cargando…" : "Seleccioná una categoría"}
          </option>
          {categorias.map((categoria) => (
            <option key={categoria.id} value={categoria.id}>
              {categoria.nombre}
            </option>
          ))}
          <option value={NUEVA_VALUE}>+ Nueva categoría</option>
        </select>
      ) : (
        <div className="mt-1.5 flex flex-wrap gap-2">
          <input
            autoFocus
            type="text"
            value={newName}
            onChange={(event) => {
              setNewName(event.target.value);
              clave.editar();
            }}
            readOnly={saving}
            onKeyDown={(event) => {
              // Enter agrega la categoría: no manda el formulario de afuera.
              if (event.key !== "Enter") return;
              event.preventDefault();
              void handleAdd();
            }}
            placeholder="Nombre de la categoría"
            className="min-h-12 min-w-[9rem] flex-1 border border-[#d0cec8] bg-surface px-3 text-[16px] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 rounded-xl"
          />
          <BotonAccion
            cargando={saving}
            textoCargando="Guardando…"
            type="button"
            onClick={handleAdd}
            disabled={!clave.reintentar && !newName.trim()}
            className={`${BOTON_PRIMARIO} px-3 disabled:opacity-60`}
          >
            {clave.reintentar ? "Reintentar" : "Agregar"}
          </BotonAccion>
          <button
            type="button"
            onClick={() => {
              // Con un corte sin resolver, lo escrito queda.
              if (clave.cerrar()) {
                setNewName("");
                setError(null);
              }
              setAdding(false);
            }}
            disabled={saving}
            className={`${BOTON_SECUNDARIO} px-3 disabled:opacity-45`}
          >
            Cancelar
          </button>
        </div>
      )}

      {adding ? (
        <div className="mt-1.5">
          <ErrorDeGuardado
            error={error ? { mensaje: error } : null}
            guardado={clave}
            ocupado={saving}
            onCargarOtro={() => {
              clave.cargarOtro(() => setNewName(""));
              setError(null);
            }}
          />
        </div>
      ) : (
        error && (
          <div className="mt-1.5">
            <MensajeError>{error}</MensajeError>
          </div>
        )
      )}
    </div>
  );
}
