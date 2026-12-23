"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import {
  esEmailValido,
  mensajeErrorRecuperacion,
  normalizarEmail,
  resolverUrlSitio,
} from "@/lib/dominio/invitaciones";
import { BotonAccion } from "@/components/boton-accion";
import { MENSAJE_SIN_CONEXION } from "@/components/ui/use-confirmacion";
import { useEnvio } from "@/components/ui/use-envio";
import { conLimite, esRespuestaCorte } from "@/lib/con-limite";
import { NEGOCIO } from "@/lib/negocio";
import { createClient } from "@/lib/supabase/client";

type LoginFormProps = {
  /** Aviso que llega por query (`?aviso=link` desde `/auth/confirm`). */
  aviso: string | null;
};

/** Cada causa dice lo suyo: "Incorrectos" solo cuando el servidor lo dijo. */
function mensajeErrorIngreso(respuesta: { error: { code?: string; status?: number } | object | null }): string {
  const error = respuesta.error as { code?: string; status?: number };
  if (esRespuestaCorte(respuesta) || error.status === 0) return MENSAJE_SIN_CONEXION;
  if (error.status === 429) return "Demasiados intentos. Esperá unos minutos y probá de nuevo.";
  if (error.code === "invalid_credentials") return "Email o contraseña incorrectos.";
  return "No se pudo ingresar. Probá de nuevo en un rato.";
}

const labelClass = "text-[14px] text-text-muted";
const submitClass =
  "mt-1 flex min-h-[54px] items-center justify-center bg-primary text-[16px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-45";

/**
 * Ingreso con email + contraseña, y "¿Olvidaste tu contraseña?" en la
 * misma pantalla: pide el email y manda el link de recuperación
 * (`resetPasswordForEmail`, redirige a `/auth/confirm` → `/cambiar-password`).
 * El mensaje de éxito es siempre el mismo exista o no el email, para no
 * revelar quién tiene cuenta.
 */
export function LoginForm({ aviso }: LoginFormProps) {
  const router = useRouter();
  const [modo, setModo] = useState<"ingresar" | "recuperar">("ingresar");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);
  const envio = useEnvio();
  const loading = envio.ocupado;

  function cambiarModo(nuevo: "ingresar" | "recuperar") {
    setModo(nuevo);
    setError(null);
    setEnviado(false);
  }

  async function handleIngresar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!envio.empezar()) return;
    setError(null);

    const respuesta = await conLimite(createClient().auth.signInWithPassword({ email, password }));

    if (respuesta.error) {
      envio.liberar();
      setError(mensajeErrorIngreso(respuesta));
      return;
    }

    envio.completar();
    router.replace("/");
    router.refresh();
  }

  async function handleRecuperar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const emailNormalizado = normalizarEmail(email);
    if (!esEmailValido(emailNormalizado)) {
      setError("Ese email no es válido. Revisalo.");
      return;
    }

    if (!envio.empezar()) return;
    const sitio = resolverUrlSitio(process.env.NEXT_PUBLIC_SITE_URL, window.location.origin);
    const respuesta = await conLimite(
      createClient().auth.resetPasswordForEmail(emailNormalizado, {
        redirectTo: `${sitio}/auth/confirm?next=/cambiar-password`,
      }),
    );
    envio.liberar();
    const resetError = respuesta.error;

    // Sin conexión no salió ningún mail (supabase-js lo devuelve con estado 0).
    if (esRespuestaCorte(respuesta) || (resetError && "status" in resetError && resetError.status === 0)) {
      setError(MENSAJE_SIN_CONEXION);
      return;
    }

    // Neutro: nunca revela si el email tiene cuenta (ver
    // `mensajeErrorRecuperacion` — el límite por persona se trata como
    // éxito; solo un 429 genérico o un error del servidor muestra algo).
    const mensaje = mensajeErrorRecuperacion(resetError);
    if (mensaje) {
      setError(mensaje);
      return;
    }
    setEnviado(true);
  }

  const avisoTexto =
    aviso === "link" ? "El link venció o ya se usó. Pedí uno nuevo con “¿Olvidaste tu contraseña?”." : null;

  const campoEmail = (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="email" className={labelClass}>
        Email
      </label>
      <input
        id="email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        required
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        className={`min-h-11 border-0 border-b bg-transparent text-base text-text ${
          email ? "border-primary" : "border-border"
        } focus:border-primary`}
        placeholder={`equipo@${NEGOCIO.id}.co`}
      />
    </div>
  );

  if (modo === "recuperar") {
    return (
      <form onSubmit={handleRecuperar} className="flex flex-col gap-5">
        <span className="text-[14px] text-text-muted">Recuperar contraseña</span>

        {enviado ? (
          <p role="status" className="border-l-2 border-mark pl-3 text-[16px] text-text">
            Si ese email tiene una cuenta, te llega un mail con un link para elegir una contraseña nueva.
            Revisá también la carpeta de spam.
          </p>
        ) : (
          <>
            <p className="text-[16px] text-text-muted">
              Escribí tu email y te mandamos un link para elegir una contraseña nueva.
            </p>
            {campoEmail}
            {error && (
              <p role="alert" className="text-[14px] text-accent">
                {error}
              </p>
            )}
            <BotonAccion type="submit" cargando={loading} textoCargando="Enviando…" className={submitClass}>
              Mandarme el link
            </BotonAccion>
          </>
        )}

        <button
          type="button"
          onClick={() => cambiarModo("ingresar")}
          className="flex min-h-11 items-center justify-center text-[14px] text-primary underline-offset-4 hover:underline"
        >
          Volver a ingresar
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleIngresar} className="flex flex-col gap-5">
      <span className="text-[14px] text-text-muted">Cuenta del equipo</span>

      {avisoTexto && (
        <p role="alert" className="border-l-2 border-accent pl-3 text-[16px] text-accent">
          {avisoTexto}
        </p>
      )}

      {campoEmail}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className={labelClass}>
          Contraseña
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={`min-h-11 border-0 border-b bg-transparent text-base text-text ${
            password ? "border-primary" : "border-border"
          } focus:border-primary`}
          placeholder="••••••••"
        />
      </div>

      {error && (
        <p role="alert" className="text-[14px] text-accent">
          {error}
        </p>
      )}

      <BotonAccion type="submit" cargando={loading} textoCargando="Ingresando…" className={submitClass}>
        Ingresar
      </BotonAccion>

      <button
        type="button"
        onClick={() => cambiarModo("recuperar")}
        className="flex min-h-11 items-center justify-center text-[14px] text-primary underline-offset-4 hover:underline"
      >
        ¿Olvidaste tu contraseña?
      </button>
    </form>
  );
}
