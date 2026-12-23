"use client";

import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useState, useTransition } from "react";

import {
  cancelarCuentaTemporal,
  cancelarInvitacion,
  reenviarInvitacion,
} from "@/app/(app)/revendedores/invitar/actions";
import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { AvisoRecargar } from "@/components/ui/error-de-guardado";
import { useEnvio } from "@/components/ui/use-envio";
import { conLimite, esRespuestaCorte } from "@/lib/con-limite";
import { ETIQUETA_ROL, type InvitacionPendiente, type ResultadoAccion } from "@/lib/dominio/invitaciones";

/**
 * Lista "Pendientes de entrar" de `/revendedores/invitar`: personas
 * invitadas por mail que todavía no eligieron su contraseña, y cuentas con
 * contraseña temporal que nunca se usaron para entrar. A una invitación se
 * le puede reenviar el mail; las dos se pueden cancelar mientras nunca se
 * hayan usado y no tengan movimientos (lo verifica la server action).
 */
export function InvitacionesPendientes({ invitaciones }: { invitaciones: InvitacionPendiente[] }) {
  if (invitaciones.length === 0) {
    return <p className="py-4 text-[16px] text-text-muted">No hay nadie esperando para entrar.</p>;
  }

  return (
    <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-border bg-surface">
      {invitaciones.map((inv) => (
        <FilaInvitacion key={inv.userId} invitacion={inv} />
      ))}
    </ul>
  );
}

function FilaInvitacion({ invitacion }: { invitacion: InvitacionPendiente }) {
  const [resultado, setResultado] = useState<ResultadoAccion | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [errorCancelar, setErrorCancelar] = useState<string | null>(null);
  const [, startReenvio] = useTransition();
  const [, startCancelar] = useTransition();
  const candado = useEnvio();
  // El ocupado sale del candado, no de la transición: Next la deja abierta
  // mientras la acción siga sin responder, aunque ya haya vencido.
  const [enCurso, setEnCurso] = useState<"reenviar" | "cancelar" | null>(null);
  const reenviando = candado.ocupado && enCurso === "reenviar";
  const cancelando = candado.ocupado && enCurso === "cancelar";
  // Server Action sin respuesta: un segundo intento quedaría en cola.
  const [vencio, setVencio] = useState(false);

  const rol = ETIQUETA_ROL[invitacion.rol as keyof typeof ETIQUETA_ROL] ?? "Sin rol";
  const temporal = invitacion.tipo === "temporal";
  const tituloCancelar = temporal
    ? `¿Cancelar la cuenta de ${invitacion.nombre}?`
    : `¿Cancelar la invitación de ${invitacion.nombre}?`;

  function reenviar() {
    if (vencio || !candado.empezar()) return;
    setResultado(null);
    setEnCurso("reenviar");
    startReenvio(async () => {
      const r = await conLimite(reenviarInvitacion(invitacion.userId));
      candado.liberar();
      if (esRespuestaCorte(r)) setVencio(true);
      else setResultado(r);
    });
  }

  function cancelar() {
    if (vencio || !candado.empezar()) return;
    setErrorCancelar(null);
    setEnCurso("cancelar");
    startCancelar(async () => {
      const r = await conLimite(
        temporal ? cancelarCuentaTemporal(invitacion.userId) : cancelarInvitacion(invitacion.userId),
      );
      candado.liberar();
      if (esRespuestaCorte(r)) {
        setVencio(true);
      } else if (r.ok) {
        setConfirmar(false);
      } else {
        setErrorCancelar(r.mensaje);
      }
    });
  }

  return (
    <li className="flex flex-col gap-2 bg-surface-raised p-3.5 md:flex-row md:items-center md:justify-between md:gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2 font-medium text-text">
          <span className="min-w-0 break-words">{invitacion.nombre}</span>
          <span className="shrink-0 border border-border px-1.5 py-px text-[14px] text-text-muted">
            {rol}
          </span>
        </span>
        <span className="text-[16px] break-all text-text-muted">{invitacion.email}</span>
        <span className="text-[14px] text-text-muted">
          {temporal ? (
            <>Cuenta con contraseña temporal sin usar · creada el {invitacion.invitadaEn}</>
          ) : (
            <>
              Invitada por mail el {invitacion.invitadaEn}
              {!invitacion.puedeCancelar && " · abrió el link, falta que elija su contraseña"}
            </>
          )}
        </span>
        {resultado && (
          <span role="status" className={`text-[16px] ${resultado.ok ? "text-text" : "text-accent"}`}>
            {resultado.mensaje}
          </span>
        )}
        {vencio && !confirmar && <AvisoRecargar />}
      </div>

      <div className="flex shrink-0 flex-wrap gap-2">
        {!temporal && (
          <BotonAccion
            cargando={reenviando}
            textoCargando="Enviando…"
            onClick={reenviar}
            disabled={vencio}
            className="flex min-h-11 items-center justify-center border border-primary px-3 text-[14px] font-semibold text-primary disabled:opacity-45 rounded-xl"
          >
            Reenviar
          </BotonAccion>
        )}
        {invitacion.puedeCancelar && (
          <button
            type="button"
            onClick={() => {
              setErrorCancelar(null);
              setConfirmar(true);
            }}
            className={`${BOTON_SECUNDARIO} flex px-3 hover:border-accent hover:text-accent`}
          >
            {temporal ? "Cancelar cuenta" : "Cancelar invitación"}
          </button>
        )}
      </div>

      <BottomSheet open={confirmar} onClose={() => setConfirmar(false)} bloqueada={cancelando} ariaLabel={tituloCancelar} variant="accent">
        <h2 className="font-display text-[24px] leading-[1.25] text-text">{tituloCancelar}</h2>
        <p className="mt-2 text-[16px] text-text-muted">
          {temporal
            ? "Se borra su cuenta y la contraseña temporal deja de funcionar. Si después querés sumarla, la cargás de nuevo."
            : "Se borra su cuenta y el link del mail deja de funcionar. Si después querés sumarla, la invitás de nuevo."}
        </p>

        {errorCancelar && (
          <p role="alert" className="mt-3 text-[16px] text-accent">
            {errorCancelar}
          </p>
        )}
        {vencio && (
          <div className="mt-3">
            <AvisoRecargar />
          </div>
        )}

        <div className="mt-5 flex gap-2">
          <BotonAccion
            cargando={cancelando}
            textoCargando="Cancelando…"
            onClick={cancelar}
            disabled={vencio}
            className="min-h-11 flex-[1.6] bg-accent px-4 text-[16px] font-medium text-primary-foreground disabled:opacity-45"
          >
            Sí, cancelar
          </BotonAccion>
          <button
            type="button"
            onClick={() => !cancelando && setConfirmar(false)}
            disabled={cancelando}
            className={`${BOTON_SECUNDARIO} flex-1 px-4`}
          >
            Volver
          </button>
        </div>
      </BottomSheet>
    </li>
  );
}
