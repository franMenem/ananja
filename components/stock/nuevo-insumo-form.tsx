"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import {
  TIPO_INSUMO_LABELS,
  UNIDAD_INSUMO_LABELS,
  type TipoInsumo,
  type UnidadInsumo,
} from "@/lib/dominio/insumos";
import { argsCrearInsumo, crearInsumo } from "@/lib/insumos";
import type { LugarCorte } from "@/lib/dominio/corte";
import type { ArgsUnaVez } from "@/lib/guardar-una-vez";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { MontoInput } from "@/components/monto-input";
import { AccionesForm } from "@/components/ui/acciones-form";
import { Campo, Entrada } from "@/components/ui/campo";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { SeccionForm } from "@/components/ui/seccion-form";
import { Segmentos } from "@/components/ui/segmentos";
import { parseCantidadInput } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";

/** Sin "envase": los envases los pone el proveedor. */
const TIPOS: TipoInsumo[] = ["materia_prima", "etiqueta"];
const UNIDADES: UnidadInsumo[] = ["litro", "kilo", "unidad"];

const EN_INSUMOS: LugarCorte = { nombre: "Insumos", href: "/stock/insumos" };

const ERRORES: Record<string, string> = {
  VENDEDOR_NO_REGISTRADO: "Tu usuario no está vinculado a un vendedor. Pedile al dueño que te dé de alta.",
  NOMBRE_INVALIDO: "Poné un nombre.",
};

function mensajeErrorInsumo(codigo: string | undefined): string {
  return traducirErrorRpc(codigo, ERRORES, "No se pudo guardar el insumo. Probá de nuevo.");
}

/**
 * Formulario de "Nuevo insumo" (`/stock/insumos/nuevo`, spec §
 * Pantallas): nombre, tipo, unidad, umbral mínimo opcional. Llama
 * `crear_insumo`.
 */
export function NuevoInsumoForm() {
  const router = useRouter();

  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState<TipoInsumo>("materia_prima");
  const [unidad, setUnidad] = useState<UnidadInsumo>("unidad");
  const [umbral, setUmbral] = useState("0");
  const [error, setError] = useState<string | null>(null);
  const envio = useEnvio();
  const clave = useClaveGuardado<ArgsUnaVez<"crear_insumo">>();
  const recordarFoco = useDevolverFoco(envio.ocupado);

  /** Los argumentos según los campos; `null` (con el error puesto) si algo está mal. */
  function armar(): ArgsUnaVez<"crear_insumo"> | null {
    if (!nombre.trim()) {
      setError("Poné un nombre.");
      return null;
    }
    const umbralTrim = umbral.trim();
    let umbralNum = 0;
    if (umbralTrim !== "") {
      const umbralParseado = parseCantidadInput(umbralTrim);
      if (umbralParseado === null) {
        setError("Revisá el umbral.");
        return null;
      }
      umbralNum = umbralParseado;
    }
    return argsCrearInsumo({ nombre: nombre.trim(), tipo, unidad, umbralMinimo: umbralNum });
  }

  function vaciarCampos() {
    setNombre("");
    setTipo("materia_prima");
    setUnidad("unidad");
    setUmbral("0");
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const args = clave.envioAReintentar() ?? armar();
    if (!args) return;
    recordarFoco();
    if (!envio.empezar()) return;

    const { error: rpcError } = await crearInsumo(createClient(), clave.clave(), args);
    const resultado = clave.recibir(rpcError, args, EN_INSUMOS);
    if (resultado === "exito") {
      envio.completar();
      router.push("/stock/insumos");
      router.refresh();
      return;
    }
    if (resultado === "error") setError(mensajeErrorInsumo(rpcError!.message));
    envio.liberar();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <CamposBloqueables bloqueado={envio.ocupado}>
      <SeccionForm titulo="¿Qué insumo es?">
        <Campo id="nombre" etiqueta="Nombre">
          <Entrada
            type="text"
            required
            value={nombre}
            onChange={(event) => {
              setNombre(event.target.value);
              clave.editar();
            }}
            placeholder="Ej. Tapa metálica"
          />
        </Campo>

        <Segmentos
          etiqueta="Tipo"
          opciones={TIPOS.map((t) => ({ value: t, label: TIPO_INSUMO_LABELS[t] }))}
          valor={tipo}
          onChange={(valor) => {
            setTipo(valor);
            clave.editar();
          }}
        />

        <Segmentos
          etiqueta="Unidad"
          opciones={UNIDADES.map((u) => ({ value: u, label: UNIDAD_INSUMO_LABELS[u] }))}
          valor={unidad}
          onChange={(valor) => {
            setUnidad(valor);
            clave.editar();
          }}
        />
      </SeccionForm>

      <SeccionForm titulo="¿Cuándo te aviso que queda poco?">
        <MontoInput
          id="umbral"
          tipo="cantidad"
          label="Umbral mínimo (opcional)"
          value={umbral}
          onChange={(valor) => {
            setUmbral(valor);
            // Al salir del campo solo se reescribe el formato: eso no es editar.
            if (parseCantidadInput(valor) !== parseCantidadInput(umbral)) clave.editar();
          }}
          hint="Si queda esta cantidad o menos, aparece como “Queda poco”."
        />
      </SeccionForm>
      </CamposBloqueables>

      <ErrorDeGuardado
        error={error ? { mensaje: error } : null}
        guardado={clave}
        ocupado={envio.ocupado}
        onCargarOtro={() => {
          clave.cargarOtro(vaciarCampos);
          setError(null);
        }}
      />

      <AccionesForm
        etiqueta={clave.reintentar ? "Reintentar" : "Guardar insumo"}
        cargando={envio.ocupado}
        cancelarHref="/stock/insumos"
      />
    </form>
  );
}
