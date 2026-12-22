-- La salida manual cortaba en el primer pedido que no alcanzaba: el aviso
-- nombraba uno solo y "Guardar igual" habilitaba todos. Ahora el detalle de
-- STOCK_LOTE_INSUFICIENTE suma `faltantes: [{lote_id, disponible}]`, en el
-- orden de las filas. El resto del detalle no cambia.
--
-- Cuerpo tomado de la 0098; lo demás queda igual. Misma firma y permisos.

create or replace function public.registrar_egreso_manual(p_producto_id uuid, p_motivo text, p_filas jsonb, p_nota text DEFAULT NULL::text, p_permitir_negativo boolean DEFAULT true)
 returns json
 language plpgsql
 security definer
 set search_path = public
as $function$
declare
  v_vendedor_id uuid;
  v_nota text;
  v_fila jsonb;
  v_cantidad numeric;
  v_lote_id uuid;
  v_ids uuid[] := '{}';
  v_id uuid;
  v_total bigint := 0;
  v_stock int;
  v_nombre text;
  v_pedido record;
  v_quedan int;
  v_faltantes jsonb := '[]';
begin
  if not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;

  select id into v_vendedor_id from public.vendedores where user_id = auth.uid();
  if v_vendedor_id is null then
    raise exception 'VENDEDOR_NO_REGISTRADO';
  end if;

  if p_motivo is null or p_motivo not in ('venta', 'degustacion', 'rotura', 'regalo', 'otro') then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  if not exists (select 1 from public.productos where id = p_producto_id) then
    raise exception 'PRODUCTO_NO_ENCONTRADO';
  end if;

  if p_filas is null
     or jsonb_typeof(p_filas) <> 'array'
     or jsonb_array_length(p_filas) = 0
     or jsonb_array_length(p_filas) > 50 then
    raise exception 'FILAS_INVALIDAS';
  end if;

  v_nota := nullif(btrim(coalesce(p_nota, '')), '');

  for v_fila in select * from jsonb_array_elements(p_filas) loop
    if jsonb_typeof(v_fila) <> 'object'
       or jsonb_typeof(v_fila -> 'cantidad') <> 'number' then
      raise exception 'FILAS_INVALIDAS';
    end if;

    v_cantidad := (v_fila ->> 'cantidad')::numeric;
    if v_cantidad <> trunc(v_cantidad) or v_cantidad <= 0 or v_cantidad > 1000000 then
      raise exception 'CANTIDAD_INVALIDA';
    end if;

    v_lote_id := null;
    if coalesce(jsonb_typeof(v_fila -> 'lote_id'), 'null') <> 'null' then
      if jsonb_typeof(v_fila -> 'lote_id') <> 'string' then
        raise exception 'FILAS_INVALIDAS';
      end if;
      begin
        v_lote_id := (v_fila ->> 'lote_id')::uuid;
      exception when invalid_text_representation then
        raise exception 'FILAS_INVALIDAS';
      end;
      if not exists (select 1 from public.lotes_produccion where id = v_lote_id) then
        raise exception 'LOTE_NO_ENCONTRADO';
      end if;
    end if;

    v_total := v_total + v_cantidad::integer;
  end loop;

  perform pg_advisory_xact_lock(hashtext('ananja:deposito'));

  -- Sin permiso para negativo (null cuenta como false): primero el total del
  -- producto, después cada pedido, todo leído antes de insertar.
  if not coalesce(p_permitir_negativo, false) then
    select s.stock, s.nombre into v_stock, v_nombre
    from public.v_stock_actual s where s.producto_id = p_producto_id;

    if coalesce(v_stock, 0) < v_total then
      raise exception 'STOCK_INSUFICIENTE'
        using detail = json_build_object(
          'producto', v_nombre,
          'producto_id', p_producto_id,
          'disponible', coalesce(v_stock, 0)
        )::text;
    end if;

    for v_pedido in
      select (f.fila ->> 'lote_id')::uuid as lote_id, sum((f.fila ->> 'cantidad')::numeric) as cantidad
      from jsonb_array_elements(p_filas) with ordinality as f(fila, orden)
      where f.fila ->> 'lote_id' is not null
      group by 1
      order by min(f.orden)
    loop
      -- Sin fila (el pedido no tiene ese tamaño) no queda nada.
      v_quedan := coalesce((
        select s.quedan from public.v_stock_por_lote s
        where s.lote_id = v_pedido.lote_id and s.producto_id = p_producto_id
      ), 0);

      if v_quedan < v_pedido.cantidad then
        v_faltantes := v_faltantes
          || jsonb_build_object('lote_id', v_pedido.lote_id, 'disponible', v_quedan);
      end if;
    end loop;

    -- Se informan juntos todos los pedidos que no alcanzan; `lote_id` y
    -- `disponible` sueltos siguen siendo los del primero.
    if jsonb_array_length(v_faltantes) > 0 then
      raise exception 'STOCK_LOTE_INSUFICIENTE'
        using detail = json_build_object(
          'lote_id', v_faltantes -> 0 -> 'lote_id',
          'producto_id', p_producto_id,
          'disponible', v_faltantes -> 0 -> 'disponible',
          'faltantes', v_faltantes
        )::text;
    end if;
  end if;

  for v_fila in select * from jsonb_array_elements(p_filas) loop
    v_cantidad := (v_fila ->> 'cantidad')::numeric;
    v_lote_id := (v_fila ->> 'lote_id')::uuid;

    -- comprobante_id, feria_id y entrega_id quedan null a propósito: es lo que
    -- exigía la policy y lo que eliminar_movimiento_stock llama "manual".
    insert into public.movimientos_stock (producto_id, tipo, cantidad, vendedor_id, nota, motivo, lote_id)
    values (p_producto_id, 'egreso', v_cantidad::integer, v_vendedor_id, v_nota, p_motivo, v_lote_id)
    returning id into v_id;

    v_ids := v_ids || v_id;
  end loop;

  return json_build_object('ids', to_json(v_ids));
end;
$function$;

revoke all on function public.registrar_egreso_manual(uuid, text, jsonb, text, boolean) from public, anon;
grant execute on function public.registrar_egreso_manual(uuid, text, jsonb, text, boolean) to authenticated;
