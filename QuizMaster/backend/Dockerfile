FROM node:20-bookworm-slim

ENV NODE_ENV=production
ENV PYTHON_BIN=python
ENV PATH="/opt/venv/bin:$PATH"

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && python3 -m venv /opt/venv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY QuizMaster/backend/package.json QuizMaster/backend/package-lock.json ./
RUN npm ci --omit=dev

COPY QuizMaster/backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY QuizMaster/backend/src ./src
RUN mkdir -p ./uploads

EXPOSE 10000
CMD ["npm", "start"]
