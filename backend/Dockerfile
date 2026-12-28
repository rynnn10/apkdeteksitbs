# Updated: Kamis, 16-07-2026 17:00 WIB
# Runs the existing FastAPI backend as-is (same main.py, same model_handler.py,
# same database.py) in a container, so it's reachable over the internet without
# the laptop staying on. No app logic changed -- only how it's launched:
# uvicorn is invoked directly instead of `python main.py`, which skips that
# file's Windows-only auto-port-finder (netstat/taskkill) that doesn't exist
# on Linux -- irrelevant in a container anyway, since only one process ever
# binds the port here.
FROM python:3.11-slim

WORKDIR /app

# ultralytics/opencv need these system libs to import at all
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Hugging Face Spaces (Docker SDK) expects the app on port 7860.
EXPOSE 7860
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "7860"]
