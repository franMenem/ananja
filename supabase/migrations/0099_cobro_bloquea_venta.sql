-- 0099_cobro_bloquea_venta.sql
--
-- `registrar_cobro` bloquea la venta antes de leer la deuda: dos cobros a la
-- vez, o un cobro mientras se edita la venta, ya no pueden cobrar de más.
--
-- `create or replace` con la misma firma: conserva grants y revokes. No toma
-- el candado del depósito. Partió del cuerpo vigente en prod.
-- Vuelta atrás: volver a aplicar el cuerpo anterior.

create or replace function public.registrar_cobro(p_comprobante_id uuid, p_monto_centavos bigint, p_medio_pago medio_pago, p_fecha date, p_nota text DEFAULT NULL::text)
 returns json
 language plpgsql
 security definer
 set search_path = public
as $function$
declare
  v_cobro_id uuid;
  v_deuda_centavos bigint;
begin
  if not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;

  if p_monto_centavos is null or p_monto_centavos <= 0 then
    raise exception 'MONTO_INVALIDO';
  end if;

  -- Cobro contra cobro y contra edición de la venta, de a uno. Si la venta no
  -- existe no bloquea nada y sigue abajo como siempre.
  perform 1 from comprobantes where id = p_comprobante_id for update;

  select deuda_centavos into v_deuda_centavos
  from v_saldo_comprobante where comprobante_id = p_comprobante_id;

  if v_deuda_centavos is null then
    raise exception 'COMPROBANTE_NO_ENCONTRADO';
  end if;

  if p_monto_centavos > v_deuda_centavos then
    raise exception 'COBRO_EXCEDE_DEUDA'
      using detail = json_build_object('deuda', v_deuda_centavos)::text;
  end if;

  insert into cobros (comprobante_id, monto_centavos, medio_pago, fecha, nota)
  values (p_comprobante_id, p_monto_centavos, p_medio_pago, coalesce(p_fecha, current_date), p_nota)
  returning id into v_cobro_id;

  return json_build_object('id', v_cobro_id);
end;
$function$;
