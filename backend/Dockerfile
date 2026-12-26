FROM python:3.13-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app app
RUN useradd --system worker && install -d -o worker -m 700 /data
USER worker
ENV DATA_DIR=/data PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
# FORWARDED_ALLOW_IPS lists who may say what a visitor's address is. Only the site can reach this container.
ENV FORWARDED_ALLOW_IPS=*
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
