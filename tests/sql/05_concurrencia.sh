# Dos sesiones a la vez sobre la misma entrega (lo corre scripts/sql/probar.sh,
# con PGDATABASE y PSQL ya puestos). La primera deja la transacción abierta; la
# segunda tiene que esperar y recién después decidir.
set -uo pipefail

psql_() { "$PSQL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

psql_ -c "select t.lote('L1', 10, 100, 0)" >/dev/null

# $1: nombre, $2: SQL de la primera, $3: SQL de la segunda, $4: esperado
carrera() {
  local nombre="$1" primera="$2" segunda="$3" esperado="$4" salida inicio demora
  psql_ -c "begin" -c "$primera" -c "select pg_sleep(3)" -c "commit" >/dev/null 2>&1 &
  local pid=$!
  sleep 1
  inicio=$(date +%s)
  salida="$(psql_ -c "$segunda" 2>&1 | tr '\n' ' ')"
  demora=$(($(date +%s) - inicio))
  wait "$pid" || { echo "$nombre: falló la primera"; exit 1; }
  if [[ "$salida" != *"$esperado"* || "$demora" -lt 1 ]]; then
    echo "$nombre: esperado '$esperado' después de esperar; salió '$salida' en ${demora}s"
    exit 1
  fi
}

nueva() { psql_ -c "select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)))"; }
limpiar() {
  psql_ -c "delete from ventas_revendedor" -c "delete from movimientos_stock where entrega_id is not null" \
    -c "delete from entregas_revendedor"
}

e="$(nueva)"
carrera "vender y eliminar" "select t.venta('rev','b250',2,'L1')" \
  "select t.eliminar('$e')" "ENTREGA_CON_VENTAS"
limpiar

e="$(nueva)"
carrera "eliminar y vender" "select t.eliminar('$e')" \
  "select t.venta('rev','b250',2,'L1')" "STOCK_REVENDEDOR_INSUFICIENTE"
limpiar

e="$(nueva)"
carrera "dos eliminaciones" "select t.eliminar('$e')" \
  "select t.eliminar('$e')" '"ya_estaba": true'

e="$(nueva)"
items="$(psql_ -c "select jsonb_build_array(t.r('b250','L1',3, t.item('$e','b250','L1')))")"
antes="$(psql_ -c "select t.antes('$e')")"
carrera "dos correcciones iguales" "select t.corregir('$e', '$items', null, '$antes')" \
  "select t.corregir('$e', '$items', null, '$antes')" '"sin_cambios": true'
