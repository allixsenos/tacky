# Runs on the building computer's own processor; only the USB library differs per target.
FROM --platform=$BUILDPLATFORM node:24.24.0-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
ARG TARGETARCH
WORKDIR /app
COPY package.json package-lock.json ./
# The desktop shell is not part of the container.
RUN npm ci --ignore-scripts
COPY . .
ARG UMAMI_WEBSITE=
RUN UMAMI_WEBSITE=$UMAMI_WEBSITE node build.mjs && rm -rf node_modules \
 && npm ci --omit=dev --ignore-scripts --os=linux --libc=glibc --cpu=$([ "$TARGETARCH" = amd64 ] && echo x64 || echo "$TARGETARCH")

FROM node:24.24.0-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
RUN apt-get update && apt-get install -y --no-install-recommends libudev1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
ENV HOST=0.0.0.0 PORT=5055 LABEL_DATA=/data
VOLUME /data
EXPOSE 5055
CMD ["node", "dist/main.mjs"]
