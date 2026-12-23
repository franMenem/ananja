"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { AccionesForm } from "@/components/ui/acciones-form";
import { AreaTexto, Campo, Entrada } from "@/components/ui/campo";
import { MasDatos, SeccionForm } from "@/components/ui/seccion-form";
import { conLimite } from "@/lib/con-limite";
import { esCorte, MENSAJE_CORTE_REPETIBLE, type LugarCorte } from "@/lib/dominio/corte";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { createClient } from "@/lib/supabase/client";

export type ClienteFormInitial = {
  nombre: string;
  telefono: string | null;
  direccion: string | null;
  email: string | null;
  nota: string | null;
};

const EN_CLIENTES: LugarCorte = { nombre: "Clientes", href: "/clientes" };
const ERROR_GUARDAR = "No se pudo guardar. Probá de nuevo.";

type ClienteFormProps = {
  mode: "crear" | "editar";
  clienteId?: string;
  initial?: ClienteFormInitial;
};

/**
 * Ficha de cliente (US7). Único campo obligatorio: nombre (persona o
 * empresa) — decisión del dueño. El resto (teléfono, dirección, email,
 * nota) es opcional y se puede completar en cualquier momento.
 */
export function ClienteForm({ mode, clienteId, initial }: ClienteFormProps) {
  const router = useRouter();

  const [nombre, setNombre] = useState(initial?.nombre ?? "");
  const [telefono, setTelefono] = useState(initial?.telefono ?? "");
  const [direccion, setDireccion] = useState(initial?.direccion ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [nota, setNota] = useState(initial?.nota ?? "");

  const envio = useEnvio();
  const [formError, setFormError] = useState<string | null>(null);
  const clave = useClaveGuardado<ArgsUnaVez<"crear_cliente">>();
  const recordarFoco = useDevolverFoco(envio.ocupado);

  /** Los argumentos según los campos; `null` (con el error puesto) si falta el nombre. */
  function armar(): ArgsUnaVez<"crear_cliente"> | null {
    const nombreTrim = nombre.trim();
    if (!nombreTrim) {
      setFormError("Ingresá el nombre o la empresa del cliente.");
      return null;
    }
    return {
      p_nombre: nombreTrim,
      p_telefono: telefono.trim() || undefined,
      p_direccion: direccion.trim() || undefined,
      p_email: email.trim() || undefined,
      p_nota: nota.trim() || undefined,
    };
  }

  /** Cambio hecho por la persona: tras un corte, se vuelve a armar el pedido. */
  function tocar(set: (valor: string) => void) {
    return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      set(event.target.value);
      clave.editar();
    };
  }

  function vaciarCampos() {
    setNombre("");
    setTelefono("");
    setDireccion("");
    setEmail("");
    setNota("");
  }

  async function crear() {
    const args = clave.envioAReintentar() ?? armar();
    if (!args) return;
    recordarFoco();
    if (!envio.empezar()) return;

    const { data, error } = await guardarUnaVez(createClient(), clave.clave(), "crear_cliente", args);
    const resultado = clave.recibir(error, args, EN_CLIENTES);
    if (resultado === "exito" && data) {
      envio.completar();
      router.push(`/clientes/${data.id}`);
      router.refresh();
      return;
    }
    // El corte y "ya guardada" los explica `clave`.
    if (resultado === "error" || resultado === "exito") setFormError(ERROR_GUARDAR);
    envio.liberar();
  }

  async function editar() {
    const args = armar();
    if (!args) return;
    recordarFoco();
    if (!envio.empezar()) return;

    const { data, error } = await conLimite(
      createClient().rpc("editar_cliente", { p_cliente_id: clienteId!, ...args }),
    );
    if (error || !data) {
      envio.liberar();
      setFormError(error && esCorte(error) ? MENSAJE_CORTE_REPETIBLE : ERROR_GUARDAR);
      return;
    }
    envio.completar();
    router.push(`/clientes/${clienteId}`);
    router.refresh();
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    await (mode === "crear" ? crear() : editar());
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5 pb-8">
      <CamposBloqueables bloqueado={envio.ocupado}>
      <SeccionForm titulo="¿Quién es?">
        <Campo id="cliente-nombre" etiqueta="Nombre o empresa">
          <Entrada
            type="text"
            required
            value={nombre}
            onChange={tocar(setNombre)}
            placeholder="Ej: Almacén San José"
          />
        </Campo>

        <Campo id="cliente-telefono" etiqueta="Teléfono" opcional>
          <Entrada
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={telefono}
            onChange={tocar(setTelefono)}
          />
        </Campo>
      </SeccionForm>

      <MasDatos abierto={direccion.trim() !== "" || email.trim() !== "" || nota.trim() !== ""}>
        <Campo id="cliente-direccion" etiqueta="Dirección" opcional>
          <Entrada
            type="text"
            autoComplete="street-address"
            value={direccion}
            onChange={tocar(setDireccion)}
          />
        </Campo>

        <Campo id="cliente-email" etiqueta="Email" opcional>
          <Entrada
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={tocar(setEmail)}
          />
        </Campo>

        <Campo id="cliente-nota" etiqueta="Nota" opcional>
          <AreaTexto value={nota} onChange={tocar(setNota)} rows={3} />
        </Campo>
      </MasDatos>
      </CamposBloqueables>

      <ErrorDeGuardado
        error={formError ? { mensaje: formError } : null}
        guardado={clave}
        ocupado={envio.ocupado}
        onCargarOtro={() => {
          clave.cargarOtro(vaciarCampos);
          setFormError(null);
        }}
      />

      <AccionesForm
        etiqueta={clave.reintentar ? "Reintentar" : "Guardar cliente"}
        cargando={envio.ocupado}
        cancelarHref={mode === "editar" && clienteId ? `/clientes/${clienteId}` : "/clientes"}
      />
    </form>
  );
}
