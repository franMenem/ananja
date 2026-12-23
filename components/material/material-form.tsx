"use client";

import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormHeaderDesktop } from "@/components/app/form-header-desktop";
import { BotonAccion } from "@/components/boton-accion";
import { AccionesForm } from "@/components/ui/acciones-form";
import { AreaTexto, Campo, Entrada } from "@/components/ui/campo";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { SeccionForm } from "@/components/ui/seccion-form";
import { BottomSheet } from "@/components/bottom-sheet";
import { SetFormHeader } from "@/components/page-header-context";
import { TextoMaterial } from "@/components/texto-material";
import type { Material } from "@/lib/data/material";
import { conLimite } from "@/lib/con-limite";
import { esCorte, lanzarSiEsCorte, MENSAJE_CORTE_REPETIBLE, type LugarCorte } from "@/lib/dominio/corte";
import type { ArgsUnaVez } from "@/lib/guardar-una-vez";
import { actualizarMaterial, argsCrearMaterial, crearMaterial, eliminarMaterial } from "@/lib/material";
import { createClient } from "@/lib/supabase/client";
import { useConfirmacion } from "@/components/ui/use-confirmacion";
import { useEnvio } from "@/components/ui/use-envio";

const EN_MATERIAL: LugarCorte = { nombre: "Material", href: "/material" };
const ERROR_GUARDAR = "No se pudo guardar el material.";

type MaterialFormProps = {
  /** `null`/`undefined` = modo alta (`/material/nuevo`). Con un material,
   * modo edición (`/material/[id]`) — habilita "Eliminar" y usa `update`
   * en vez de `insert`. */
  material?: Material | null;
  /** Próximo `orden` a asignar en modo alta (cantidad de piezas
   * existentes) — irrelevante en modo edición. */
  siguienteOrden?: number;
};

/**
 * Formulario compartido de alta/edición de "Material de venta"
 *: título, cuerpo (con ayuda de formato y vista previa en
 * vivo con `TextoMaterial`), toggle Publicado, y — solo en edición —
 * "Eliminar" con confirmación en `BottomSheet`. Sin RPC: `insert`/`update`/
 * `delete` directos (`lib/material.ts`), cerrados por RLS.
 *
 * `SetFormHeader` registra el título de la cabecera móvil; `FormHeaderDesktop`
 * (`components/app/form-header-desktop.tsx`) lee esa misma fuente para
 * escritorio, donde esa cabecera no se muestra (mismo patrón que
 * `components/stock/lote-form.tsx`).
 */
export function MaterialForm({ material = null, siguienteOrden = 0 }: MaterialFormProps) {
  const router = useRouter();
  const esEdicion = material !== null;
  const tituloPantalla = esEdicion ? material.titulo : "Agregar material";

  const [titulo, setTitulo] = useState(material?.titulo ?? "");
  const [cuerpo, setCuerpo] = useState(material?.cuerpo ?? "");
  const [publicado, setPublicado] = useState(material?.publicado ?? false);
  const envio = useEnvio();
  const saving = envio.ocupado;
  const [error, setError] = useState<string | null>(null);
  // Borrado: hoja de confirmación con candado síncrono y botón ocupado hasta
  // que la navegación desmonte la pantalla (no hay hueco para un 2º toque).
  const borrado = useConfirmacion();

  const clave = useClaveGuardado<ArgsUnaVez<"crear_material">>();
  const recordarFoco = useDevolverFoco(saving);

  /** Los campos listos para mandar; `null` (con el error puesto) sin título. */
  function armar() {
    if (titulo.trim() === "") {
      setError("Poné un título.");
      return null;
    }
    return { titulo: titulo.trim(), cuerpo, publicado };
  }

  function vaciarCampos() {
    setTitulo("");
    setCuerpo("");
    setPublicado(false);
  }

  function volver() {
    envio.completar();
    router.push("/material");
    router.refresh();
  }

  async function crear() {
    let args = clave.envioAReintentar();
    if (!args) {
      const datos = armar();
      if (!datos) return;
      args = argsCrearMaterial({ ...datos, orden: siguienteOrden });
    }
    recordarFoco();
    if (!envio.empezar()) return;

    const { error: dbError } = await crearMaterial(createClient(), clave.clave(), args);
    const resultado = clave.recibir(dbError, args, EN_MATERIAL);
    if (resultado === "exito") return volver();
    if (resultado === "error") {
      console.error("MaterialForm.crear", dbError);
      setError(ERROR_GUARDAR);
    }
    envio.liberar();
  }

  async function editar(id: string) {
    const datos = armar();
    if (!datos) return;
    recordarFoco();
    if (!envio.empezar()) return;

    const { error: dbError } = await conLimite(actualizarMaterial(createClient(), id, datos));
    if (dbError) {
      console.error("MaterialForm.editar", dbError);
      setError(esCorte(dbError) ? MENSAJE_CORTE_REPETIBLE : ERROR_GUARDAR);
      envio.liberar();
      return;
    }
    volver();
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    await (material ? editar(material.id) : crear());
  }

  function handleEliminar() {
    if (!material) return;
    const id = material.id;
    void borrado.confirmar(
      async () => {
        const { error: dbError } = await eliminarMaterial(createClient(), id);
        lanzarSiEsCorte(dbError);
        if (dbError) {
          console.error("MaterialForm.handleEliminar", dbError);
          return "No se pudo eliminar.";
        }
        return null;
      },
      {
        seguirOcupada: true,
        alExito: () => {
          router.push("/material");
          router.refresh();
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-5 pb-8">
      <SetFormHeader
        title={tituloPantalla}
        backHref="/material"
        backLabel="Volver a material"
      />
      <FormHeaderDesktop />

      <p className="-mt-2 text-[15px] text-text-muted">
        {esEdicion ? "¿Qué querés cambiar de este material?" : "¿Qué querés que lean las revendedoras?"}
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <CamposBloqueables bloqueado={saving}>
        <SeccionForm titulo="El mensaje">
          <Campo id="titulo" etiqueta="Título">
            <Entrada type="text" required value={titulo} onChange={(event) => {
                setTitulo(event.target.value);
                clave.editar();
              }} />
          </Campo>

          <Campo
            id="cuerpo"
            etiqueta="Cuerpo"
            ayuda={
              <>
                Línea en blanco separa párrafos · <code>#&nbsp;</code> subtítulo ·{" "}
                <code>-&nbsp;</code> lista
              </>
            }
          >
            <AreaTexto value={cuerpo} onChange={(event) => {
                setCuerpo(event.target.value);
                clave.editar();
              }} rows={12} />
          </Campo>
        </SeccionForm>

        <SeccionForm titulo="Así se va a ver">
          <div className="rounded-xl border border-border bg-background px-4 py-3">
            {cuerpo.trim() === "" ? (
              <p className="text-[16px] text-text-muted">
                La vista previa aparece acá a medida que escribís.
              </p>
            ) : (
              <TextoMaterial cuerpo={cuerpo} />
            )}
          </div>
        </SeccionForm>

        <SeccionForm titulo="¿Lo ven las revendedoras?">
          <label className="flex min-h-11 items-center gap-3 text-[16px] text-text">
            <input
              type="checkbox"
              checked={publicado}
              onChange={(event) => {
                setPublicado(event.target.checked);
                clave.editar();
              }}
              className="h-5 w-5 shrink-0 accent-[var(--color-primary)]"
            />
            Publicado
          </label>
          <p className="-mt-2 text-[14px] leading-snug text-text-muted">
            Sin publicar queda guardado, pero ninguna revendedora lo ve.
          </p>
        </SeccionForm>
        </CamposBloqueables>

        <ErrorDeGuardado
          error={error ? { mensaje: error } : null}
          guardado={clave}
          ocupado={saving}
          onCargarOtro={() => {
            clave.cargarOtro(vaciarCampos);
            setError(null);
          }}
        />

        <AccionesForm
          etiqueta={clave.reintentar ? "Reintentar" : "Guardar material"}
          cargando={saving}
          cancelarHref="/material"
          fija
        />

        {esEdicion && (
          <button
            type="button"
            onClick={borrado.abrir}
            className="min-h-12 self-center px-4 text-[15px] font-semibold text-accent"
          >
            Eliminar este material
          </button>
        )}
      </form>

      {esEdicion && (
        <BottomSheet
          open={borrado.abierta}
          ariaLabel="Borrar este material"
          variant="accent"
          onClose={borrado.cancelar}
        >
          <h2 className="font-display text-[24px] text-text">¿Borrar este material?</h2>
          <p className="mt-2 text-[16px] text-text-muted">No se puede deshacer.</p>
          {borrado.error && (
            <p role="alert" className="mt-3 text-[16px] text-accent">
              {borrado.error}
            </p>
          )}
          <div className="mt-5 flex gap-2">
            <BotonAccion
              cargando={borrado.ocupada}
              textoCargando="Borrando…"
              type="button"
              onClick={handleEliminar}
              className="min-h-11 flex-[1.6] bg-accent px-4 text-[16px] font-medium text-primary-foreground disabled:opacity-45"
            >
              Sí, borrar
            </BotonAccion>
            <button
              type="button"
              onClick={borrado.cancelar}
              disabled={borrado.ocupada}
              className={`${BOTON_SECUNDARIO} flex-1 px-4`}
            >
              Cancelar
            </button>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
