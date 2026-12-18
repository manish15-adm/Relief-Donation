FROM python:3.13-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --timeout 120 --retries 8 --no-cache-dir -r requirements.txt
COPY app ./app
COPY tests ./tests
# Run the automated tests during the build: a failing test stops the deploy.
RUN python -m pytest -q
RUN useradd -m appuser
USER appuser
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)" || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
