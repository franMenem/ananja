import Link from "next/link";

import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { MensajeError } from "@/components/ui/campo";
import { MENSAJE_NO_SABEMOS_RECARGA, type LugarCorte } from "@/lib/dominio/corte";

type ErrorConLugar = { mensaje: string; lugar?: LugarCorte };

/**
 * Error de un guardado. Si hay dónde mirar (`lugar`), suma el link para ver si
 * quedó guardado: se abre aparte, así el formulario queda con lo cargado.
 *
 * Con clave contra duplicados se le pasa `guardado` (`useClaveGuardado`): sin
 * error visible muestra el del corte pendiente, conserva el link aunque el
 * visible sea una validación, y ofrece "Cargar otro". Mientras se envía
 * (`ocupado`) no muestra nada del corte.
 */
export function ErrorDeGuardado({
  error,
  guardado,
  ocupado = false,
  onCargarOtro,
}: {
  error: ErrorConLugar | null;
  guardado?: { error: ErrorConLugar | null; ofrecerCargarOtro: boolean };
  ocupado?: boolean;
  onCargarOtro?: () => void;
}) {
  const pendiente = ocupado ? null : (guardado?.error ?? null);
  const mensaje = error?.mensaje ?? pendiente?.mensaje;
  const lugar = error?.lugar ?? pendiente?.lugar;
  const otro = !ocupado && guardado?.ofrecerCargarOtro ? onCargarOtro : undefined;
  if (!mensaje && !otro) return null;
  return (
    <div className="flex flex-col gap-1">
      {mensaje && <MensajeError>{mensaje}</MensajeError>}
      {otro && (
        <button type="button" onClick={otro} className={`${BOTON_SECUNDARIO} min-h-11 self-start px-4`}>
          Cargar otro
        </button>
      )}
      {lugar && (
        <>
          <Link
            prefetch={false}
            href={lugar.href}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-accent underline underline-offset-2"
          >
            Abrir {lugar.nombre}
          </Link>
          <p className="text-[14px] text-text-muted">Si salís de esta pantalla, lo que cargaste se pierde.</p>
        </>
      )}
    </div>
  );
}

/** Server Action que venció: no hay reintento, solo recargar. */
export function AvisoRecargar({ mensaje = MENSAJE_NO_SABEMOS_RECARGA }: { mensaje?: string }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <MensajeError>{mensaje}</MensajeError>
      <button type="button" onClick={() => window.location.reload()} className={`${BOTON_SECUNDARIO} min-h-11 px-4`}>
        Recargar
      </button>
    </div>
  );
}
