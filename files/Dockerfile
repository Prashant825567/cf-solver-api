# FlareSolverr + CF Solver API — ek hi container
# FlareSolverr port 8191 pe, Node API port 3000 pe chalega
# Supervisor dono ko manage karta hai

FROM ghcr.io/flaresolverr/flaresolverr:latest

# Node.js install karo (FlareSolverr image Ubuntu based hai)
USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl supervisor \
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y nodejs \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Node API setup
WORKDIR /api
COPY package*.json ./
RUN npm install --omit=dev
COPY index.js ./

# Supervisor config — dono services ek saath chalao
RUN mkdir -p /var/log/supervisor
COPY supervisord.conf /etc/supervisor/conf.d/supervisord.conf

ENV LOG_LEVEL=info
ENV HEADLESS=true
ENV BROWSER_TIMEOUT=60000
ENV TZ=Asia/Kolkata
ENV PORT=3000
ENV FLARESOLVERR_URL=http://localhost:8191

EXPOSE 3000

CMD ["/usr/bin/supervisord", "-n", "-c", "/etc/supervisor/conf.d/supervisord.conf"]
