-- 0102_guardar_una_vez.sql
--
-- Repetir un guardado no lo carga dos veces. La app manda una clave por cada
-- cosa que se quiere guardar y llama a `guardar_una_vez`, que ejecuta la
-- función pedida una sola vez por clave y guarda lo que devolvió. No cambia
-- ninguna función existente: la app vieja sigue llamándolas directo.
--
-- Errores propios: NO_AUTORIZADO (42501, sin sesión), CLAVE_INVALIDA (sin
-- clave, o de otra persona u otra operación), ARGS_INVALIDOS (no es un objeto,
-- tiene un parámetro que la función no tiene o le falta uno obligatorio),
-- OPERACION_INVALIDA (fuera de la lista) y OPERACION_YA_GUARDADA (la clave ya
-- guardó otra cosa). Los errores de la función salen tal cual y deshacen
-- también la clave, así el reintento corregido funciona.
--
-- Se guarda el hash del pedido y no el pedido, para no copiar datos
-- personales. No hay limpieza automática.
--
-- Vuelta atrás: la app vuelve a llamar directo; tabla y función pueden quedar.

create table public.operaciones (
  clave uuid primary key,
  user_id uuid not null,
  operacion text not null,
  pedido_hash text not null,
  respuesta jsonb,
  created_at timestamptz not null default now()
);

alter table public.operaciones enable row level security;
revoke all on table public.operaciones from public, anon, authenticated;

create function public.guardar_una_vez(p_clave uuid, p_operacion text, p_args jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path = public
as $function$
declare
  -- Lo único que se puede ejecutar por acá. Impide llegar a funciones internas.
  c_operaciones constant text[] := array[
    'crear_comprobante', 'registrar_entrega_revendedor', 'registrar_egreso_manual',
    'crear_lote', 'registrar_venta_revendedor', 'registrar_venta_coordinador',
    'feria_cargar_degustacion', 'feria_crear', 'ajustar_insumo',
    'registrar_compra_insumos_factura',
    'registrar_deposito_cuenta', 'informar_deposito_cuenta', 'informar_pago_revendedor',
    'crear_gasto', 'registrar_pago_lote', 'registrar_cobro', 'crear_ajuste_caja',
    'crear_deuda', 'registrar_pago_deuda', 'crear_cliente', 'crear_material',
    'crear_insumo', 'crear_categoria_gasto', 'actualizar_costo_lote_vigente'
  ];
  v_user uuid := auth.uid();
  v_hash text;
  v_fila record;
  v_funciones int;
  v_funcion record;
  v_parametros text[];
  v_args text;
  v_columnas text;
  v_sql text;
  v_respuesta jsonb;
begin
  if v_user is null then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if p_clave is null then
    raise exception 'CLAVE_INVALIDA';
  end if;
  if jsonb_typeof(p_args) is distinct from 'object' then
    raise exception 'ARGS_INVALIDOS';
  end if;
  if p_operacion is null or not (p_operacion = any(c_operaciones)) then
    raise exception 'OPERACION_INVALIDA';
  end if;

  -- "Guardar igual" es el mismo pedido, y la lectura de la foto puede terminar
  -- entre un intento y otro sin que nadie haya editado.
  v_hash := md5((p_args - 'p_permitir_negativo' - 'p_estado_ocr' - 'p_ocr_monto_centavos')::text);

  -- Lo primero que escribe o bloquea: quien espera una clave repetida no
  -- retiene ningún candado de las funciones.
  insert into public.operaciones (clave, user_id, operacion, pedido_hash)
  values (p_clave, v_user, p_operacion, v_hash)
  on conflict (clave) do nothing;

  if not found then
    select user_id, operacion, pedido_hash, respuesta into v_fila
    from public.operaciones where clave = p_clave;

    if v_fila.user_id is distinct from v_user or v_fila.operacion is distinct from p_operacion then
      raise exception 'CLAVE_INVALIDA';
    end if;
    if v_fila.pedido_hash is distinct from v_hash then
      raise exception 'OPERACION_YA_GUARDADA';
    end if;

    -- Del cliente se guarda solo el id: se relee la fila.
    if p_operacion = 'crear_cliente' then
      -- La función lo controla al ejecutarse; releer la ficha, también.
      if not public.es_admin() then
        raise exception 'NO_AUTORIZADO' using errcode = '42501';
      end if;
      select to_jsonb(c) into v_respuesta
      from public.clientes c where c.id = (v_fila.respuesta->>'id')::uuid;
      if not found then
        raise exception 'OPERACION_YA_GUARDADA';
      end if;
      return v_respuesta;
    end if;
    return v_fila.respuesta;
  end if;

  select count(*) into v_funciones
  from pg_proc
  where pronamespace = current_schema()::regnamespace and proname = p_operacion;
  if v_funciones <> 1 then
    raise exception 'OPERACION_INVALIDA';
  end if;

  select pronargs, pronargdefaults, proargnames, proargtypes into v_funcion
  from pg_proc
  where pronamespace = current_schema()::regnamespace and proname = p_operacion;

  v_parametros := coalesce(v_funcion.proargnames[1:v_funcion.pronargs], '{}');

  -- Ni de más ni, de los obligatorios, de menos.
  if exists (select 1 from jsonb_object_keys(p_args) k where not (k = any(v_parametros)))
     or exists (
       select 1 from unnest(v_parametros[1:v_funcion.pronargs - v_funcion.pronargdefaults]) n
       where not (p_args ? n)
     ) then
    raise exception 'ARGS_INVALIDOS';
  end if;

  -- Solo los parámetros que vinieron: los demás toman su default. Nombres y
  -- tipos salen del catálogo, nunca del pedido.
  select
    string_agg(format('%1$I => r.%1$I', v_parametros[i]), ', ' order by i),
    string_agg(format('%I %s', v_parametros[i], format_type(v_funcion.proargtypes[i - 1], null)), ', ' order by i)
  into v_args, v_columnas
  from generate_subscripts(v_parametros, 1) i
  where p_args ? v_parametros[i];

  if v_args is null then
    v_sql := format('select to_jsonb(%I.%I())', current_schema(), p_operacion);
  else
    v_sql := format(
      'select to_jsonb(%I.%I(%s)) from jsonb_to_record($1) as r(%s)',
      current_schema(), p_operacion, v_args, v_columnas
    );
  end if;

  execute v_sql into v_respuesta using p_args;

  update public.operaciones
  set respuesta = case
    when p_operacion = 'crear_cliente' then jsonb_build_object('id', v_respuesta->'id')
    else v_respuesta
  end
  where clave = p_clave;

  return v_respuesta;
end;
$function$;

revoke all on function public.guardar_una_vez(uuid, text, jsonb) from public, anon, service_role;
grant execute on function public.guardar_una_vez(uuid, text, jsonb) to authenticated;
