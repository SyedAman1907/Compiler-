FROM python:3.12-slim-bookworm

RUN pip install --no-cache-dir \
    numpy==2.1.3 \
    pandas==2.2.3 \
    scikit-learn==1.5.2 \
    matplotlib==3.9.2 \
    seaborn==0.13.2 \
    scipy==1.14.1 \
    joblib==1.4.2 \
    openpyxl==3.1.5 \
    && groupadd -g 10001 runner && useradd -u 10001 -g 10001 -m -s /bin/sh runner \
    && mkdir -p /workspace && chown runner:runner /workspace

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MPLBACKEND=Agg \
    MPLCONFIGDIR=/tmp/matplotlib

WORKDIR /workspace
USER runner
