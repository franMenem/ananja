"use client";

import { BotonAccion } from "@/components/boton-accion";
import { IconReceipt } from "@/components/icons";
import { MensajeError } from "@/components/ui/campo";
import { SeccionForm } from "@/components/ui/seccion-form";

type SeccionFotoProps = {
  cameraInputRef: React.RefObject<HTMLInputElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  previewUrl: string | null;
  previewIsPdf: boolean;
  fileName: string | null;
  uploading: boolean;
  uploadError: string | null;
  onFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onRetryUpload: () => void;
};

/** Paso 1 · Foto del comprobante (opcional) — extraído de
 * `components/comprobante-form.tsx`. */
export function SeccionFoto({
  cameraInputRef,
  fileInputRef,
  previewUrl,
  previewIsPdf,
  fileName,
  uploading,
  uploadError,
  onFileChange,
  onRetryUpload,
}: SeccionFotoProps) {
  return (
    <SeccionForm
      titulo="Foto del comprobante"
      descripcion="Es opcional. Si la subís, el monto se completa solo."
    >
      <div className="flex min-h-[150px] flex-col items-center justify-center gap-2.5 overflow-hidden rounded-xl border border-[#d0cec8] bg-surface-raised text-center">
        {previewUrl && !previewIsPdf ? (
          // previewUrl es un blob: URL local del archivo recién elegido
          // (aún no subido a Storage), no una URL remota: next/image no
          // puede optimizarla ni tiene sentido hacerlo para una miniatura
          // efímera del propio dispositivo.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="Vista previa del comprobante"
            className="h-[150px] w-full object-contain"
          />
        ) : previewIsPdf ? (
          <div className="flex flex-col items-center gap-2.5 p-4 text-text-muted">
            <IconReceipt className="h-[30px] w-[30px]" />
            <span className="text-[14px] ">
              {fileName ?? "Archivo PDF"}
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2.5 p-4 text-text-muted">
            <IconReceipt className="h-[30px] w-[30px]" />
            <span className="text-[14px] ">
              Ningún comprobante elegido
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#d0cec8] bg-border">
        <button
          type="button"
          onClick={() => cameraInputRef.current?.click()}
          disabled={uploading}
          className="flex min-h-12 items-center justify-center bg-surface-raised px-2 text-[15px] font-semibold text-primary disabled:opacity-45"
        >
          Sacar foto
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="flex min-h-12 items-center justify-center bg-surface-raised px-2 text-[15px] font-semibold text-primary disabled:opacity-45"
        >
          Subir archivo
        </button>
      </div>

      {/* `capture="environment"` abre la cámara directo — solo en este
          input. El de "Subir archivo" no lo lleva para no forzar la
          cámara en iOS Safari (ver comentario junto a `cameraInputRef`). */}
      <input
        ref={cameraInputRef}
        id="comprobante-foto-camara"
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={onFileChange}
      />
      <input
        ref={fileInputRef}
        id="comprobante-foto-archivo"
        type="file"
        accept="image/*,.pdf,.heic"
        className="hidden"
        onChange={onFileChange}
      />

      {uploading && (
        <p className="text-[14px] text-text-muted">Subiendo comprobante…</p>
      )}
      {uploadError && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <MensajeError>{uploadError}</MensajeError>
          <BotonAccion
            onClick={onRetryUpload}
            cargando={uploading}
            className="min-h-11 shrink-0 rounded-xl border border-[#d0cec8] px-3 text-[15px] font-semibold text-text"
          >
            Reintentar foto
          </BotonAccion>
        </div>
      )}
    </SeccionForm>
  );
}
