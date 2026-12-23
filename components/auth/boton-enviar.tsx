"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

import { BotonAccion } from "@/components/boton-accion";

const DEMORA_MS = 20_000;

/** Se monta mientras se envía: a los 20 s dice que está tardando. No corta ni
 * reenvía. Escribe en el DOM a propósito: cambiar un estado de React adentro
 * del formulario en vuelo apaga `useFormStatus` y el botón se puede volver a
 * tocar. */
function AvisoDemora({ texto }: { texto: string }) {
  const parrafo = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const reloj = setTimeout(() => {
      if (parrafo.current) parrafo.current.textContent = texto;
    }, DEMORA_MS);
    return () => clearTimeout(reloj);
  }, [texto]);
  return <p ref={parrafo} role="status" className="text-[16px] text-text-muted" />;
}

/** Botón principal de un `<form action={serverAction}>` de las pantallas
 * de auth, con loader y deshabilitado mientras se envía (evita doble envío). */
export function BotonEnviar({
  texto,
  textoEnviando,
  avisoDemora,
}: {
  texto: string;
  textoEnviando: string;
  avisoDemora?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <>
      <BotonAccion
        type="submit"
        cargando={pending}
        textoCargando={textoEnviando}
        className="mt-1 flex min-h-[54px] items-center justify-center bg-primary text-[16px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-45"
      >
        {texto}
      </BotonAccion>
      {pending && avisoDemora && <AvisoDemora texto={avisoDemora} />}
    </>
  );
}
