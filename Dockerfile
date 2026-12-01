FROM node:24-bookworm-slim AS web
WORKDIR /build/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build && npm test

FROM python:3.12-slim-bookworm AS backend
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
ARG WITH_RESEARCH=0
RUN if [ "$WITH_RESEARCH" = "1" ]; then pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchvision; fi
RUN useradd --uid 10001 --create-home appuser && mkdir /app/work && chown appuser:appuser /app/work
COPY server/ ./server/
COPY tests/ ./tests/
COPY scripts/check_video_manifest.py ./scripts/check_video_manifest.py
COPY scripts/install_research_models.py ./scripts/install_research_models.py
USER appuser
EXPOSE 8010
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8010/api/health',timeout=8)"
CMD ["python","-m","uvicorn","server.api:app","--host","0.0.0.0","--port","8010"]

FROM backend AS runtime
COPY --from=web /build/web/dist ./web/dist/
