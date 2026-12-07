#!/usr/bin/env bash
# Removes the earlier attempt's Postgres objects: every database owned by kb_migrator/kb_app/kb_gbrain
# (incl. "knowledgebridge") and those three roles. Leaves "postgres" and any role named admin alone.
set -e
PSQL="sudo -u postgres psql -X -d postgres"
echo "== Will DROP these databases =="
$PSQL -Atc "SELECT d.datname||'  (owner '||r.rolname||')' FROM pg_database d JOIN pg_roles r ON r.oid=d.datdba WHERE r.rolname IN ('kb_migrator','kb_app','kb_gbrain') OR d.datname='knowledgebridge'"
echo "== Will DROP these roles =="
$PSQL -Atc "SELECT rolname FROM pg_roles WHERE rolname IN ('kb_migrator','kb_app','kb_gbrain')"
read -r -p "Type YES to delete all of the above permanently: " a
[ "$a" = "YES" ] || { echo aborted; exit 1; }
$PSQL -v ON_ERROR_STOP=1 <<'SQL'
SELECT format('DROP DATABASE %I WITH (FORCE)', d.datname) FROM pg_database d JOIN pg_roles r ON r.oid=d.datdba
  WHERE r.rolname IN ('kb_migrator','kb_app','kb_gbrain') OR d.datname='knowledgebridge' \gexec
SELECT format('DROP OWNED BY %I', rolname) FROM pg_roles WHERE rolname IN ('kb_migrator','kb_app','kb_gbrain') \gexec
SELECT format('DROP ROLE %I', rolname) FROM pg_roles WHERE rolname IN ('kb_migrator','kb_app','kb_gbrain') \gexec
SQL
echo RESET_DONE
