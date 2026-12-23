"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useEffect, useRef, useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { IconReceipt } from "@/components/icons";
import { Spinner } from "@/components/spinner";
import { MensajeError } from "@/components/ui/campo";
import { SeccionForm } from "@/components/ui/seccion-form";
import { conLimite } from "@/lib/con-limite";
import { listarFacturasDeGastos } from "@/lib/data/gastos";
import { esCorte, MENSAJE_NO_SABEMOS } from "@/lib/dominio/corte";
import { mensajeErrorFacturaGasto, type FacturaGasto } from "@/lib/dominio/gastos";
import { formatFecha } from "@/lib/fechas";
import { subirFotoCompra, validarFotoCompra } from "@/lib/foto-compra";
import { getSignedUrl, getSignedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/client";

/** Adjuntar el mismo archivo dos veces deja lo mismo: se puede repetir. */
const MENSAJE_CORTE_ADJUNTAR =
  "Se cortó la conexión y no sabemos si quedó guardado. Podés probar de nuevo: no se duplica.";

function isPdfPath(path: string): boolean {
  return path.toLowerCase().endsWith(".pdf");
}

/**
 * Qué está pasando en la sección, en un solo valor (no seis variables sueltas):
 *   ver     la factura (o "Sin factura") y sus botones.
 *   subir   subir un archivo nuevo. `pendingPath`: el archivo YA se subió a
 *           Storage pero la RPC que guarda la referencia falló; se conserva
 *           para reintentar SOLO la RPC, sin volver a subir (eso dejaría un
 *           huérfano en el bucket, ver 0067_comprobante_en_gastos.sql).
 *   elegir  elegir una factura ya subida para otro gasto (si la RPC falla se
 *           elige otra o se cancela: no hay nada que reintentar aparte).
 *   quitar  la hoja de confirmación de "Quitar" abierta sobre la vista `ver`.
 * El error vive DENTRO de la fase que lo produjo y se descarta al salir de
 * ella: cancelar la hoja, volver a `ver` o abrir otra fase lo limpia.
 */
type Estado =
  | { fase: "ver" }
  | { fase: "subir"; guardando: boolean; pendingPath: string | null; error: string | null }
  | { fase: "elegir"; guardando: boolean; error: string | null }
  | { fase: "quitar"; quitando: boolean; error: string | null };

type FacturaGastoSeccionProps = {
  gastoId: string;
  imagenPath: string | null;
  /** Solo UI: la autorización real vive en las RPC
   * (`adjuntar_comprobante_gasto`/`quitar_comprobante_gasto`, ambas
   * `es_admin()`-only — ver `lib/sesion-actual.ts`). */
  isAdmin: boolean;
  /** El gasto ya cambió de factura (o se le quitó) — el caller actualiza
   * su copia local de `gasto.imagen_path`. */
  onCambiada: (imagenPath: string | null) => void;
  /** No se sabe si se quitó: el caller vuelve a leer el gasto. */
  onReleer?: () => void;
};

/**
 * Sección "Factura" del detalle de un gasto (`/gastos/[id]`): ver la
 * factura ya subida (imagen inline o link a PDF, mismo patrón que
 * `/comprobantes/[id]`), subir una nueva/cambiarla, elegir una que ya se
 * subió para OTRO gasto (una misma factura puede cubrir varios — ej.
 * etiquetas grandes frente + retro) o quitarla (sin borrar el archivo:
 * puede estar compartido con otro gasto).
 */
export function FacturaGastoSeccion({
  gastoId,
  imagenPath,
  isAdmin,
  onCambiada,
  onReleer,
}: FacturaGastoSeccionProps) {
  const [estado, setEstado] = useState<Estado>({ fase: "ver" });
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  /** Candado contra el doble toque: el estado no llega a tiempo. */
  const enVuelo = useRef(false);

  useEffect(() => {
    // Sin `imagenPath` no hay nada que firmar — el render ya no usa
    // `signedUrl` en ese caso (muestra "Sin factura"), así que no hace
    // falta limpiarlo acá.
    if (!imagenPath) return;

    let cancelled = false;
    getSignedUrl(imagenPath).then((url) => {
      if (!cancelled) setSignedUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [imagenPath]);

  /** Guarda la referencia (RPC) de un archivo que ya está en Storage. Desde `subir` o `elegir`. */
  async function adjuntar(path: string) {
    if (enVuelo.current) return;
    enVuelo.current = true;
    const desde = estado.fase === "elegir" ? "elegir" : "subir";
    // Conserva la fase (y el `pendingPath` de un reintento) para que el botón gire sin cambiar de pantalla.
    setEstado((e) =>
      e.fase === "elegir" || e.fase === "subir"
        ? { ...e, guardando: true, error: null }
        : { fase: "subir", guardando: true, pendingPath: null, error: null },
    );

    const { error: rpcError } = await conLimite(
      createClient().rpc("adjuntar_comprobante_gasto", { p_gasto_id: gastoId, p_imagen_path: path }),
    );
    enVuelo.current = false;

    if (rpcError) {
      const error = esCorte(rpcError) ? MENSAJE_CORTE_ADJUNTAR : mensajeErrorFacturaGasto(rpcError.message);
      // Desde `subir` el archivo ya está en Storage: se guarda el path para
      // reintentar solo la RPC, no la subida.
      setEstado(
        desde === "subir"
          ? { fase: "subir", guardando: false, pendingPath: path, error }
          : { fase: "elegir", guardando: false, error },
      );
      return;
    }

    setEstado({ fase: "ver" });
    onCambiada(path);
  }

  /** Reintenta guardar la referencia (RPC) de un archivo que ya se subió,
   * sin volver a subirlo. */
  function reintentarAdjuntar() {
    if (estado.fase === "subir" && estado.pendingPath) void adjuntar(estado.pendingPath);
  }

  async function handleQuitar() {
    if (enVuelo.current) return;
    enVuelo.current = true;
    setEstado({ fase: "quitar", quitando: true, error: null });

    const { error: rpcError } = await conLimite(
      createClient().rpc("quitar_comprobante_gasto", { p_gasto_id: gastoId }),
    );
    enVuelo.current = false;

    if (rpcError) {
      const error = esCorte(rpcError) ? MENSAJE_NO_SABEMOS : mensajeErrorFacturaGasto(rpcError.message);
      setEstado({ fase: "quitar", quitando: false, error });
      return;
    }

    setEstado({ fase: "ver" });
    onCambiada(null);
  }

  /** Vuelve a `ver` descartando el error y el path pendiente. */
  function volver() {
    if (estado.fase === "quitar" && estado.error === MENSAJE_NO_SABEMOS) onReleer?.();
    setEstado({ fase: "ver" });
  }

  const guardando = (estado.fase === "subir" || estado.fase === "elegir") && estado.guardando;
  const quitando = estado.fase === "quitar" && estado.quitando;
  // El error de `quitar` se muestra dentro de su hoja, no arriba.
  const errorArriba = estado.fase === "subir" || estado.fase === "elegir" ? estado.error : null;
  const isPdf = imagenPath !== null && isPdfPath(imagenPath);

  return (
    <SeccionForm titulo="Factura" descripcion={isAdmin ? "Una misma factura puede cubrir varios gastos." : undefined}>
      {errorArriba && <MensajeError>{errorArriba}</MensajeError>}

      {estado.fase === "subir" && (
        estado.pendingPath ? (
          <div className="flex flex-col gap-2.5">
            <p className="text-[14px] text-text-muted">
              El archivo ya se subió. Falta guardarlo en el gasto — probá
              de nuevo, no hace falta volver a subirlo.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={volver}
                disabled={guardando}
                className={`${BOTON_SECUNDARIO} flex-1 px-4`}
              >
                Cancelar
              </button>
              <BotonAccion
                cargando={guardando}
                textoCargando="Guardando…"
                type="button"
                onClick={reintentarAdjuntar}
                className={`${BOTON_PRIMARIO} flex-1 px-4`}
              >
                Reintentar
              </BotonAccion>
            </div>
          </div>
        ) : (
          <SubirFacturaGasto onSubida={adjuntar} onCancelar={volver} guardando={guardando} />
        )
      )}

      {estado.fase === "elegir" && (
        <ElegirFacturaGasto onElegida={adjuntar} onCancelar={volver} guardando={guardando} />
      )}

      {(estado.fase === "ver" || estado.fase === "quitar") && (
        <>
          {!imagenPath ? (
            <div className="flex min-h-[100px] items-center justify-center border border-border bg-surface-raised p-4 text-[16px] text-text-muted rounded-2xl">
              Sin factura
            </div>
          ) : isPdf ? (
            <a
              href={signedUrl ?? "#"}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-32 flex-col items-center justify-center gap-2.5 border border-border bg-surface-raised p-6 text-center rounded-2xl"
            >
              <IconReceipt className="h-9 w-9 text-text-muted" />
              <span className="text-[15px] font-semibold text-primary">
                Ver PDF de la factura
              </span>
            </a>
          ) : signedUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={signedUrl}
              alt="Factura"
              className="max-h-[50vh] w-full rounded-xl border border-border object-contain"
            />
          ) : (
            <div className="flex min-h-32 items-center justify-center border border-border bg-surface-raised p-6 text-[16px] text-text-muted rounded-2xl">
              No se pudo cargar la imagen.
            </div>
          )}

          {isAdmin && (
            <div className="flex flex-col gap-2 sm:flex-row">
              {!imagenPath ? (
                <>
                  <button
                    type="button"
                    onClick={() => setEstado({ fase: "subir", guardando: false, pendingPath: null, error: null })}
                    className="min-h-12 flex-1 rounded-xl border border-primary px-4 text-[16px] font-semibold text-primary"
                  >
                    Subir factura
                  </button>
                  <button
                    type="button"
                    onClick={() => setEstado({ fase: "elegir", guardando: false, error: null })}
                    className="min-h-12 flex-1 rounded-xl border border-[#d0cec8] px-4 text-[16px] font-semibold text-text"
                  >
                    Usar una que ya subí
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setEstado({ fase: "subir", guardando: false, pendingPath: null, error: null })}
                    className="min-h-12 flex-1 rounded-xl border border-primary px-4 text-[16px] font-semibold text-primary"
                  >
                    Cambiar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEstado({ fase: "quitar", quitando: false, error: null })}
                    className="min-h-12 flex-1 rounded-xl border border-accent px-4 text-[16px] font-semibold text-accent"
                  >
                    Quitar
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}

      <BottomSheet open={estado.fase === "quitar"} onClose={volver} bloqueada={quitando} ariaLabel="Quitar factura" variant="accent">
        <span className="text-[14px] font-semibold text-accent">
          Quitar factura
        </span>
        <p className="font-display mt-2 text-[22px] leading-[1.3] text-text">
          Se va a quitar la factura de este gasto.
        </p>
        <p className="mt-2 text-[14px] text-text-muted">
          El archivo no se borra: la factura sigue disponible para otros
          gastos que la compartan.
        </p>

        {estado.fase === "quitar" && estado.error && (
          <p role="alert" className="mt-3 text-[14px] text-accent">
            {estado.error}
          </p>
        )}

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={volver}
            disabled={quitando}
            className={`${BOTON_SECUNDARIO} flex-1 px-4`}
          >
            Cancelar
          </button>
          <BotonAccion
            cargando={quitando}
            textoCargando="Quitando…"
            type="button"
            onClick={handleQuitar}
            className="min-h-12 flex-1 bg-accent px-4 text-[16px] font-medium text-primary-foreground disabled:opacity-45"
          >
            Quitar
          </BotonAccion>
        </div>
      </BottomSheet>
    </SeccionForm>
  );
}

type SubirFacturaGastoProps = {
  onSubida: (path: string) => void;
  onCancelar: () => void;
  /** La subida ya terminó y está guardando la referencia vía RPC. */
  guardando: boolean;
};

/**
 * Elegir y subir un archivo nuevo — dos inputs separados (cámara / archivo)
 * por el mismo motivo que `components/comprobante-form/seccion-foto.tsx`:
 * `capture="environment"` en un único input fuerza la cámara en iOS Safari
 * y no deja elegir de la fototeca ni de Archivos.
 */
function SubirFacturaGasto({ onSubida, onCancelar, guardando }: SubirFacturaGastoProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const currentFileRef = useRef<File | null>(null);

  const [fileName, setFileName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function subir(file: File) {
    setUploading(true);
    // El error anterior queda a la vista mientras se reintenta: así el
    // botón "Reintentar" sigue en pantalla mostrando su loader.
    try {
      const path = await subirFotoCompra(file);
      setUploading(false);
      setUploadError(null);
      onSubida(path);
    } catch (err) {
      setUploading(false);
      setUploadError(
        err instanceof Error ? err.message : "No se pudo subir la foto. Probá de nuevo.",
      );
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const validationError = validarFotoCompra(file);
    if (validationError) {
      setUploadError(validationError);
      return;
    }

    currentFileRef.current = file;
    setFileName(file.name);
    void subir(file);
  }

  function handleRetry() {
    if (currentFileRef.current) void subir(currentFileRef.current);
  }

  const disabled = uploading || guardando;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border">
        <button
          type="button"
          onClick={() => cameraInputRef.current?.click()}
          disabled={disabled}
          className="flex min-h-12 items-center justify-center bg-surface-raised px-2 text-[15px] font-semibold text-primary disabled:opacity-45"
        >
          Sacar foto
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled}
          className="flex min-h-12 items-center justify-center bg-surface-raised px-2 text-[15px] font-semibold text-primary disabled:opacity-45"
        >
          Subir archivo
        </button>
      </div>

      {/* `capture="environment"` abre la cámara directo — solo en este
          input, para no forzarla en iOS Safari en el de "Subir archivo". */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/heic,image/jpeg,image/png,image/webp,application/pdf,.heic,.pdf"
        className="hidden"
        onChange={handleFileChange}
      />

      {fileName && <p className="text-[14px] text-text-muted">{fileName}</p>}
      {uploading && <p className="text-[14px] text-text-muted">Subiendo factura…</p>}
      {!uploading && guardando && <p className="text-[14px] text-text-muted">Guardando…</p>}

      {uploadError && (
        <div className="flex items-center justify-between gap-2">
          <p role="alert" className="text-[14px] text-accent">
            {uploadError}
          </p>
          <BotonAccion
            onClick={handleRetry}
            cargando={uploading}
            className="min-h-12 shrink-0 rounded-xl border border-[#d0cec8] px-3 text-[15px] font-semibold text-text"
          >
            Reintentar
          </BotonAccion>
        </div>
      )}

      <button
        type="button"
        onClick={onCancelar}
        disabled={disabled}
        className={`${BOTON_SECUNDARIO} px-4`}
      >
        Cancelar
      </button>
    </div>
  );
}

type ElegirFacturaGastoProps = {
  onElegida: (path: string) => void;
  onCancelar: () => void;
  guardando: boolean;
};

/**
 * Lista de facturas ya subidas (`listarFacturasDeGastos`), para reusar la
 * misma en más de un gasto sin volver a subir el archivo. No excluye la
 * factura actual del gasto (si ya tenía una, elegirla de nuevo no rompe
 * nada) y viene ordenada por fecha desc.
 */
function ElegirFacturaGasto({ onElegida, onCancelar, guardando }: ElegirFacturaGastoProps) {
  const [facturas, setFacturas] = useState<FacturaGasto[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [seleccionada, setSeleccionada] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);

      const supabase = createClient();
      const { data, error: fetchError } = await listarFacturasDeGastos(supabase);
      if (cancelled) return;

      if (fetchError) {
        setError(fetchError);
        setLoading(false);
        return;
      }

      setFacturas(data);
      setLoading(false);

      // Miniaturas en un solo batch (`getSignedUrls`) en vez de una signed
      // URL por factura.
      const paths = data.filter((f) => !isPdfPath(f.imagenPath)).map((f) => f.imagenPath);
      const urls = await getSignedUrls(paths);
      if (!cancelled) setThumbs(urls);
    }

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  function elegir(path: string) {
    setSeleccionada(path);
    onElegida(path);
  }

  return (
    <div className="flex flex-col gap-2.5">
      {loading ? (
        <p className="py-4 text-[16px] text-text-muted">Cargando…</p>
      ) : error ? (
        <p role="alert" className="text-[16px] text-accent">
          {error}
        </p>
      ) : facturas.length === 0 ? (
        <p className="py-4 text-[16px] text-text-muted">
          Todavía no subiste ninguna factura para otro gasto.
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-border bg-surface">
          {facturas.map((factura) => (
            <button
              key={factura.imagenPath}
              type="button"
              onClick={() => elegir(factura.imagenPath)}
              disabled={guardando}
              className="flex items-center gap-3 bg-surface px-3 py-2.5 text-left disabled:opacity-45"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden border border-border bg-surface-raised text-text-muted">
                {thumbs[factura.imagenPath] && !isPdfPath(factura.imagenPath) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbs[factura.imagenPath] ?? undefined}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <IconReceipt className="h-5 w-5" />
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[16px] text-text">
                  {factura.categoriaNombre ?? "Sin categoría"}
                </span>
                <span className="truncate text-[14px] text-text-muted">
                  {formatFecha(factura.fecha)} · usada en {factura.cantidadGastos} gasto
                  {factura.cantidadGastos === 1 ? "" : "s"}
                  {factura.nota ? ` · ${factura.nota}` : ""}
                </span>
              </span>
              {guardando && seleccionada === factura.imagenPath && <Spinner />}
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={onCancelar}
        disabled={guardando}
        className={`${BOTON_SECUNDARIO} px-4`}
      >
        Cancelar
      </button>
    </div>
  );
}
