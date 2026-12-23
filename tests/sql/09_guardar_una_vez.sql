-- guardar_una_vez (0102): para cada operación de la lista, llamar por el
-- envoltorio deja las mismas filas y devuelve lo mismo que llamar directo, y
-- repetir con la misma clave no agrega nada. Cada caso se deshace al final,
-- así todos parten de los mismos datos.

-- ── Datos inventados ─────────────────────────────────────────────────────
select t.lote('L1', 10, 60, 40);
select t.lote('L2', 9, 40, 40);
update public.lote_costos set a_pagar_centavos = total_centavos where lote_id = t.id('L2') and se_paga;
update public.vendedores set encargado_id = t.id('admin') where id = t.id('rev');
select t.entrega('rev', jsonb_build_array(t.r('b250', 'L1', 8)));

insert into public.insumos (nombre, tipo, unidad) values ('Etiqueta inventada', 'etiqueta', 'unidad');
insert into t.ids (alias, id) select 'eti', id from public.insumos where nombre = 'Etiqueta inventada';
insert into public.recetas (producto_id, insumo_id, cantidad) values (t.id('b250'), t.id('eti'), 1);
insert into public.movimientos_insumo (insumo_id, tipo, cantidad, vendedor_id, nota)
values (t.id('eti'), 'ingreso', 500, t.id('admin'), 'Carga inicial');
-- Los demás insumos de las recetas también, para poder cargar pedidos.
insert into public.movimientos_insumo (insumo_id, tipo, cantidad, vendedor_id, nota)
select distinct insumo_id, 'ingreso'::tipo_movimiento, 500, t.id('admin'), 'Carga inicial'
from public.recetas where insumo_id <> t.id('eti');

insert into public.clientes (nombre) values ('Cliente Inventado');
insert into t.ids (alias, id) select 'cli', id from public.clientes where nombre = 'Cliente Inventado';
insert into t.ids (alias, id) select 'cat', id from public.categorias_gasto where nombre = 'Otros';

-- Venta con saldo (para el cobro) y plata en manos de la coordinadora.
do $$
begin
  perform t.como('admin');
  insert into t.ids (alias, id) select 'venta', (public.crear_comprobante(
    90000, 'efectivo', null, t.hoy(), null, 'no_intentado', null,
    jsonb_build_array(jsonb_build_object('producto_id', t.id('b500'), 'cantidad', 1, 'lote_id', t.id('L1'))),
    false, t.id('cli'), 10000)->>'comprobante_id')::uuid;
  perform public.registrar_venta_coordinador(t.id('coord'), t.id('b250'), 3, t.id('L1'), t.hoy());
  insert into t.ids (alias, id) select 'deuda', (public.crear_deuda(
    'Deuda inventada', 'ARS', 70000, t.hoy())->>'id')::uuid;
  insert into t.ids (alias, id) select 'deudausd', (public.crear_deuda(
    'Deuda en dólares inventada', 'USD', 5000, t.hoy())->>'id')::uuid;
  perform t.feria('F');
end $$;

-- ── Arnés ────────────────────────────────────────────────────────────────
-- Todas las filas de la app menos las claves.
create function t.todo() returns jsonb language plpgsql as $$
declare
  v_tabla text;
  v_filas jsonb;
  v_todo jsonb := '{}';
begin
  for v_tabla in
    select tablename from pg_tables where schemaname = 'public' and tablename <> 'operaciones' order by 1
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), ''[]'') from public.%I x', v_tabla)
      into v_filas;
    v_todo := v_todo || jsonb_build_object(v_tabla, v_filas);
  end loop;
  return v_todo;
end $$;

-- Los ids nuevos cambian entre una llamada y otra: se igualan, y las listas se
-- reordenan.
create function t.sin_ids(p jsonb, p_conocidos text) returns jsonb language plpgsql as $$
declare
  v_texto text := p::text;
  v_id text;
begin
  for v_id in
    select distinct m[1] from regexp_matches(p::text, '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'g') m
  loop
    if position(v_id in p_conocidos) = 0 then v_texto := replace(v_texto, v_id, 'NUEVO'); end if;
  end loop;
  return v_texto::jsonb;
end $$;

create function t.ordenado(p jsonb) returns jsonb language sql as $$
  select jsonb_object_agg(k, (select coalesce(jsonb_agg(f order by f::text), '[]') from jsonb_array_elements(v) f))
  from jsonb_each(p) as e(k, v)
$$;

create table t.hechos (op text);

create function t.caso(p_quien text, p_op text, p_directa text, p_args jsonb) returns void
language plpgsql as $$
declare
  v_clave uuid := gen_random_uuid();
  v_antes jsonb;
  v_conocidos text;
  v_directa jsonb;
  v_una jsonb;
  v_dos jsonb;
  v_filas_directa jsonb;
  v_filas_una jsonb;
  v_filas_dos jsonb;
begin
  perform t.como(p_quien);
  v_antes := t.todo();
  v_conocidos := v_antes::text || (select string_agg(id::text, ' ') from t.ids);

  begin
    set local role authenticated;
    execute p_directa into v_directa;
    reset role;
    v_filas_directa := t.todo();
    raise exception 'DESHACER';
  exception when raise_exception then
    if sqlerrm <> 'DESHACER' then raise exception '% (directa): %', p_op, sqlerrm; end if;
  end;

  begin
    set local role authenticated;
    v_una := public.guardar_una_vez(v_clave, p_op, p_args);
    reset role;
    v_filas_una := t.todo();
    set local role authenticated;
    v_dos := public.guardar_una_vez(v_clave, p_op, p_args);
    reset role;
    v_filas_dos := t.todo();
    perform t.ok((select count(*) = 1 from public.operaciones), p_op || ': una sola fila de clave');
    raise exception 'DESHACER';
  exception when raise_exception then
    if sqlerrm <> 'DESHACER' then raise exception '% (envoltorio): %', p_op, sqlerrm; end if;
  end;

  perform t.ok(v_filas_directa is distinct from v_antes, p_op || ': la llamada directa escribe algo');
  perform t.igual(t.ordenado(t.sin_ids(v_filas_una, v_conocidos)),
    t.ordenado(t.sin_ids(v_filas_directa, v_conocidos)), p_op || ': mismas filas que directo');
  perform t.igual(t.sin_ids(v_una, v_conocidos), t.sin_ids(v_directa, v_conocidos), p_op || ': misma respuesta');
  perform t.igual(v_filas_dos, v_filas_una, p_op || ': repetir no cambia nada');
  perform t.igual(v_dos, v_una, p_op || ': repetir devuelve lo mismo');
  insert into t.hechos values (p_op);
end $$;

create function t.it(p_producto text, p_cantidad int, p_lote text default null) returns jsonb
language sql stable as $$
  select jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'producto_id', t.id(p_producto), 'cantidad', p_cantidad, 'lote_id', t.id(p_lote))))
$$;

-- ── Botellas ─────────────────────────────────────────────────────────────
select t.caso('admin', 'crear_comprobante',
  format($q$select to_jsonb(public.crear_comprobante(150000, 'banco', null, %L, p_items := %L))$q$,
    t.hoy(), t.it('b250', 2, 'L1')),
  jsonb_build_object('p_monto_centavos', 150000, 'p_medio_pago', 'banco', 'p_imagen_path', null,
    'p_fecha', t.hoy(), 'p_items', t.it('b250', 2, 'L1')));

select t.caso('admin', 'crear_comprobante',
  format($q$select to_jsonb(public.crear_comprobante(p_monto_centavos := 150000, p_medio_pago := 'mercado_pago',
    p_imagen_path := 'a/inventado.jpg', p_fecha := null, p_nota := null, p_estado_ocr := 'corregido',
    p_ocr_monto_centavos := 150000, p_items := %L, p_permitir_negativo := true,
    p_cliente_id := %L, p_cobrado_centavos := 0))$q$, t.it('b500', 300), t.id('cli')),
  jsonb_build_object('p_monto_centavos', 150000, 'p_medio_pago', 'mercado_pago',
    'p_imagen_path', 'a/inventado.jpg', 'p_fecha', null, 'p_nota', null,
    'p_estado_ocr', 'corregido', 'p_ocr_monto_centavos', 150000,
    'p_items', t.it('b500', 300), 'p_permitir_negativo', true, 'p_cliente_id', t.id('cli'),
    'p_cobrado_centavos', 0));

select t.caso('admin', 'registrar_entrega_revendedor',
  format($q$select to_jsonb(public.registrar_entrega_revendedor(%L, 'entrega', %L, p_items := %L))$q$,
    t.id('rev'), t.hoy(), t.it('b250', 4, 'L2')),
  jsonb_build_object('p_vendedor_id', t.id('rev'), 'p_tipo', 'entrega', 'p_fecha', t.hoy(),
    'p_items', t.it('b250', 4, 'L2')));

select t.caso('admin', 'registrar_entrega_revendedor',
  format($q$select to_jsonb(public.registrar_entrega_revendedor(%L, 'devolucion', %L, 'Nota inventada', %L, false, null))$q$,
    t.id('rev'), t.hoy(), t.it('b250', 2, 'L1')),
  jsonb_build_object('p_vendedor_id', t.id('rev'), 'p_tipo', 'devolucion', 'p_fecha', t.hoy(),
    'p_nota', 'Nota inventada', 'p_items', t.it('b250', 2, 'L1'), 'p_permitir_negativo', false,
    'p_feria_id', null));

select t.caso('admin', 'registrar_egreso_manual',
  format($q$select to_jsonb(public.registrar_egreso_manual(%L, 'rotura', '[{"cantidad": 2, "lote_id": null}]'))$q$,
    t.id('b250')),
  jsonb_build_object('p_producto_id', t.id('b250'), 'p_motivo', 'rotura',
    'p_filas', '[{"cantidad": 2, "lote_id": null}]'::jsonb));

select t.caso('admin', 'crear_lote',
  format($q$select to_jsonb(public.crear_lote(%L, p_items := %L))$q$, t.hoy(), t.it('b250', 12)),
  jsonb_build_object('p_fecha', t.hoy(), 'p_items', t.it('b250', 12)));

select t.caso('admin', 'crear_lote',
  format($q$select to_jsonb(public.crear_lote(%L, null, %L, true, %L))$q$, t.hoy(), t.it('b250', 900), c.costos),
  jsonb_build_object('p_fecha', t.hoy(), 'p_nota', null, 'p_items', t.it('b250', 900),
    'p_permitir_negativo', true, 'p_costos', c.costos))
from (select jsonb_build_object('ganancia_pct', 25.5, 'transporte_pct', 8, 'dolar_centavos', 100000,
  'precio_litro_aceite_usd_centavos', 500, 'precios_incluyen_iva', false,
  'etiquetas', jsonb_build_array(jsonb_build_object('insumo_id', t.id('eti'), 'precio_unitario_centavos', 1234,
    'envio_unitario_centavos', null))) as costos) c;

select t.caso('rev', 'registrar_venta_revendedor',
  format($q$select to_jsonb(public.registrar_venta_revendedor(%L, 2, 500000, 'efectivo', %L))$q$, t.id('b250'), t.hoy()),
  jsonb_build_object('p_producto_id', t.id('b250'), 'p_cantidad', 2, 'p_precio_venta_centavos', 500000,
    'p_medio_pago', 'efectivo', 'p_fecha', t.hoy()));

select t.caso('admin', 'registrar_venta_coordinador',
  format($q$select to_jsonb(public.registrar_venta_coordinador(%L, %L, 2, %L, %L, null, %L))$q$,
    t.id('coord'), t.id('b250'), t.id('L1'), t.hoy(), '11111111-1111-4111-8111-111111111111'),
  jsonb_build_object('p_coordinador_id', t.id('coord'), 'p_producto_id', t.id('b250'), 'p_cantidad', 2,
    'p_lote_id', t.id('L1'), 'p_fecha', t.hoy(), 'p_nota', null,
    'p_grupo_id', '11111111-1111-4111-8111-111111111111'));

select t.caso('admin', 'feria_cargar_degustacion',
  format($q$select to_jsonb(public.feria_cargar_degustacion(%L, %L, %L, %L, null))$q$,
    t.id('F'), t.id('rev'), t.it('b250', 2), t.hoy()),
  jsonb_build_object('p_feria_id', t.id('F'), 'p_vendedor_id', t.id('rev'), 'p_items', t.it('b250', 2),
    'p_fecha', t.hoy(), 'p_nota', null));

select t.caso('admin', 'feria_crear',
  format($q$select to_jsonb(public.feria_crear('Feria inventada', null, %L, 'Nota', %L))$q$, t.hoy(), p.precios),
  jsonb_build_object('p_nombre', 'Feria inventada', 'p_lugar', null, 'p_fecha', t.hoy(), 'p_nota', 'Nota',
    'p_precios', p.precios))
from (select jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'precio_centavos', 123400)) as precios) p;

select t.caso('admin', 'ajustar_insumo',
  format($q$select to_jsonb(public.ajustar_insumo(%L, -2.125, 'Ajuste inventado'))$q$, t.id('eti')),
  jsonb_build_object('p_insumo_id', t.id('eti'), 'p_cantidad', -2.125, 'p_nota', 'Ajuste inventado'));

select t.caso('admin', 'registrar_compra_insumos_factura',
  format($q$select to_jsonb(public.registrar_compra_insumos_factura(%L, 'banco', %L))$q$, t.hoy(), l.lineas),
  jsonb_build_object('p_fecha', t.hoy(), 'p_medio_pago', 'banco', 'p_lineas', l.lineas))
from (select jsonb_build_array(jsonb_build_object('insumo_id', t.id('eti'), 'cantidad', 10.5,
  'precio_unitario_centavos', 333)) as lineas) l;

select t.caso('admin', 'registrar_compra_insumos_factura',
  format($q$select to_jsonb(public.registrar_compra_insumos_factura(%L, 'efectivo', %L, false, 10.5, 77, null, null, null))$q$,
    t.hoy(), l.lineas),
  jsonb_build_object('p_fecha', t.hoy(), 'p_medio_pago', 'efectivo', 'p_lineas', l.lineas,
    'p_precios_sin_iva', false, 'p_iva_pct', 10.5, 'p_envio_centavos', 77, 'p_nota', null,
    'p_imagen_path', null, 'p_total_esperado_centavos', null))
from (select jsonb_build_array(jsonb_build_object('insumo_id', t.id('eti'), 'cantidad', 3,
  'precio_unitario_centavos', 1000)) as lineas) l;

-- ── Plata y altas ────────────────────────────────────────────────────────
select t.caso('admin', 'registrar_deposito_cuenta',
  format($q$select to_jsonb(public.registrar_deposito_cuenta(%L, 'banco', 100, %L))$q$, t.id('coord'), t.hoy()),
  jsonb_build_object('p_tenedor_id', t.id('coord'), 'p_medio_pago', 'banco', 'p_monto_centavos', 100,
    'p_fecha', t.hoy()));

select t.caso('admin', 'registrar_deposito_cuenta',
  format($q$select to_jsonb(public.registrar_deposito_cuenta(%L, 'mercado_pago', 99999999, null, null, true))$q$,
    t.id('coord')),
  jsonb_build_object('p_tenedor_id', t.id('coord'), 'p_medio_pago', 'mercado_pago',
    'p_monto_centavos', 99999999, 'p_fecha', null, 'p_nota', null, 'p_permitir_negativo', true));

select t.caso('coord', 'informar_deposito_cuenta',
  $q$select to_jsonb(public.informar_deposito_cuenta('banco', 100))$q$,
  '{"p_medio_pago": "banco", "p_monto_centavos": 100}');

select t.caso('rev', 'informar_pago_revendedor',
  format($q$select to_jsonb(public.informar_pago_revendedor(2500, 'efectivo', %L))$q$, t.hoy()),
  jsonb_build_object('p_monto_centavos', 2500, 'p_medio_pago', 'efectivo', 'p_fecha', t.hoy()));

select t.caso('rev', 'informar_pago_revendedor',
  format($q$select to_jsonb(public.informar_pago_revendedor(2500, 'banco', %L, %L, null))$q$,
    t.hoy(), 'revendedores/' || t.id('rev') || '/inventado.jpg'),
  jsonb_build_object('p_monto_centavos', 2500, 'p_medio_pago', 'banco', 'p_fecha', t.hoy(),
    'p_imagen_path', 'revendedores/' || t.id('rev') || '/inventado.jpg', 'p_nota', null));

select t.caso('admin', 'crear_gasto',
  format($q$select to_jsonb(public.crear_gasto(4321, %L, 'banco', %L))$q$, t.id('cat'), t.hoy()),
  jsonb_build_object('p_monto_centavos', 4321, 'p_categoria_id', t.id('cat'), 'p_medio_pago', 'banco',
    'p_fecha', t.hoy()));

select t.caso('admin', 'crear_gasto',
  format($q$select to_jsonb(public.crear_gasto(4321, %L, 'efectivo', null, 'Nota', null, %L, %L))$q$,
    t.id('cat'), t.id('L1'), t.id('b250')),
  jsonb_build_object('p_monto_centavos', 4321, 'p_categoria_id', t.id('cat'), 'p_medio_pago', 'efectivo',
    'p_fecha', null, 'p_nota', 'Nota', 'p_imagen_path', null, 'p_lote_id', t.id('L1'),
    'p_producto_id', t.id('b250')));

select t.caso('admin', 'registrar_pago_lote',
  format($q$select to_jsonb(public.registrar_pago_lote(%L, %L, %L))$q$, t.id('L2'), t.hoy(), p.pagos),
  jsonb_build_object('p_lote_id', t.id('L2'), 'p_fecha', t.hoy(), 'p_pagos', p.pagos))
from (select '[{"medio_pago": "banco", "monto_centavos": 100, "concepto": "transporte"},
  {"medio_pago": "efectivo", "monto_centavos": 50, "concepto": null}]'::jsonb as pagos) p;

select t.caso('admin', 'registrar_cobro',
  format($q$select to_jsonb(public.registrar_cobro(%L, 100, 'banco', %L))$q$, t.id('venta'), t.hoy()),
  jsonb_build_object('p_comprobante_id', t.id('venta'), 'p_monto_centavos', 100, 'p_medio_pago', 'banco',
    'p_fecha', t.hoy()));

select t.caso('admin', 'crear_ajuste_caja',
  $q$select to_jsonb(public.crear_ajuste_caja('banco', -500, 'Ajuste inventado'))$q$,
  '{"p_medio_pago": "banco", "p_monto_centavos": -500, "p_nota": "Ajuste inventado"}');

select t.caso('admin', 'crear_ajuste_caja',
  format($q$select to_jsonb(public.crear_ajuste_caja('efectivo', 500, 'Ajuste', %L))$q$, t.hoy() - 3),
  jsonb_build_object('p_medio_pago', 'efectivo', 'p_monto_centavos', 500, 'p_nota', 'Ajuste',
    'p_fecha', t.hoy() - 3));

select t.caso('admin', 'crear_deuda',
  format($q$select to_jsonb(public.crear_deuda('Otra deuda', 'USD', 900, %L))$q$, t.hoy()),
  jsonb_build_object('p_descripcion', 'Otra deuda', 'p_moneda', 'USD', 'p_monto_centavos', 900, 'p_fecha', t.hoy()));

select t.caso('admin', 'registrar_pago_deuda',
  format($q$select to_jsonb(public.registrar_pago_deuda(%L, 70000, 'banco', %L))$q$, t.id('deuda'), t.hoy()),
  jsonb_build_object('p_deuda_id', t.id('deuda'), 'p_monto_centavos', 70000, 'p_medio_pago', 'banco',
    'p_fecha', t.hoy()));

select t.caso('admin', 'registrar_pago_deuda',
  format($q$select to_jsonb(public.registrar_pago_deuda(%L, 100, 'efectivo', null, 150000, null))$q$, t.id('deudausd')),
  jsonb_build_object('p_deuda_id', t.id('deudausd'), 'p_monto_centavos', 100, 'p_medio_pago', 'efectivo',
    'p_fecha', null, 'p_monto_caja_centavos', 150000, 'p_nota', null));

select t.caso('admin', 'crear_cliente',
  $q$select to_jsonb(public.crear_cliente('  Persona Inventada '))$q$,
  '{"p_nombre": "  Persona Inventada "}');

select t.caso('admin', 'crear_cliente',
  $q$select to_jsonb(public.crear_cliente('Persona Inventada', '000', null, '', 'Nota'))$q$,
  '{"p_nombre": "Persona Inventada", "p_telefono": "000", "p_direccion": null, "p_email": "", "p_nota": "Nota"}');

select t.caso('admin', 'crear_material',
  $q$select to_jsonb(public.crear_material('Título inventado', null, 3, false))$q$,
  '{"p_titulo": "Título inventado", "p_cuerpo": null, "p_orden": 3, "p_publicado": false}');

select t.caso('admin', 'crear_insumo',
  $q$select to_jsonb(public.crear_insumo('Insumo nuevo', 'etiqueta', 'unidad'))$q$,
  '{"p_nombre": "Insumo nuevo", "p_tipo": "etiqueta", "p_unidad": "unidad"}');

select t.caso('admin', 'crear_insumo',
  $q$select to_jsonb(public.crear_insumo('Insumo con umbral', 'etiqueta', 'unidad', 2.5))$q$,
  '{"p_nombre": "Insumo con umbral", "p_tipo": "etiqueta", "p_unidad": "unidad", "p_umbral_minimo": 2.5}');

select t.caso('admin', 'crear_categoria_gasto',
  $q$select to_jsonb(public.crear_categoria_gasto('Categoría inventada'))$q$,
  '{"p_nombre": "Categoría inventada"}');

-- Con los costos originales completos (los deja `crear_lote` con costos).
do $$
declare v_costos jsonb;
begin
  perform t.como('admin');
  v_costos := jsonb_build_object('transporte_pct', 8, 'dolar_centavos', 100000, 'precio_litro_aceite_usd_centavos', 500,
    'envases', jsonb_build_array(jsonb_build_object('producto_id', t.id('b500'), 'precio_unitario_centavos', 700)));
  insert into t.ids (alias, id) select 'L3',
    (public.crear_lote(t.hoy(), null, t.it('b500', 10), true, v_costos)->>'lote_id')::uuid;
end $$;

select t.caso('admin', 'actualizar_costo_lote_vigente',
  format($q$select to_jsonb(public.actualizar_costo_lote_vigente(%L, %L))$q$, t.id('L3'), c.costos),
  jsonb_build_object('p_lote_id', t.id('L3'), 'p_costos', c.costos))
from (select jsonb_build_object('transporte_pct', 10, 'dolar_centavos', 120000, 'precio_litro_aceite_usd_centavos', 500,
  'envases', jsonb_build_array(jsonb_build_object('producto_id', t.id('b500'), 'precio_unitario_centavos', 900))) as costos) c;

-- ── Están las de la lista, todas y ninguna más ───────────────────────────
select t.igual(
  (select jsonb_agg(distinct op order by op) from t.hechos),
  (select jsonb_agg(m[1] order by m[1]) from pg_proc p,
    regexp_matches(substring(p.prosrc from 'c_operaciones constant text\[\] := array\[(.*?)\];'), '''([a-z_]+)''', 'g') m
   where p.oid = 'public.guardar_una_vez(uuid, text, jsonb)'::regprocedure),
  'cada operación de la lista tiene su caso');
select t.ok((select count(distinct op) = 24 from t.hechos), 'son 24');
