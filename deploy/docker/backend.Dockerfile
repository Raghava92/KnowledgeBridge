# KnowledgeBridge backend: built from source, then run on a small Java runtime with Tesseract OCR.
# Build from the project root:  docker build -f deploy/docker/backend.Dockerfile -t knowledgebridge-backend .
# Extra OCR languages: add apt packages (tesseract-ocr-deu, -fra, ...) and set KB_OCR_LANGUAGES=eng+deu+fra.

FROM maven:3.10.0-eclipse-temurin-27 AS build
WORKDIR /src
COPY backend/pom.xml backend/pom.xml
RUN mvn -B -q -f backend/pom.xml dependency:go-offline
COPY backend backend
COPY docs/api docs/api
RUN mvn -B -q -f backend/pom.xml package -DskipTests \
 && cp backend/target/knowledgebridge-backend-*.jar /src/knowledgebridge.jar

FROM eclipse-temurin:21-jre-noble
# Recordings: ffmpeg decodes audio and video, and faster-whisper (in its own Python environment) transcribes on this
# server, so audio never leaves it. The speech model downloads once on first use into the models volume.
COPY tools/media/requirements.txt /tmp/media-requirements.txt
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-osd curl \
      ffmpeg python3 python3-venv \
 && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /opt/whisper \
 && /opt/whisper/bin/pip install --no-cache-dir -r /tmp/media-requirements.txt \
 && rm /tmp/media-requirements.txt \
 && useradd --system --create-home --uid 10001 kb \
 && mkdir -p /app/data/media /app/data/models && chown -R kb /app
WORKDIR /app
COPY --from=build /src/knowledgebridge.jar /app/knowledgebridge.jar
COPY tools/media/transcribe.py /app/tools/media/transcribe.py
COPY deploy/docker/backend-entrypoint.sh /app/entrypoint.sh

# Spring reads these as kb.ocr.* and kb.media.*; uploads and recordings live in the media volume, models in their own.
ENV KB_OCR_ENGINE=tesseract \
    KB_OCR_LANGUAGES=eng \
    KB_MEDIA_DIR=/app/data/media \
    KB_MEDIA_PYTHON=/opt/whisper/bin/python \
    KB_MEDIA_WORKER=/app/tools/media/transcribe.py \
    HF_HOME=/app/data/models \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70"

USER kb
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=90s --retries=10 \
  CMD curl -fsS http://127.0.0.1:8080/actuator/health/readiness || exit 1
ENTRYPOINT ["sh", "/app/entrypoint.sh"]
