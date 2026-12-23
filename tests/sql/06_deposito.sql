-- 0098 y 0099, sin concurrencia (la concurrencia va en 05 y 07).
--
-- El primer bloque es "igual que antes": también tiene que pasar contra las
-- funciones anteriores (HASTA=0097). El segundo es lo nuevo, incluidos los
-- `faltantes` de la 0101.

-- Detail vacío: `t.error` sin detail no lo mira.
create function t.sin_detail(p_sql text) returns void language plpgsql as $$
declare v_det text;
begin
  begin
    execute p_sql;
    raise exception 'NO_FALLO';
  exception when others then
    get stacked diagnostics v_det = pg_exception_detail;
  end;
  perform t.ok(coalesce(v_det, '') = '', 'sin detail: ' || p_sql);
end $$;

create function t.items(p_cantidad int, p_lote text default null, p_producto text default 'b250')
returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'producto_id', t.id(p_producto), 'cantidad', p_cantidad, 'lote_id', t.id(p_lote))))
$$;

create function t.q_crear(p_monto bigint, p_items jsonb, p_cobrado bigint default null,
  p_cliente uuid default null, p_forzar boolean default false) returns text language sql as $$
  select format('select public.crear_comprobante(%s, ''efectivo'', null, t.hoy(), null, ''no_intentado'', null, %L::jsonb, %L, %L::uuid, %L::bigint)',
    p_monto, p_items, p_forzar, p_cliente, p_cobrado)
$$;

create function t.q_editar(p_id uuid, p_monto bigint, p_items jsonb, p_cobrado bigint default null,
  p_cliente uuid default null) returns text language sql as $$
  select format('select public.actualizar_comprobante(%L, %s, ''efectivo'', null, t.hoy(), null, ''no_intentado'', null, %L::jsonb, false, %L::uuid, %L::bigint)',
    p_id, p_monto, p_items, p_cliente, p_cobrado)
$$;

create function t.q_egreso(p_filas jsonb, p_resto text default '') returns text language sql as $$
  select format('select public.registrar_egreso_manual(t.id(''b250''), ''rotura'', %L::jsonb%s)', p_filas, p_resto)
$$;

create function t.fila(p_cantidad int, p_lote text default null) returns jsonb language sql stable as $$
  select jsonb_build_object('cantidad', p_cantidad, 'lote_id', t.id(p_lote))
$$;

create function t.venta_directa(p_alias text, p_monto bigint, p_cobrado bigint, p_cliente uuid)
returns uuid language plpgsql as $$
declare v_res json;
begin
  perform t.como('admin');
  execute t.q_crear(p_monto, t.items(1, 'L1'), p_cobrado, p_cliente) into v_res;
  insert into t.ids (alias, id) values (p_alias, (v_res->>'comprobante_id')::uuid);
  return t.id(p_alias);
end $$;

create function t.falta(p_lote text, p_disponible int) returns jsonb language sql stable as $$
  select jsonb_build_object('lote_id', t.id(p_lote), 'disponible', p_disponible)
$$;

-- Desde la 0103 entrega, venta y edición suman `faltantes` al detalle de antes.
create function t.con_faltantes(p jsonb) returns jsonb language sql stable as $$
  select p || jsonb_build_object('faltantes', jsonb_build_array(jsonb_build_object(
    'tipo', case when p ? 'lote_id' then 'lote' else 'total' end,
    'producto_id', p->'producto_id',
    'producto', (select nombre from productos where id = (p->>'producto_id')::uuid),
    'lote_id', p->'lote_id', 'disponible', p->'disponible')))
$$;

-- ══ IGUAL QUE ANTES ══════════════════════════════════════════════════════
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 8, 4, 0);
insert into clientes (nombre) values ('Cliente Prueba');
select t.como('admin');

-- Entrega y devolución.
select t.error(format('select t.entrega(''rev'', %L::jsonb)', t.items(11, 'L1')), 'STOCK_LOTE_INSUFICIENTE',
  t.con_faltantes(jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 10)));
select t.error(format('select t.entrega(''rev'', %L::jsonb)', t.items(15)), 'STOCK_INSUFICIENTE',
  t.con_faltantes(jsonb_build_object('producto', (select nombre from productos where id = t.id('b250')),
    'producto_id', t.id('b250'), 'disponible', 14)));
create temp table e as select t.entrega('rev', t.items(3, 'L1')) as id;
select t.ok(t.stock('L1', 'b250') = 7, 'entrega descuenta');
select t.error(format('select t.devolucion(''rev'', %L::jsonb)', t.items(4, 'L1')), 'DEVOLUCION_EXCEDE_PEDIDO',
  jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 3));
select t.error(format('select t.devolucion(''rev'', %L::jsonb)', t.items(1)), 'LOTE_REQUERIDO',
  jsonb_build_object('producto_id', t.id('b250')));
select t.devolucion('rev', t.items(3, 'L1'));
select t.entrega('rev', t.items(11, 'L1'), 0, 'entrega', null, true);
select t.ok(t.stock('L1', 'b250') = 0, 'forzada pasa');
rollback;

begin;
select t.lote('L1', 10, 10, 0);
insert into clientes (nombre) values ('Cliente Prueba');
select t.como('admin');

-- Venta directa: crear.
select t.error(t.q_crear(1000, t.items(11, 'L1')), 'STOCK_LOTE_INSUFICIENTE',
  t.con_faltantes(jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 10)));
select t.error(t.q_crear(1000, t.items(11)), 'STOCK_INSUFICIENTE',
  t.con_faltantes(jsonb_build_object('producto', (select nombre from productos where id = t.id('b250')),
    'producto_id', t.id('b250'), 'disponible', 10)));
select t.error(t.q_crear(1000, t.items(1, 'L1'), 1001), 'COBRADO_INVALIDO');
select t.sin_detail(t.q_crear(1000, t.items(1, 'L1'), 1001));
select t.error(t.q_crear(1000, t.items(1, 'L1'), 500), 'CREDITO_REQUIERE_CLIENTE');

-- Venta directa: editar y cobrar.
create temp table v as select t.venta_directa('v1', 1000, 400, (select id from clientes)) as id;
select t.como('admin');
select t.error(t.q_editar(id, 1000, t.items(11, 'L1'), 400, (select id from clientes)), 'STOCK_LOTE_INSUFICIENTE',
  t.con_faltantes(jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 10))) from v;
select t.error(t.q_editar(id, 1000, t.items(11), 400, (select id from clientes)), 'STOCK_INSUFICIENTE',
  t.con_faltantes(jsonb_build_object('producto', (select nombre from productos where id = t.id('b250')),
    'producto_id', t.id('b250'), 'disponible', 10))) from v;
select t.error(t.q_editar(id, 300, t.items(1, 'L1'), null, (select id from clientes)), 'MONTO_MENOR_A_COBRADO') from v;
select t.error(t.q_editar(id, 1000, t.items(1, 'L1'), 1001), 'COBRADO_INVALIDO') from v;
select t.sin_detail(t.q_editar(id, 1000, t.items(1, 'L1'), 1001)) from v;
select t.error(t.q_editar(id, 1000, t.items(1, 'L1'), 500), 'CREDITO_REQUIERE_CLIENTE') from v;
select t.error(t.q_editar(gen_random_uuid(), 1000, t.items(1, 'L1')), 'COMPROBANTE_NO_ENCONTRADO');

select t.error(format('select public.registrar_cobro(%L, 601, ''efectivo'', t.hoy())', id), 'COBRO_EXCEDE_DEUDA',
  '{"deuda": 600}') from v;
select t.error(format('select public.registrar_cobro(%L, 1, ''efectivo'', t.hoy())', gen_random_uuid()),
  'COMPROBANTE_NO_ENCONTRADO');
select t.error(format('select public.registrar_cobro(%L, 0, ''efectivo'', t.hoy())', id), 'MONTO_INVALIDO') from v;
select public.registrar_cobro(id, 600, 'efectivo', t.hoy()) from v;
select t.ok((select deuda_centavos = 0 from v_saldo_comprobante s join v on v.id = s.comprobante_id), 'cobrada');

-- Salida manual sin el parámetro: como siempre, puede dejar en negativo.
select t.error(t.q_egreso(jsonb_build_array(t.fila(0))), 'CANTIDAD_INVALIDA');
select t.error(t.q_egreso('[]'), 'FILAS_INVALIDAS');
select t.error(t.q_egreso('[{"cantidad":1,"lote_id":"x"}]'), 'FILAS_INVALIDAS');
select t.error(t.q_egreso(jsonb_build_array(jsonb_build_object('cantidad', 1, 'lote_id', gen_random_uuid()))),
  'LOTE_NO_ENCONTRADO');
select t.error('select public.registrar_egreso_manual(t.id(''b250''), ''nada'', ''[]'')', 'MOTIVO_INVALIDO');
select t.error('select public.registrar_egreso_manual(gen_random_uuid(), ''rotura'', ''[]'')', 'PRODUCTO_NO_ENCONTRADO');
select t.ok(json_array_length(public.registrar_egreso_manual(
  t.id('b250'), 'rotura', jsonb_build_array(t.fila(8, 'L1'), t.fila(5)), '  nota  ')->'ids') = 2, 'dos movimientos');
select t.ok((select stock = -4 from v_stock_actual where producto_id = t.id('b250')), 'quedó en negativo');
select t.ok((select count(*) = 2 and bool_and(nota = 'nota' and motivo = 'rotura' and tipo = 'egreso')
  from movimientos_stock where comprobante_id is null and entrega_id is null and tipo = 'egreso'), 'filas guardadas');
rollback;

-- ══ NUEVO ════════════════════════════════════════════════════════════════
-- Salida manual con control.
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 8, 4, 0);
select t.lote('L5', 6, 0, 5);
select t.como('admin');
create temp table p as select nombre from productos where id = t.id('b250');

-- El total alcanza y el pedido no.
select t.error(t.q_egreso(jsonb_build_array(t.fila(11, 'L1')), ', null, false'), 'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 10,
    'faltantes', jsonb_build_array(t.falta('L1', 10))));
-- null se toma como false.
select t.error(t.q_egreso(jsonb_build_array(t.fila(11, 'L1')), ', null, null'), 'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 10,
    'faltantes', jsonb_build_array(t.falta('L1', 10))));
-- El mismo pedido en dos filas se suma.
select t.error(t.q_egreso(jsonb_build_array(t.fila(6, 'L1'), t.fila(5, 'L1')), ', null, false'),
  'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 10,
    'faltantes', jsonb_build_array(t.falta('L1', 10))));
-- Pedido sin ese tamaño: 0.
select t.error(t.q_egreso(jsonb_build_array(t.fila(1, 'L5')), ', null, false'), 'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L5'), 'producto_id', t.id('b250'), 'disponible', 0,
    'faltantes', jsonb_build_array(t.falta('L5', 0))));
-- Total primero; las filas sin pedido entran en el total.
select t.error(t.q_egreso(jsonb_build_array(t.fila(15, 'L1')), ', null, false'), 'STOCK_INSUFICIENTE',
  jsonb_build_object('producto', (select nombre from p), 'producto_id', t.id('b250'), 'disponible', 14));
select t.error(t.q_egreso(jsonb_build_array(t.fila(10, 'L1'), t.fila(5)), ', null, false'), 'STOCK_INSUFICIENTE',
  jsonb_build_object('producto', (select nombre from p), 'producto_id', t.id('b250'), 'disponible', 14));
-- Las validaciones van antes que el stock.
select t.error(t.q_egreso(jsonb_build_array(t.fila(99), t.fila(0)), ', null, false'), 'CANTIDAD_INVALIDA');

-- Justo lo que hay.
select public.registrar_egreso_manual(t.id('b250'), 'regalo',
  jsonb_build_array(t.fila(6, 'L1'), t.fila(4, 'L1'), t.fila(4)), null, false);
select t.ok((select stock = 0 from v_stock_actual where producto_id = t.id('b250')), 'queda en 0');

-- Con true (o sin mandarlo) sigue pudiendo quedar en negativo, y el
-- disponible negativo se informa tal cual.
select public.registrar_egreso_manual(t.id('b250'), 'otro', jsonb_build_array(t.fila(2, 'L5')), null, true);
select t.ok((select stock = -2 from v_stock_actual where producto_id = t.id('b250')), 'con true pasa');
select t.error(t.q_egreso(jsonb_build_array(t.fila(1)), ', null, false'), 'STOCK_INSUFICIENTE',
  jsonb_build_object('producto', (select nombre from p), 'producto_id', t.id('b250'), 'disponible', -2));
select public.registrar_egreso_manual(t.id('b250'), 'otro', jsonb_build_array(t.fila(1)));
rollback;

-- Salida manual: se nombran todos los pedidos que no alcanzan (0101).
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 8, 4, 0);
select t.lote('L3', 6, 2, 0);
select t.lote('L4', 4, 100, 0);
select t.como('admin');

-- Dos cortos y uno que alcanza.
select t.error(t.q_egreso(jsonb_build_array(t.fila(11, 'L1'), t.fila(5, 'L2'), t.fila(1, 'L4')), ', null, false'),
  'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 10,
    'faltantes', jsonb_build_array(t.falta('L1', 10), t.falta('L2', 4))));
-- Tres, en el orden en que aparecen las filas; el mismo pedido se suma.
select t.error(t.q_egreso(jsonb_build_array(
    t.fila(2, 'L3'), t.fila(11, 'L1'), t.fila(1, 'L4'), t.fila(5, 'L2'), t.fila(1, 'L3')), ', null, false'),
  'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L3'), 'producto_id', t.id('b250'), 'disponible', 2,
    'faltantes', jsonb_build_array(t.falta('L3', 2), t.falta('L1', 10), t.falta('L2', 4))));
-- Uno solo, que no es el de la primera fila.
select t.error(t.q_egreso(jsonb_build_array(t.fila(1, 'L1'), t.fila(5, 'L2')), ', null, false'),
  'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L2'), 'producto_id', t.id('b250'), 'disponible', 4,
    'faltantes', jsonb_build_array(t.falta('L2', 4))));
-- Si no alcanza el total, gana el total y no hay `faltantes`.
select t.error(t.q_egreso(jsonb_build_array(t.fila(11, 'L1'), t.fila(200, 'L2')), ', null, false'),
  'STOCK_INSUFICIENTE',
  jsonb_build_object('producto', (select nombre from productos where id = t.id('b250')),
    'producto_id', t.id('b250'), 'disponible', 116));
rollback;

-- Editar una venta con cobros aparte.
begin;
select t.lote('L1', 10, 20, 0);
insert into clientes (nombre) values ('Cliente Prueba');
create temp table c as select id from clientes;
create temp table v as select t.venta_directa('v1', 1000, 0, (select id from c)) as id;
select t.como('admin');
select public.registrar_cobro(id, 1000, 'efectivo', t.hoy()) from v;

select t.error(t.q_editar(id, 1000, t.items(1, 'L1'), 1000, (select id from c)), 'COBRADO_INVALIDO',
  '{"cobros_centavos": 1000, "maximo_centavos": 0}') from v;
select t.error(t.q_editar(id, 1200, t.items(1, 'L1'), 201, (select id from c)), 'COBRADO_INVALIDO',
  '{"cobros_centavos": 1000, "maximo_centavos": 200}') from v;
select t.error(t.q_editar(id, 999, t.items(1, 'L1'), 0, (select id from c)), 'MONTO_MENOR_A_COBRADO') from v;
select t.error(t.q_editar(id, 999, t.items(1, 'L1'), null, (select id from c)), 'MONTO_MENOR_A_COBRADO') from v;
-- El máximo justo pasa.
select public.actualizar_comprobante(id, 1200, 'efectivo', null, t.hoy(), null, 'no_intentado', null,
  t.items(1, 'L1'), false, (select id from c), 200) from v;
select t.ok((select cobrado_total_centavos = 1200 and deuda_centavos = 0 from v_saldo_comprobante), 'máximo justo');
-- Sin mandar "cobrado": igual que antes.
select public.actualizar_comprobante(id, 1500, 'efectivo', null, t.hoy(), null, 'no_intentado', null,
  t.items(1, 'L1'), false, (select id from c)) from v;
select t.ok((select cobrado_total_centavos = 1200 and deuda_centavos = 300 from v_saldo_comprobante), 'sin cobrado');
rollback;

-- Bajar monto y cobrado en un solo guardado.
begin;
select t.lote('L1', 10, 20, 0);
insert into clientes (nombre) values ('Cliente Prueba');
create temp table c as select id from clientes;
create temp table v as select t.venta_directa('v1', 1000, 600, (select id from c)) as id;
create temp table w as select t.venta_directa('v2', 1000, 1000, (select id from c)) as id;
select t.como('admin');
select public.registrar_cobro(id, 400, 'efectivo', t.hoy()) from v;
select public.actualizar_comprobante(id, 900, 'efectivo', null, t.hoy(), null, 'no_intentado', null,
  t.items(1, 'L1'), false, (select id from c), 500) from v;
select t.ok((select cobrado_total_centavos = 900 and deuda_centavos = 0
  from v_saldo_comprobante s join v on v.id = s.comprobante_id), 'baja con cobros');
select public.actualizar_comprobante(id, 800, 'efectivo', null, t.hoy(), null, 'no_intentado', null,
  t.items(1, 'L1'), false, null, 800) from w;
select t.ok((select cobrado_total_centavos = 800 and deuda_centavos = 0
  from v_saldo_comprobante s join w on w.id = s.comprobante_id), 'baja sin cobros');
rollback;

-- ── Firmas y permisos ────────────────────────────────────────────────────
begin;
select t.lote('L1', 10, 10, 0);
select t.como('admin');

select t.igual(to_jsonb((select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = f)),
  '1', 'una sola firma de ' || f)
from unnest(array['registrar_entrega_revendedor', 'crear_comprobante', 'actualizar_comprobante',
  'registrar_egreso_manual', 'registrar_cobro']) f;

select t.ok(prosecdef and proconfig = array['search_path=public']
    and has_function_privilege('authenticated', oid, 'execute')
    and has_function_privilege('service_role', oid, 'execute')
    and not has_function_privilege('anon', oid, 'execute')
    and not exists (select 1 from aclexplode(proacl) a where a.grantee = 0), 'permisos de ' || proname)
from pg_proc where pronamespace = 'public'::regnamespace and proname in ('registrar_entrega_revendedor',
  'crear_comprobante', 'actualizar_comprobante', 'registrar_egreso_manual', 'registrar_cobro');

select t.ok(pg_get_function_arguments(oid) like '%p_permitir_negativo boolean DEFAULT true', 'default true')
from pg_proc where pronamespace = 'public'::regnamespace and proname = 'registrar_egreso_manual';

create temp table q as select unnest(array[
  t.q_egreso(jsonb_build_array(t.fila(1, 'L1')), ', null, false'),
  format('select public.registrar_cobro(%L, 1, ''efectivo'', current_date)', gen_random_uuid()),
  format('select public.registrar_entrega_revendedor(%L, ''entrega'', current_date, null, %L::jsonb)', t.id('rev2'), t.items(1, 'L1')),
  t.q_crear(1000, t.items(1, 'L1')),
  t.q_editar(gen_random_uuid(), 1000, t.items(1, 'L1'))
]) as sql;
grant select on q to authenticated, anon;

-- Revendedora y coordinadora (que no es la encargada de rev2).
do $$
declare
  quien text;
  q_sql text;
  v_msg text;
begin
  foreach quien in array array['rev', 'coord'] loop
    perform t.como(quien);
    set local role authenticated;
    for q_sql in select sql from q loop
      begin
        execute q_sql;
        v_msg := 'NO_FALLO';
      exception when others then
        v_msg := sqlerrm;
      end;
      perform t.ok(v_msg = 'NO_AUTORIZADO', quien || ': ' || q_sql || ' -> ' || v_msg);
    end loop;
    reset role;
  end loop;
end $$;

do $$
declare
  q_sql text;
  v_estado text;
begin
  perform t.como('nadie');
  set local role anon;
  for q_sql in select sql from q loop
    begin
      execute q_sql;
      v_estado := 'NO_FALLO';
    exception when others then
      v_estado := sqlstate;
    end;
    perform t.ok(v_estado = '42501', 'anon: ' || q_sql || ' -> ' || v_estado);
  end loop;
  reset role;
end $$;

-- Admin con el rol real.
select t.como('admin');
set local role authenticated;
select public.registrar_egreso_manual(t.id('b250'), 'rotura', jsonb_build_array(t.fila(1, 'L1')), null, false);
reset role;
select t.ok(t.stock('L1', 'b250') = 9, 'admin autorizado');
rollback;
