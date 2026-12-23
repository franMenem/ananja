/**
 * Email, contraseña y textos de error del ingreso. Los comparten `/login`
 * (`login-form.tsx`) y la hoja "Entrá de nuevo" (`sesion-vencida.tsx`).
 */
import { MENSAJE_SIN_CONEXION } from "@/components/ui/use-confirmacion";
import { esRespuestaCorte } from "@/lib/con-limite";
import { NEGOCIO } from "@/lib/negocio";

/** Cada causa dice lo suyo: "Incorrectos" solo cuando el servidor lo dijo. */
export function mensajeErrorIngreso(respuesta: { error: { code?: string; status?: number } | object | null }): string {
  const error = respuesta.error as { code?: string; status?: number };
  if (esRespuestaCorte(respuesta) || error.status === 0) return MENSAJE_SIN_CONEXION;
  if (error.status === 429) return "Demasiados intentos. Esperá unos minutos y probá de nuevo.";
  if (error.code === "invalid_credentials") return "Email o contraseña incorrectos.";
  return "No se pudo ingresar. Probá de nuevo en un rato.";
}

export const CLASE_ETIQUETA_INGRESO = "text-[14px] text-text-muted";

function claseCampo(lleno: boolean) {
  return `min-h-11 border-0 border-b bg-transparent text-base text-text ${
    lleno ? "border-primary" : "border-border"
  } focus:border-primary`;
}

type CampoProps = {
  /** `id` del input: distinto si conviven dos en la misma página. */
  id: string;
  value: string;
  onChange: (valor: string) => void;
};

export function CampoEmail({ id, value, onChange }: CampoProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={CLASE_ETIQUETA_INGRESO}>
        Email
      </label>
      <input
        id={id}
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={claseCampo(Boolean(value))}
        placeholder={`equipo@${NEGOCIO.id}.co`}
      />
    </div>
  );
}

export function CampoPassword({ id, value, onChange }: CampoProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={CLASE_ETIQUETA_INGRESO}>
        Contraseña
      </label>
      <input
        id={id}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={claseCampo(Boolean(value))}
        placeholder="••••••••"
      />
    </div>
  );
}
