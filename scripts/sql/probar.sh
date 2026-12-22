#!/usr/bin/env bash
# Pruebas SQL contra un Postgres 15 local descartable. No toca Supabase ni
# entra en `npm test`.
#
#   scripts/sql/probar.sh                      # todas las migraciones y escenarios
#   scripts/sql/probar.sh tests/sql/05_*.sql   # solo esos escenarios
#   HASTA=0096 scripts/sql/probar.sh ...       # migraciones solo hasta ese número
#                                              # (para correr contra lo anterior)
#
# Cada archivo de escenarios corre en una base recién clonada. Variables
# opcionales: PG_BIN (binarios de Postgres) y PUERTO.
set -euo pipefail

raiz="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
bin="${PG_BIN:-/opt/homebrew/opt/postgresql@15/bin}"
puerto="${PUERTO:-55462}"
hasta="${HASTA:-9999}"
export LC_ALL=C

dir="$(mktemp -d /tmp/pgsql-prueba.XXXXXX)" # corto: el socket tiene límite de largo
limpiar() {
  "$bin/pg_ctl" -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$dir"
}
trap limpiar EXIT

"$bin/initdb" -D "$dir/data" -U postgres --locale=C --encoding=UTF8 -A trust >/dev/null
"$bin/pg_ctl" -D "$dir/data" -l "$dir/log" -w \
  -o "-p $puerto -k $dir -c listen_addresses=''" start >/dev/null

export PGHOST="$dir" PGPORT="$puerto" PGUSER=postgres PGOPTIONS="-c client_min_messages=warning"
export PSQL="$bin/psql"
correr() { "$bin/psql" -X -q -v ON_ERROR_STOP=1 "$@"; }

"$bin/createdb" plantilla
correr -d plantilla -f "$raiz/scripts/sql/stub-supabase.sql" >/dev/null 2>&1

archivos=()
for f in "$raiz"/supabase/migrations/*.sql; do
  n="$(basename "$f")"
  if [ $((10#${n:0:4})) -le $((10#$hasta)) ]; then archivos+=("$f"); fi
done
node "$raiz/supabase/render.mjs" --schema public --bucket comprobantes --out "$dir/todo.sql" "${archivos[@]}"
correr -d plantilla -f "$dir/todo.sql" >/dev/null
correr -d plantilla -f "$raiz/scripts/sql/ayudas.sql" >/dev/null
echo "Migraciones aplicadas: ${#archivos[@]} (hasta $(basename "${archivos[${#archivos[@]}-1]}"))"

if [ "$#" -gt 0 ]; then
  escenarios=("$@")
else
  escenarios=("$raiz"/tests/sql/*.sql "$raiz"/tests/sql/*.sh)
fi

fallas=0
i=0
for f in "${escenarios[@]}"; do
  i=$((i + 1))
  escritos=""
  "$bin/createdb" -T plantilla "caso$i"
  case "$f" in
    *.sh) salida="$(PGDATABASE="caso$i" bash "$f" 2>&1)" && ok=1 || ok=0 ;;
    *) salida="$(correr -o /dev/null -d "caso$i" -f "$f" 2>&1)" && ok=1 || ok=0 ;;
  esac
  # Un `select t.error(...) from <tabla vacía>` no chequea nada: tienen que
  # haber corrido tantos como hay escritos.
  if [ "$ok" = 1 ] && [[ "$f" == *.sql ]]; then
    escritos="$(grep -o 'select t\.error(' "$f" | wc -l | tr -d ' ' || true)"
    corridos="$("$bin/psql" -X -At -d "caso$i" -c "select case when is_called then last_value else 0 end from t.errores_corridos")"
    if [ "$corridos" -lt "$escritos" ]; then
      ok=0
      salida="$salida
Corrieron $corridos rechazos de $escritos escritos."
    fi
  fi
  if [ "$ok" = 1 ]; then
    echo "OK    $(basename "$f")${escritos:+ ($corridos rechazos comprobados)}"
  else
    echo "FALLA $(basename "$f")"
    fallas=$((fallas + 1))
  fi
  if [ -n "$salida" ]; then echo "$salida" | sed 's/^/      /'; fi
done

if [ "$fallas" -gt 0 ]; then
  echo "$fallas archivo(s) con fallas."
  exit 1
fi
echo "Todo OK."
