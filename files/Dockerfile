FROM ghcr.io/flaresolverr/flaresolverr:latest

USER root

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl supervisor \
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y nodejs \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /api
COPY package*.json ./
RUN npm install --omit=dev
COPY index.js ./

RUN mkdir -p /var/log/supervisor
COPY supervisord.conf /etc/supervisor/conf.d/supervisord.conf

# FlareSolverr = 8191, Node API = 3000
ENV LOG_LEVEL=info
ENV HEADLESS=true
ENV BROWSER_TIMEOUT=60000
ENV TZ=Asia/Kolkata
ENV FLARESOLVERR_URL=http://localhost:8191

# Render PORT env ko Node API use kare
EXPOSE 3000

CMD ["/usr/bin/supervisord", "-n", "-c", "/etc/supervisor/conf.d/supervisord.conf"]
