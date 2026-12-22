-- 0098_candado_deposito.sql
--
-- Dos operaciones a la vez ya no pueden dejar el depósito (ni un pedido) en
-- negativo sin que alguien lo haya pedido.
--
-- Todo lo que saca botellas toma ahora el mismo candado que "agarra directo",
-- las correcciones de entregas y la feria, antes de mirar el stock. En
-- `read committed`, lo que se consulta después del candado ya ve lo que
-- confirmó la otra sesión.
--
--  - registrar_entrega_revendedor y crear_comprobante: solo el candado.
--  - actualizar_comprobante: el candado, y además nunca queda cobrado de más:
--    "cobrado ahora" más los cobros no puede superar el monto
--    (COBRADO_INVALIDO con `detail` {cobros_centavos, maximo_centavos}), y
--    MONTO_MENOR_A_COBRADO compara contra lo que va a quedar.
--  - registrar_egreso_manual: controla el stock en la base. Suma el parámetro
--    `p_permitir_negativo` (default true, como hasta ahora). Cambia la firma:
--    `drop` + `create`, con los mismos permisos.
--
-- Las que solo devuelven botellas (crear_lote, eliminar_comprobante,
-- eliminar_movimiento_stock) no lo necesitan. feria_cerrar_participacion
-- tampoco: lo que saca como degustación es, por pedido, parte de lo que ella
-- misma acaba de devolver.
--
-- Orden de bloqueos: vendedores -> entrega -> feria -> participante (o
-- comprobante) -> candado del depósito.
--
-- Partió de los cuerpos vigentes en prod. Vuelta atrás: volver a ellos (para
-- el egreso, `drop` de la firma nueva y `create` de la vieja con sus permisos).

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
        raise exception 'STOCK_LOTE_INSUFICIENTE'
          using detail = json_build_object(
            'lote_id', v_lote_id,
            'producto_id', v_producto_id,
            'disponible', coalesce(v_quedan, 0)
          )::text;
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

    insert into movimientos_stock (producto_id, tipo, cantidad, vendedor_id, entrega_id, lote_id, nota, motivo)
    values (v_producto_id, v_tipo_movimiento, v_cantidad, v_admin_id, v_entrega_id, v_lote_id, null, v_motivo);

    if p_tipo = 'entrega' then
      select s.stock, s.nombre into v_stock, v_nombre
      from v_stock_actual s where s.producto_id = v_producto_id;

      if v_stock < 0 and not p_permitir_negativo then
        raise exception 'STOCK_INSUFICIENTE'
          using detail = json_build_object(
            'producto', v_nombre,
            'producto_id', v_producto_id,
            'disponible', v_stock + v_cantidad
          )::text;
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

  return json_build_object('entrega_id', v_entrega_id);
end;
$function$;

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
    values (v_comprobante_id, v_producto_id, v_cantidad, v_lote_id, v_precio_unitario_centavos);

    insert into movimientos_stock (producto_id, tipo, cantidad, vendedor_id, comprobante_id, lote_id, nota, motivo)
    values (v_producto_id, 'egreso', v_cantidad, v_vendedor_id, v_comprobante_id, v_lote_id, null, 'venta');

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

  return json_build_object('comprobante_id', v_comprobante_id, 'alertas', v_alertas);
end;
$function$;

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

drop function public.registrar_egreso_manual(uuid, text, jsonb, text);

create function public.registrar_egreso_manual(p_producto_id uuid, p_motivo text, p_filas jsonb, p_nota text DEFAULT NULL::text, p_permitir_negativo boolean DEFAULT true)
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
        raise exception 'STOCK_LOTE_INSUFICIENTE'
          using detail = json_build_object(
            'lote_id', v_pedido.lote_id,
            'producto_id', p_producto_id,
            'disponible', v_quedan
          )::text;
      end if;
    end loop;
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
