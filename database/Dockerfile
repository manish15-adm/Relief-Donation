# PostgreSQL 18 with PostGIS (map distances). Runs as the non-root "postgres" user.
FROM postgis/postgis:18-3.6
COPY init.sql /docker-entrypoint-initdb.d/10-init.sql
USER postgres
HEALTHCHECK --interval=5s --timeout=5s --retries=30 CMD pg_isready -U uc61 -d uc61 || exit 1
