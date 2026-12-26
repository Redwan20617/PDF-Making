FROM ubuntu:24.04
WORKDIR /srv
# Fonts: ones that take as much room as Microsoft's, then Bangla and most other languages.
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv fontconfig tini \
    libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui \
    fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea fonts-noto-core fonts-noto-cjk fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/* && fc-cache -f
COPY requirements.txt .
RUN python3 -m venv /srv/venv && /srv/venv/bin/pip install --no-cache-dir -r requirements.txt
COPY app app
RUN useradd --system worker && install -d -o worker -m 700 /data
USER worker
ENV DATA_DIR=/data PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
# FORWARDED_ALLOW_IPS lists who may say what a visitor's address is. Only the site can reach this container.
ENV FORWARDED_ALLOW_IPS=*
# LibreOffice leaves ended programs behind. tini clears them, or they fill the limit on programs in compose.yaml.
ENTRYPOINT ["tini", "--"]
CMD ["/srv/venv/bin/uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
