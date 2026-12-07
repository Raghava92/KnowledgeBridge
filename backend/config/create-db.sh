#!/usr/bin/env bash
# One-time: creates role kb and databases knowledgebridge, knowledgebridge_test. Safe to run again.
# Use the same password as DB_PASSWORD in backend/config/local.properties.
set -e
# The password comes from the environment, never from a file: export it in this shell first.
PW="${DB_PASSWORD:?Set the DB_PASSWORD environment variable first}"
sudo -u postgres psql -v ON_ERROR_STOP=1 -v pw="$PW" <<'SQL'
SELECT 'CREATE ROLE kb LOGIN PASSWORD ' || quote_literal(:'pw') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='kb') \gexec
SELECT 'CREATE DATABASE knowledgebridge OWNER kb' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='knowledgebridge') \gexec
SELECT 'CREATE DATABASE knowledgebridge_test OWNER kb' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='knowledgebridge_test') \gexec
SQL
echo DONE
