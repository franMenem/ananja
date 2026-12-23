-- 0103_faltantes_venta_entrega.sql
--
-- Cuando no alcanzan las botellas, el error de la venta (alta y edición) y de
-- la entrega nombra todos los pedidos y tamaños que faltan, no solo el primero.
--
-- El bucle ya no corta en la primera falta: las junta y, al terminar, lanza la
-- primera con el mismo código y detalle de antes, más `faltantes`:
-- [{tipo: 'lote'|'total', producto_id, producto, lote_id, disponible}].
-- Hay una 'lote' por producto y pedido y una sola 'total' por producto
-- (lote_id null). La 'total' se descarta si ese producto tiene una 'lote' y
-- ningún renglón sin pedido. Lo insertado en el bucle lo deshace la excepción.
-- De un renglón con falta 'lote' se mueve solo lo que ese pedido tiene; el
-- total se mide igual que si se hubiera movido todo.
--
-- Consecuencia: si además de una falta hay un dato inválido en un renglón
-- posterior, sale el error del dato inválido.
--
-- Mismas firmas y permisos. Partió de los cuerpos vigentes en prod (0098).
-- Vuelta atrás: volver a ejecutar esas tres funciones de la 0098.

create or replace function public.crear_comprobante(p_monto_centavos bigint, p_medio_pago medio_pago, p_imagen_path text, p_fecha date, p_nota text DEFAULT NULL::text, p_estado_ocr estado_ocr DEFAULT 'no_intentado'::estado_ocr, p_ocr_monto_centavos bigint DEFAULT NULL::bigint, p_items jsonb DEFAULT '[]'::jsonb, p_permitir_negativo boolean DEFAULT false, p_cliente_id uuid DEFAULT NULL::uuid, p_cobrado_centavos bigint DEFAULT NULL::bigint)
 returns json
 language plpgsql
 security definer
 set search_path = public
as $function$
declare
  v_vendedor_id uuid;
  v_comprobante_id uuid;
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
  v_cobrado_centavos bigint;
  v_vistos text[] := '{}';
  v_faltantes jsonb := '[]';
  v_primera jsonb;
  v_mover int;
  v_sin_mover jsonb := '{}';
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

  if p_cliente_id is not null and not exists (
    select 1 from clientes where id = p_cliente_id and activo
  ) then
    raise exception 'CLIENTE_INVALIDO';
  end if;

  v_cobrado_centavos := coalesce(p_cobrado_centavos, p_monto_centavos);

  if v_cobrado_centavos < 0 or v_cobrado_centavos > p_monto_centavos then
    raise exception 'COBRADO_INVALIDO';
  end if;

  if v_cobrado_centavos < p_monto_centavos and p_cliente_id is null then
    raise exception 'CREDITO_REQUIERE_CLIENTE';
  end if;

  perform pg_advisory_xact_lock(hashtext('ananja:deposito'));

  insert into comprobantes (
    vendedor_id, monto_centavos, medio_pago, imagen_path, fecha,
    estado_ocr, ocr_monto_centavos, nota, cliente_id, cobrado_centavos
  ) values (
    v_vendedor_id, p_monto_centavos, p_medio_pago, p_imagen_path,
    coalesce(p_fecha, current_date), coalesce(p_estado_ocr, 'no_intentado'),
    p_ocr_monto_centavos, p_nota, p_cliente_id, v_cobrado_centavos
  ) returning id into v_comprobante_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_producto_id := (v_item->>'producto_id')::uuid;
    v_cantidad := (v_item->>'cantidad')::int;
    v_lote_id := nullif(v_item->>'lote_id', '')::uuid;
    v_precio_unitario_centavos := nullif(v_item->>'precio_unitario_centavos', '')::bigint;
    v_mover := v_cantidad;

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
        v_faltantes := v_faltantes || jsonb_build_object(
          'tipo', 'lote',
          'producto_id', v_producto_id,
          'producto', (select nombre from productos where id = v_producto_id),
          'lote_id', v_lote_id,
          'disponible', coalesce(v_quedan, 0)
        );
        -- Se mueve solo lo que el pedido tiene: lo de más correría las salidas
        -- sin pedido al siguiente y daría por faltante uno que alcanza.
        v_mover := greatest(coalesce(v_quedan, 0), 0);
        v_sin_mover := jsonb_set(v_sin_mover, array[v_producto_id::text],
          to_jsonb(coalesce((v_sin_mover->>v_producto_id::text)::int, 0) + v_cantidad - v_mover));
      end if;
    end if;

    insert into comprobante_items (comprobante_id, producto_id, cantidad, lote_id, precio_unitario_centavos)
    values (v_comprobante_id, v_producto_id, v_cantidad, v_lote_id, v_precio_unitario_centavos);

    if v_mover > 0 then
      insert into movimientos_stock (producto_id, tipo, cantidad, vendedor_id, comprobante_id, lote_id, nota, motivo)
      values (v_producto_id, 'egreso', v_mover, v_vendedor_id, v_comprobante_id, v_lote_id, null, 'venta');
    end if;

    select s.stock, s.umbral_minimo, s.nombre into v_stock, v_umbral, v_nombre
    from v_stock_actual s where s.producto_id = v_producto_id;
    v_stock := v_stock - coalesce((v_sin_mover->>v_producto_id::text)::int, 0);

    -- Una sola falta de total por producto: la primera.
    if v_stock < 0 and not p_permitir_negativo and not exists (
      select 1 from jsonb_array_elements(v_faltantes) as f(falta)
      where f.falta->>'tipo' = 'total' and f.falta->>'producto_id' = v_producto_id::text
    ) then
      v_faltantes := v_faltantes || jsonb_build_object(
        'tipo', 'total',
        'producto_id', v_producto_id,
        'producto', v_nombre,
        'lote_id', null,
        'disponible', v_stock + v_cantidad
      );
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

  if jsonb_array_length(v_faltantes) > 0 then
    -- El total de un producto que ya falta en algún pedido, sin ningún renglón
    -- sin pedido, es la misma falta contada otra vez.
    select jsonb_agg(f.falta order by f.orden) into v_faltantes
    from jsonb_array_elements(v_faltantes) with ordinality as f(falta, orden)
    where not (
      f.falta->>'tipo' = 'total'
      and exists (
        select 1 from jsonb_array_elements(v_faltantes) as l(falta)
        where l.falta->>'tipo' = 'lote' and l.falta->>'producto_id' = f.falta->>'producto_id'
      )
      and not exists (
        select 1 from jsonb_array_elements(p_items) as r(item)
        where (r.item->>'producto_id')::uuid = (f.falta->>'producto_id')::uuid
          and nullif(r.item->>'lote_id', '') is null
      )
    );

    -- La primera, con el código y el detalle de siempre, más la lista entera.
    v_primera := v_faltantes->0;
    if v_primera->>'tipo' = 'lote' then
      raise exception 'STOCK_LOTE_INSUFICIENTE'
        using detail = jsonb_build_object(
          'lote_id', v_primera->'lote_id',
          'producto_id', v_primera->'producto_id',
          'disponible', v_primera->'disponible',
          'faltantes', v_faltantes
        )::text;
    end if;
    raise exception 'STOCK_INSUFICIENTE'
      using detail = jsonb_build_object(
        'producto', v_primera->'producto',
        'producto_id', v_primera->'producto_id',
        'disponible', v_primera->'disponible',
        'faltantes', v_faltantes
      )::text;
  end if;

  return json_build_object('comprobante_id', v_comprobante_id, 'alertas', v_alertas);
end;
$function$;

revoke all on function public.crear_comprobante(bigint, medio_pago, text, date, text, estado_ocr, bigint, jsonb, boolean, uuid, bigint) from public, anon;
grant execute on function public.crear_comprobante(bigint, medio_pago, text, date, text, estado_ocr, bigint, jsonb, boolean, uuid, bigint) to authenticated, service_role;

create or replace function public.actualizar_comprobante(p_comprobante_id uuid, p_monto_centavos bigint, p_medio_pago medio_pago, p_imagen_path text, p_fecha date, p_nota text DEFAULT NULL::text, p_estado_ocr estado_ocr DEFAULT 'no_intentado'::estado_ocr, p_ocr_monto_centavos bigint DEFAULT NULL::bigint, p_items jsonb DEFAULT '[]'::jsonb, p_permitir_negativo boolean DEFAULT false, p_cliente_id uuid DEFAULT NULL::uuid, p_cobrado_centavos bigint DEFAULT NULL::bigint)
 returns json
 language plpgsql
 security definer
 set search_path = public
as $function$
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
  v_faltantes jsonb := '[]';
  v_primera jsonb;
  v_mover int;
  v_sin_mover jsonb := '{}';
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

  if p_monto_centavos < v_cobros_total
    + (case when p_cobrado_centavos is null then v_cobrado_actual else 0 end) then
    raise exception 'MONTO_MENOR_A_COBRADO';
  end if;

  v_cobrado_centavos := coalesce(p_cobrado_centavos, v_cobrado_actual);

  if v_cobrado_centavos < 0 or v_cobrado_centavos > p_monto_centavos then
    raise exception 'COBRADO_INVALIDO';
  end if;

  if v_cobrado_centavos + v_cobros_total > p_monto_centavos then
    raise exception 'COBRADO_INVALIDO'
      using detail = json_build_object(
        'cobros_centavos', v_cobros_total,
        'maximo_centavos', p_monto_centavos - v_cobros_total
      )::text;
  end if;

  if v_cobrado_centavos < p_monto_centavos and p_cliente_id is null then
    raise exception 'CREDITO_REQUIERE_CLIENTE';
  end if;

  perform pg_advisory_xact_lock(hashtext('ananja:deposito'));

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
    v_mover := v_cantidad;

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
        v_faltantes := v_faltantes || jsonb_build_object(
          'tipo', 'lote',
          'producto_id', v_producto_id,
          'producto', (select nombre from productos where id = v_producto_id),
          'lote_id', v_lote_id,
          'disponible', coalesce(v_quedan, 0)
        );
        -- Se mueve solo lo que el pedido tiene: lo de más correría las salidas
        -- sin pedido al siguiente y daría por faltante uno que alcanza.
        v_mover := greatest(coalesce(v_quedan, 0), 0);
        v_sin_mover := jsonb_set(v_sin_mover, array[v_producto_id::text],
          to_jsonb(coalesce((v_sin_mover->>v_producto_id::text)::int, 0) + v_cantidad - v_mover));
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

    if v_mover > 0 then
      insert into movimientos_stock (producto_id, tipo, cantidad, vendedor_id, comprobante_id, lote_id, nota, motivo)
      values (v_producto_id, 'egreso', v_mover, v_vendedor_venta, p_comprobante_id, v_lote_id, null, 'venta')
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
    end if;

    select s.stock, s.umbral_minimo, s.nombre into v_stock, v_umbral, v_nombre
    from v_stock_actual s where s.producto_id = v_producto_id;
    v_stock := v_stock - coalesce((v_sin_mover->>v_producto_id::text)::int, 0);

    -- Una sola falta de total por producto: la primera.
    if v_stock < 0 and not p_permitir_negativo and not exists (
      select 1 from jsonb_array_elements(v_faltantes) as f(falta)
      where f.falta->>'tipo' = 'total' and f.falta->>'producto_id' = v_producto_id::text
    ) then
      v_faltantes := v_faltantes || jsonb_build_object(
        'tipo', 'total',
        'producto_id', v_producto_id,
        'producto', v_nombre,
        'lote_id', null,
        'disponible', v_stock + v_cantidad
      );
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

  if jsonb_array_length(v_faltantes) > 0 then
    -- El total de un producto que ya falta en algún pedido, sin ningún renglón
    -- sin pedido, es la misma falta contada otra vez.
    select jsonb_agg(f.falta order by f.orden) into v_faltantes
    from jsonb_array_elements(v_faltantes) with ordinality as f(falta, orden)
    where not (
      f.falta->>'tipo' = 'total'
      and exists (
        select 1 from jsonb_array_elements(v_faltantes) as l(falta)
        where l.falta->>'tipo' = 'lote' and l.falta->>'producto_id' = f.falta->>'producto_id'
      )
      and not exists (
        select 1 from jsonb_array_elements(p_items) as r(item)
        where (r.item->>'producto_id')::uuid = (f.falta->>'producto_id')::uuid
          and nullif(r.item->>'lote_id', '') is null
      )
    );

    -- La primera, con el código y el detalle de siempre, más la lista entera.
    v_primera := v_faltantes->0;
    if v_primera->>'tipo' = 'lote' then
      raise exception 'STOCK_LOTE_INSUFICIENTE'
        using detail = jsonb_build_object(
          'lote_id', v_primera->'lote_id',
          'producto_id', v_primera->'producto_id',
          'disponible', v_primera->'disponible',
          'faltantes', v_faltantes
        )::text;
    end if;
    raise exception 'STOCK_INSUFICIENTE'
      using detail = jsonb_build_object(
        'producto', v_primera->'producto',
        'producto_id', v_primera->'producto_id',
        'disponible', v_primera->'disponible',
        'faltantes', v_faltantes
      )::text;
  end if;

  return json_build_object('comprobante_id', p_comprobante_id, 'alertas', v_alertas);
end;
$function$;

revoke all on function public.actualizar_comprobante(uuid, bigint, medio_pago, text, date, text, estado_ocr, bigint, jsonb, boolean, uuid, bigint) from public, anon;
grant execute on function public.actualizar_comprobante(uuid, bigint, medio_pago, text, date, text, estado_ocr, bigint, jsonb, boolean, uuid, bigint) to authenticated, service_role;

create or replace function public.registrar_entrega_revendedor(p_vendedor_id uuid, p_tipo text, p_fecha date, p_nota text DEFAULT NULL::text, p_items jsonb DEFAULT '[]'::jsonb, p_permitir_negativo boolean DEFAULT false, p_feria_id uuid DEFAULT NULL::uuid)
 returns json
 language plpgsql
 security definer
 set search_path = public
as $function$
declare
  v_admin_id uuid;
  v_entrega_id uuid;
  v_item jsonb;
  v_producto_id uuid;
  v_cantidad int;
  v_lote_id uuid;
  v_costo bigint;
  v_sugerido bigint;
  v_quedan int;
  v_stock int;
  v_nombre text;
  v_en_poder int;
  v_en_poder_lote int;
  v_tipo_movimiento tipo_movimiento;
  v_motivo text;
  v_vistos text[] := '{}';
  v_es_coordinador boolean;
  v_es_admin boolean;
  v_feria_estado text;
  v_part_estado text;
  v_faltantes jsonb := '[]';
  v_primera jsonb;
  v_mover int;
  v_sin_mover jsonb := '{}';
begin
  v_es_admin := public.es_admin();
  v_es_coordinador := public.es_coordinador();

  if not (v_es_admin or v_es_coordinador) then
    raise exception 'NO_AUTORIZADO';
  end if;

  if v_es_coordinador and not v_es_admin then
    if p_tipo <> 'entrega' then
      raise exception 'NO_AUTORIZADO';
    end if;
    if not public.es_coordinador_de(p_vendedor_id) then
      raise exception 'NO_AUTORIZADO';
    end if;
    p_permitir_negativo := false;
  end if;

  v_admin_id := public.mi_vendedor_id();

  if not exists (
    select 1 from vendedores
    where id = p_vendedor_id and activo and (rol = 'revendedor' or (rol = 'admin' and revende))
  ) then
    raise exception 'REVENDEDOR_INVALIDO';
  end if;

  if p_tipo not in ('entrega', 'devolucion') then
    raise exception 'TIPO_INVALIDO';
  end if;

  if p_items is null or jsonb_array_length(p_items) < 1 then
    raise exception 'SIN_ITEMS';
  end if;

  perform 1 from vendedores where id = p_vendedor_id for no key update;

  if p_feria_id is not null then
    if not v_es_admin then
      raise exception 'NO_AUTORIZADO';
    end if;
    if p_tipo <> 'entrega' then
      raise exception 'TIPO_INVALIDO';
    end if;

    select estado into v_feria_estado from feria_revendedoras where id = p_feria_id for share;
    if v_feria_estado is null then
      raise exception 'FERIA_NO_ENCONTRADA';
    end if;
    if v_feria_estado <> 'abierta' then
      raise exception 'FERIA_CERRADA';
    end if;

    insert into feria_participantes (feria_id, vendedor_id)
    values (p_feria_id, p_vendedor_id)
    on conflict (feria_id, vendedor_id) do nothing;

    select estado into v_part_estado
    from feria_participantes
    where feria_id = p_feria_id and vendedor_id = p_vendedor_id
    for update;
    if v_part_estado <> 'pendiente' then
      raise exception 'PARTICIPACION_CERRADA';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('ananja:deposito'));

  insert into entregas_revendedor (vendedor_id, tipo, fecha, nota, admin_id, feria_id)
  values (p_vendedor_id, p_tipo, coalesce(p_fecha, current_date), p_nota, v_admin_id, p_feria_id)
  returning id into v_entrega_id;

  v_tipo_movimiento := case when p_tipo = 'entrega' then 'egreso' else 'ingreso' end;
  v_motivo := case when p_tipo = 'entrega' then 'venta' else null end;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_producto_id := (v_item->>'producto_id')::uuid;
    v_cantidad := (v_item->>'cantidad')::int;
    v_lote_id := nullif(v_item->>'lote_id', '')::uuid;
    v_costo := null;
    v_sugerido := null;
    v_mover := v_cantidad;

    if v_producto_id is null or v_cantidad is null or v_cantidad <= 0 then
      raise exception 'SIN_ITEMS';
    end if;

    if v_es_coordinador and not v_es_admin and v_lote_id is null then
      raise exception 'LOTE_INVALIDO';
    end if;

    if p_tipo = 'entrega' then
      v_costo := nullif(v_item->>'costo_ananja_unitario_centavos', '')::bigint;
      v_sugerido := nullif(v_item->>'precio_sugerido_centavos', '')::bigint;

      if v_es_coordinador and not v_es_admin then
        v_costo := null;
      end if;

      if v_costo is null and v_lote_id is not null then
        select d.costo_ananja_centavos into v_costo
        from v_costo_lote_vigente d
        where d.lote_id = v_lote_id and d.producto_id = v_producto_id and d.tiene_costos;
      end if;

      if v_es_coordinador and not v_es_admin and v_costo is null then
        raise exception 'COSTO_FALTANTE';
      end if;

      if v_costo is not null and v_costo <= 0 then
        raise exception 'COSTO_INVALIDO';
      end if;

      if v_sugerido is not null and v_sugerido <= 0 then
        raise exception 'PRECIO_SUGERIDO_INVALIDO';
      end if;
    end if;

    -- DEVOLUCIÓN (0080): toda devolución dice de qué pedido sale.
    if p_tipo = 'devolucion' and v_lote_id is null then
      raise exception 'LOTE_REQUERIDO'
        using detail = json_build_object('producto_id', v_producto_id)::text;
    end if;

    if (v_producto_id::text || ':' || coalesce(v_lote_id::text, '')) = any(v_vistos) then
      raise exception 'ITEM_DUPLICADO';
    end if;
    v_vistos := array_append(v_vistos, v_producto_id::text || ':' || coalesce(v_lote_id::text, ''));

    if v_lote_id is not null and not exists (
      select 1 from lote_items where lote_id = v_lote_id and producto_id = v_producto_id
    ) then
      raise exception 'LOTE_INVALIDO';
    end if;

    if p_tipo = 'entrega' and v_lote_id is not null then
      select quedan into v_quedan from v_stock_por_lote
      where lote_id = v_lote_id and producto_id = v_producto_id;

      if coalesce(v_quedan, 0) < v_cantidad and not p_permitir_negativo then
        v_faltantes := v_faltantes || jsonb_build_object(
          'tipo', 'lote',
          'producto_id', v_producto_id,
          'producto', (select nombre from productos where id = v_producto_id),
          'lote_id', v_lote_id,
          'disponible', coalesce(v_quedan, 0)
        );
        -- Se mueve solo lo que el pedido tiene: lo de más correría las salidas
        -- sin pedido al siguiente y daría por faltante uno que alcanza.
        v_mover := greatest(coalesce(v_quedan, 0), 0);
        v_sin_mover := jsonb_set(v_sin_mover, array[v_producto_id::text],
          to_jsonb(coalesce((v_sin_mover->>v_producto_id::text)::int, 0) + v_cantidad - v_mover));
      end if;
    end if;

    -- DEVOLUCIÓN (0080): no más de lo que tiene en poder de ESE pedido.
    -- Se mide ANTES de insertar el ítem. Sin bypass por p_permitir_negativo.
    if p_tipo = 'devolucion' then
      select coalesce(sum(s.quedan), 0) into v_en_poder_lote
      from public.stock_revendedor_por_entrega(p_vendedor_id, v_producto_id) s
      where s.lote_id = v_lote_id;

      if v_en_poder_lote < v_cantidad then
        raise exception 'DEVOLUCION_EXCEDE_PEDIDO'
          using detail = json_build_object(
            'lote_id', v_lote_id,
            'producto_id', v_producto_id,
            'disponible', v_en_poder_lote
          )::text;
      end if;
    end if;

    insert into entrega_items (
      entrega_id, producto_id, cantidad, lote_id,
      costo_ananja_unitario_centavos, precio_sugerido_centavos
    )
    values (v_entrega_id, v_producto_id, v_cantidad, v_lote_id, v_costo, v_sugerido);

    if v_mover > 0 then
      insert into movimientos_stock (producto_id, tipo, cantidad, vendedor_id, entrega_id, lote_id, nota, motivo)
      values (v_producto_id, v_tipo_movimiento, v_mover, v_admin_id, v_entrega_id, v_lote_id, null, v_motivo);
    end if;

    if p_tipo = 'entrega' then
      select s.stock, s.nombre into v_stock, v_nombre
      from v_stock_actual s where s.producto_id = v_producto_id;
      v_stock := v_stock - coalesce((v_sin_mover->>v_producto_id::text)::int, 0);

      -- Una sola falta de total por producto: la primera.
      if v_stock < 0 and not p_permitir_negativo and not exists (
        select 1 from jsonb_array_elements(v_faltantes) as f(falta)
        where f.falta->>'tipo' = 'total' and f.falta->>'producto_id' = v_producto_id::text
      ) then
        v_faltantes := v_faltantes || jsonb_build_object(
          'tipo', 'total',
          'producto_id', v_producto_id,
          'producto', v_nombre,
          'lote_id', null,
          'disponible', v_stock + v_cantidad
        );
      end if;
    else
      select en_poder into v_en_poder
      from v_stock_revendedor where vendedor_id = p_vendedor_id and producto_id = v_producto_id;

      if coalesce(v_en_poder, 0) < 0 and not p_permitir_negativo then
        select nombre into v_nombre from productos where id = v_producto_id;
        raise exception 'STOCK_REVENDEDOR_INSUFICIENTE'
          using detail = json_build_object(
            'producto', v_nombre,
            'producto_id', v_producto_id,
            'disponible', coalesce(v_en_poder, 0) + v_cantidad
          )::text;
      end if;
    end if;
  end loop;

  if jsonb_array_length(v_faltantes) > 0 then
    -- El total de un producto que ya falta en algún pedido, sin ningún renglón
    -- sin pedido, es la misma falta contada otra vez.
    select jsonb_agg(f.falta order by f.orden) into v_faltantes
    from jsonb_array_elements(v_faltantes) with ordinality as f(falta, orden)
    where not (
      f.falta->>'tipo' = 'total'
      and exists (
        select 1 from jsonb_array_elements(v_faltantes) as l(falta)
        where l.falta->>'tipo' = 'lote' and l.falta->>'producto_id' = f.falta->>'producto_id'
      )
      and not exists (
        select 1 from jsonb_array_elements(p_items) as r(item)
        where (r.item->>'producto_id')::uuid = (f.falta->>'producto_id')::uuid
          and nullif(r.item->>'lote_id', '') is null
      )
    );

    -- La primera, con el código y el detalle de siempre, más la lista entera.
    v_primera := v_faltantes->0;
    if v_primera->>'tipo' = 'lote' then
      raise exception 'STOCK_LOTE_INSUFICIENTE'
        using detail = jsonb_build_object(
          'lote_id', v_primera->'lote_id',
          'producto_id', v_primera->'producto_id',
          'disponible', v_primera->'disponible',
          'faltantes', v_faltantes
        )::text;
    end if;
    raise exception 'STOCK_INSUFICIENTE'
      using detail = jsonb_build_object(
        'producto', v_primera->'producto',
        'producto_id', v_primera->'producto_id',
        'disponible', v_primera->'disponible',
        'faltantes', v_faltantes
      )::text;
  end if;

  return json_build_object('entrega_id', v_entrega_id);
end;
$function$;

revoke all on function public.registrar_entrega_revendedor(uuid, text, date, text, jsonb, boolean, uuid) from public, anon;
grant execute on function public.registrar_entrega_revendedor(uuid, text, date, text, jsonb, boolean, uuid) to authenticated, service_role;
