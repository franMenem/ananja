-- 0097_editar_venta_conserva_vendedor.sql
--
-- Editar una venta directa ya no la pasa a nombre de quien edita.
--
-- Antes: `actualizar_comprobante` ponía `comprobantes.vendedor_id` = el que
-- edita (y con eso la plata en mano de una venta en efectivo), y al borrar y
-- volver a insertar, los movimientos quedaban con la hora y el usuario de la
-- edición y los ítems con el costo de hoy.
--
-- Ahora conserva vendedor, autor y hora de carga de los movimientos, y la foto
-- de costo de los ítems que ya estaban. Todo lo demás (firma, errores, alertas,
-- stock) queda igual. Partió del cuerpo vigente en prod.
--
-- `create or replace` con la misma firma: conserva grants y revokes.
-- Vuelta atrás: volver a aplicar el cuerpo anterior.

CREATE OR REPLACE FUNCTION public.actualizar_comprobante(p_comprobante_id uuid, p_monto_centavos bigint, p_medio_pago medio_pago, p_imagen_path text, p_fecha date, p_nota text DEFAULT NULL::text, p_estado_ocr estado_ocr DEFAULT 'no_intentado'::estado_ocr, p_ocr_monto_centavos bigint DEFAULT NULL::bigint, p_items jsonb DEFAULT '[]'::jsonb, p_permitir_negativo boolean DEFAULT false, p_cliente_id uuid DEFAULT NULL::uuid, p_cobrado_centavos bigint DEFAULT NULL::bigint)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
declare
  v_vendedor_id uuid;
  v_item jsonb;
  v_producto_id uuid;
  v_cantidad int;
  v_lote_id uuid;
  v_precio_unitario_centavos bigint;
  v_quedan int;
  v_stock int;
  v_umbral int;
  v_nombre text;
  v_alertas text[] := array[]::text[];
  v_cobrado_actual bigint;
  v_cobros_total bigint;
  v_cobrado_centavos bigint;
  v_vistos text[] := '{}';
  v_vendedor_venta uuid;
  v_cargada_at timestamptz;
  v_movs jsonb;
  v_fotos jsonb;
  v_mov record;
  v_mov_id uuid;
begin
  if not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;

  select id into v_vendedor_id from vendedores where user_id = auth.uid();
  if v_vendedor_id is null then
    raise exception 'VENDEDOR_NO_REGISTRADO';
  end if;

  if p_monto_centavos is null or p_monto_centavos <= 0 then
    raise exception 'MONTO_INVALIDO';
  end if;

  if p_items is null or jsonb_array_length(p_items) < 1 then
    raise exception 'SIN_ITEMS';
  end if;

  -- La venta conserva quién vendió y cuándo se cargó (0097).
  select cobrado_centavos, vendedor_id, created_at
    into v_cobrado_actual, v_vendedor_venta, v_cargada_at
  from comprobantes where id = p_comprobante_id
  for update;
  if not found then
    raise exception 'COMPROBANTE_NO_ENCONTRADO';
  end if;

  if p_cliente_id is not null and not exists (
    select 1 from clientes where id = p_cliente_id and activo
  ) then
    raise exception 'CLIENTE_INVALIDO';
  end if;

  select coalesce(sum(monto_centavos), 0) into v_cobros_total
  from cobros where comprobante_id = p_comprobante_id;

  if p_monto_centavos < (v_cobrado_actual + v_cobros_total) then
    raise exception 'MONTO_MENOR_A_COBRADO';
  end if;

  v_cobrado_centavos := coalesce(p_cobrado_centavos, v_cobrado_actual);

  if v_cobrado_centavos < 0 or v_cobrado_centavos > p_monto_centavos then
    raise exception 'COBRADO_INVALIDO';
  end if;

  if v_cobrado_centavos < p_monto_centavos and p_cliente_id is null then
    raise exception 'CREDITO_REQUIERE_CLIENTE';
  end if;

  -- Antes de borrar: hora de carga y autor de cada movimiento, y la foto de
  -- costo de cada ítem.
  select coalesce(jsonb_agg(jsonb_build_object(
    'producto_id', producto_id, 'lote_id', lote_id,
    'vendedor_id', vendedor_id, 'created_at', created_at
  )), '[]'::jsonb)
  into v_movs
  from movimientos_stock where comprobante_id = p_comprobante_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'producto_id', producto_id, 'lote_id', lote_id,
    'costo_lote', costo_lote_unitario_centavos,
    'costo_produccion', costo_produccion_unitario_centavos
  )), '[]'::jsonb)
  into v_fotos
  from comprobante_items
  where comprobante_id = p_comprobante_id
    and (costo_lote_unitario_centavos is not null or costo_produccion_unitario_centavos is not null);

  delete from movimientos_stock where comprobante_id = p_comprobante_id;
  delete from comprobante_items where comprobante_id = p_comprobante_id;

  update comprobantes set
    monto_centavos = p_monto_centavos,
    medio_pago = p_medio_pago,
    imagen_path = p_imagen_path,
    fecha = coalesce(p_fecha, fecha),
    estado_ocr = coalesce(p_estado_ocr, estado_ocr),
    ocr_monto_centavos = p_ocr_monto_centavos,
    nota = p_nota,
    cliente_id = p_cliente_id,
    cobrado_centavos = v_cobrado_centavos
  where id = p_comprobante_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_producto_id := (v_item->>'producto_id')::uuid;
    v_cantidad := (v_item->>'cantidad')::int;
    v_lote_id := nullif(v_item->>'lote_id', '')::uuid;
    v_precio_unitario_centavos := nullif(v_item->>'precio_unitario_centavos', '')::bigint;

    if v_producto_id is null or v_cantidad is null or v_cantidad <= 0 then
      raise exception 'SIN_ITEMS';
    end if;

    if v_precio_unitario_centavos is not null and v_precio_unitario_centavos <= 0 then
      raise exception 'PRECIO_UNITARIO_INVALIDO';
    end if;

    if (v_producto_id::text || ':' || coalesce(v_lote_id::text, '')) = any(v_vistos) then
      raise exception 'ITEM_DUPLICADO';
    end if;
    v_vistos := array_append(v_vistos, v_producto_id::text || ':' || coalesce(v_lote_id::text, ''));

    if v_lote_id is not null then
      if not exists (select 1 from lote_items where lote_id = v_lote_id and producto_id = v_producto_id) then
        raise exception 'LOTE_INVALIDO';
      end if;

      select quedan into v_quedan from v_stock_por_lote
      where lote_id = v_lote_id and producto_id = v_producto_id;

      if coalesce(v_quedan, 0) < v_cantidad and not p_permitir_negativo then
        raise exception 'STOCK_LOTE_INSUFICIENTE'
          using detail = json_build_object(
            'lote_id', v_lote_id,
            'producto_id', v_producto_id,
            'disponible', coalesce(v_quedan, 0)
          )::text;
      end if;
    end if;

    insert into comprobante_items (comprobante_id, producto_id, cantidad, lote_id, precio_unitario_centavos)
    values (p_comprobante_id, v_producto_id, v_cantidad, v_lote_id, v_precio_unitario_centavos);

    -- El trigger sacó la foto con el costo de hoy: si el ítem ya la tenía,
    -- vuelve la original.
    update comprobante_items ci set
      costo_lote_unitario_centavos = f.costo_lote,
      costo_produccion_unitario_centavos = f.costo_produccion
    from jsonb_to_recordset(v_fotos)
      as f(producto_id uuid, lote_id uuid, costo_lote bigint, costo_produccion bigint)
    where ci.comprobante_id = p_comprobante_id
      and ci.producto_id = v_producto_id and ci.lote_id is not distinct from v_lote_id
      and f.producto_id = v_producto_id and f.lote_id is not distinct from v_lote_id;

    insert into movimientos_stock (producto_id, tipo, cantidad, vendedor_id, comprobante_id, lote_id, nota, motivo)
    values (v_producto_id, 'egreso', v_cantidad, v_vendedor_venta, p_comprobante_id, v_lote_id, null, 'venta')
    returning id into v_mov_id;

    -- El movimiento conserva autor y hora: el del mismo pedido; si no, el del
    -- mismo producto; si el producto es nuevo en la venta, los de la venta.
    -- Va en un update porque el trigger de insert pisa `vendedor_id`.
    select m.vendedor_id, m.created_at into v_mov
    from jsonb_to_recordset(v_movs)
      as m(producto_id uuid, lote_id uuid, vendedor_id uuid, created_at timestamptz)
    where m.producto_id = v_producto_id
    order by (m.lote_id is not distinct from v_lote_id) desc, m.created_at
    limit 1;

    update movimientos_stock set
      vendedor_id = coalesce(v_mov.vendedor_id, v_vendedor_venta),
      created_at = coalesce(v_mov.created_at, v_cargada_at)
    where id = v_mov_id;

    select s.stock, s.umbral_minimo, s.nombre into v_stock, v_umbral, v_nombre
    from v_stock_actual s where s.producto_id = v_producto_id;

    if v_stock < 0 and not p_permitir_negativo then
      raise exception 'STOCK_INSUFICIENTE'
        using detail = json_build_object(
          'producto', v_nombre,
          'producto_id', v_producto_id,
          'disponible', v_stock + v_cantidad
        )::text;
    end if;

    if v_stock < v_umbral then
      insert into notificaciones (tipo, titulo, detalle, referencia_id)
      values (
        'stock_bajo',
        'Stock bajo: ' || v_nombre,
        'Quedan ' || v_stock || ' unidades',
        v_producto_id
      );
      v_alertas := array_append(v_alertas, 'stock_bajo:' || v_nombre);
    end if;
  end loop;

  return json_build_object('comprobante_id', p_comprobante_id, 'alertas', v_alertas);
end;
$function$;
