FROM python:3-alpine

WORKDIR /app
COPY sync_server.py /app/sync_server.py

ENV SYNC_DATA_DIR=/data \
    PYTHONUNBUFFERED=1

VOLUME ["/data"]
EXPOSE 8787

CMD ["python3", "/app/sync_server.py", "--host", "0.0.0.0", "--port", "8787", "--data-dir", "/data"]
