"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { MedioPagoChips } from "@/components/medio-pago-chips";
import { MontoInput } from "@/components/monto-input";
import { SetFormHeader } from "@/components/page-header-context";
import { AccionesForm } from "@/components/ui/acciones-form";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import {
  AreaTexto,
  CLASE_CAJA_MONTO,
  CLASE_INPUT_MONTO_GRANDE,
  Campo,
  Entrada,
} from "@/components/ui/campo";
import { MasDatos, SeccionForm } from "@/components/ui/seccion-form";
import { conLimite } from "@/lib/con-limite";
import { esCorte, mensajeCorte, type LugarCorte } from "@/lib/dominio/corte";
import { mensajeErrorVentaPropia } from "@/lib/dominio/venta-directa";
import { hoyISO } from "@/lib/fechas";
import { formatMontoDisplay, parseMontoInput } from "@/lib/money";
import { envase } from "@/lib/negocio";
import { editarVentaRevendedor } from "@/lib/revendedores";
import { createClient } from "@/lib/supabase/client";
import type { Enums } from "@/lib/types";
import { useEnvio } from "@/components/ui/use-envio";

type MedioPago = Enums<"medio_pago">;

/**
 * "Editar venta" (`/mi/ventas/[id]/editar`) — medio de pago, precio por
 * unidad, fecha y nota de una venta ya cargada (`editar_venta_revendedor`,
 * 0077). El producto y la cantidad se muestran pero no se editan: cambiarlos
 * mueve el stock, para eso se borra la venta y se vuelve a cargar.
 */
export function EditarVentaForm({
  ventaId,
  grupoId,
  producto,
  cantidad,
  medioPago: medioInicial,
  precioVentaCentavos,
  fecha: fechaInicial,
  nota: notaInicial,
  volverHref = `/mi/ventas/${ventaId}`,
  volverLabel = "Volver a la venta",
}: {
  ventaId: string;
  grupoId: string;
  producto: string;
  cantidad: number;
  medioPago: MedioPago | null;
  precioVentaCentavos: number | null;
  fecha: string;
  nota: string | null;
  /** Adónde vuelve al guardar o cancelar. Por defecto, el detalle de la venta en `/mi`;
   * la pantalla de admin lo manda a la ficha de la revendedora. */
  volverHref?: string;
  volverLabel?: string;
}) {
  const router = useRouter();
  const [medioPago, setMedioPago] = useState<MedioPago | null>(medioInicial);
  const [precio, setPrecio] = useState(
    precioVentaCentavos !== null && precioVentaCentavos > 0 ? formatMontoDisplay(precioVentaCentavos) : "",
  );
  const [fecha, setFecha] = useState(fechaInicial);
  const [nota, setNota] = useState(notaInicial ?? "");
  const envio = useEnvio();
  const saving = envio.ocupado;
  const [error, setError] = useState<{ mensaje: string; lugar?: LugarCorte } | null>(null);
  const recordarFoco = useDevolverFoco(saving);
  const lugar: LugarCorte = {
    nombre: volverHref.startsWith("/revendedores") ? "la ficha" : "la venta",
    href: volverHref,
  };

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const centavos = parseMontoInput(precio);
    // Una venta sin precio (la cargó un admin) puede seguir sin precio; una
    // con precio no puede perderlo.
    const sinPrecioOk = precioVentaCentavos === null && precio.trim() === "";
    if (!sinPrecioOk && (centavos === null || centavos <= 0)) {
      setError({ mensaje: "Ingresá a cuánto la vendiste." });
      return;
    }
    if (!medioPago) {
      setError({ mensaje: "Elegí un medio de pago." });
      return;
    }

    recordarFoco();
    if (!envio.empezar()) return;
    // Sin clave contra duplicados: repetir reemplaza, no duplica.
    const { error: rpcError } = await conLimite(
      editarVentaRevendedor(createClient(), {
        grupoId,
        medioPago,
        precioVentaCentavos: sinPrecioOk ? null : centavos,
        fecha,
        nota: nota.trim() || null,
      }),
    );

    if (rpcError) {
      setError(
        esCorte(rpcError)
          ? { mensaje: mensajeCorte(lugar), lugar }
          : { mensaje: mensajeErrorVentaPropia(rpcError.message, rpcError.details) },
      );
      envio.liberar();
      return;
    }

    envio.completar();
    router.push(volverHref);
    router.refresh();
  }

  return (
    <>
      <SetFormHeader title="Editar venta" backHref={volverHref} backLabel={volverLabel} />

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <CamposBloqueables bloqueado={saving}>
        <SeccionForm titulo="¿Cómo fue la venta?">
          <p className="text-[16px] text-text">
            <span className="font-semibold tabular-nums">{cantidad}</span> × {producto}
          </p>

          <MontoInput
            id="precio-venta"
            label={`¿A cuánto la vendiste? (por ${envase(1)})`}
            value={precio}
            onChange={setPrecio}
            required={precioVentaCentavos !== null}
            placeholder="$ 0,00"
            simbolo={null}
            cajaClassName={CLASE_CAJA_MONTO}
            inputClassName={CLASE_INPUT_MONTO_GRANDE}
          />
        </SeccionForm>

        <SeccionForm titulo="¿Cómo te pagaron?">
          <MedioPagoChips value={medioPago} onChange={setMedioPago} ocultarRotulo />
        </SeccionForm>

        <MasDatos abierto={nota.trim() !== "" || fecha !== fechaInicial}>
          <Campo id="fecha" etiqueta="Fecha de la venta">
            <Entrada
              type="date"
              required
              max={hoyISO()}
              value={fecha}
              onChange={(event) => setFecha(event.target.value)}
              className="tabular-nums"
            />
          </Campo>
          <Campo id="nota" etiqueta="Nota" opcional>
            <AreaTexto value={nota} onChange={(event) => setNota(event.target.value)} rows={2} />
          </Campo>
        </MasDatos>
        </CamposBloqueables>

        <ErrorDeGuardado error={error} />

        <AccionesForm
          etiqueta="Guardar cambios"
          cargando={saving}
          cancelarHref={volverHref}
          nota="Para cambiar la cantidad, borrá la venta y cargala de nuevo."
        />
      </form>
    </>
  );
}
