# Dos sesiones a la vez con la misma clave (lo corre scripts/sql/probar.sh). La
# primera deja la transacción abierta; la segunda espera y recién después
# responde. Siempre queda una sola carga.
set -uo pipefail

psql_() { "$PSQL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

psql_ -c "select t.lote('L1', 10, 100, 0)" >/dev/null
fallas=0
como="select t.como('admin')"

venta() { # $1: clave, $2: cantidad
  echo "select public.guardar_una_vez('$1', 'crear_comprobante', jsonb_build_object(
    'p_monto_centavos', 1000, 'p_medio_pago', 'banco', 'p_imagen_path', null, 'p_fecha', t.hoy(),
    'p_items', jsonb_build_array(t.r('b250', 'L1', $2))))->>'comprobante_id'"
}
ventas() { psql_ -c "select count(*) from comprobantes"; }

# $1: nombre, $2: SQL de la primera, $3: cómo termina, $4: SQL de la segunda
carrera() {
  local inicio
  psql_ -c "begin" -c "$como" -c "$2" -c "select pg_sleep(3)" -c "$3" >"$tmp" 2>&1 &
  local pid=$!
  sleep 1
  inicio=$(date +%s)
  salida="$(psql_ -c "$como" -c "$4" 2>&1 | tr '\n' ' ')"
  [[ $(($(date +%s) - inicio)) -ge 1 ]] || { echo "$1: la segunda no esperó"; fallas=$((fallas + 1)); }
  wait "$pid" || { echo "$1: falló la primera: $(cat "$tmp")"; fallas=$((fallas + 1)); }
}
esperar() { [[ "$2" == *"$3"* ]] || { echo "$1: esperado '$3', salió '$2'"; fallas=$((fallas + 1)); }; }
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

k=11111111-1111-4111-8111-111111111111
carrera "mismo pedido" "$(venta $k 1)" commit "$(venta $k 1)"
id="$(psql_ -c "select id from comprobantes")"
esperar "mismo pedido (respuesta)" "$salida" "$id"
esperar "mismo pedido (primera)" "$(cat "$tmp")" "$id"
esperar "mismo pedido (ventas)" "$(ventas)" 1

carrera "pedido distinto" "$(venta 22222222-2222-4222-8222-222222222222 1)" commit \
  "$(venta 22222222-2222-4222-8222-222222222222 2)"
esperar "pedido distinto" "$salida" "OPERACION_YA_GUARDADA"
esperar "pedido distinto (ventas)" "$(ventas)" 2

# La primera no llega a confirmar: la segunda carga.
carrera "primera deshecha" "$(venta 33333333-3333-4333-8333-333333333333 1)" rollback \
  "$(venta 33333333-3333-4333-8333-333333333333 1)"
esperar "primera deshecha" "$(ventas)" 3
esperar "primera deshecha (claves)" "$(psql_ -c "select count(*) from operaciones")" 3

[[ "$fallas" == 0 ]]
