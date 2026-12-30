# Board catalog service.
#
# The catalog is data, not code: the image bakes in the board files from the
# repository at build time, and re-reads them on a timer so a mounted volume or
# a sidecar that pulls the repo also works. Stateless, read-only, trivially
# horizontally scalable — put it behind a CDN and it costs almost nothing.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json tsconfig.json ./
COPY src ./src
RUN npm install --no-audit --no-fund zod@^3.25.0 typescript@^5.6.0 @types/node@^22 \
 && npx tsc -p tsconfig.json

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
RUN addgroup -S catalog && adduser -S catalog -G catalog
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY package.json ./
COPY bin ./bin
COPY boards ./boards
USER catalog
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "bin/serve.js"]
