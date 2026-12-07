# GBrain, the search index behind KnowledgeBridge, pinned to the version the backend is tested with.
# Build from the project root:  docker build -f deploy/docker/gbrain.Dockerfile -t knowledgebridge-gbrain .
# The index is rebuildable: PostgreSQL holds every document, and Access > System > Re-index fills a new index.

FROM oven/bun:1.4-debian
ARG GBRAIN_REF=v0.60.328.0

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && git clone --depth 1 --branch "$GBRAIN_REF" https://github.com/garrytan/gbrain.git /opt/gbrain \
 && cd /opt/gbrain && bun install --production \
 && printf '#!/bin/sh\nexec bun /opt/gbrain/src/cli.ts "$@"\n' > /usr/local/bin/gbrain \
 && chmod +x /usr/local/bin/gbrain \
 && useradd --system --create-home --uid 10002 gbrain \
 && mkdir -p /data /shared/gbrain && chown gbrain /data /shared/gbrain

COPY deploy/docker/gbrain-entrypoint.sh deploy/docker/gbrain-group.sh deploy/docker/gbrain-supervisor.ts /usr/local/bin/

# GBrain keeps its brain under $HOME/.gbrain; HOME points at the data volume so the index survives restarts.
ENV HOME=/data
USER gbrain
EXPOSE 3131 3132
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=12 \
  CMD curl -fsS http://127.0.0.1:3131/health || exit 1
ENTRYPOINT ["sh", "/usr/local/bin/gbrain-entrypoint.sh"]
