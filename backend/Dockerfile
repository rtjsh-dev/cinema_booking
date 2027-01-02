FROM node:24-alpine AS deps
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM deps AS build
COPY tsconfig.json prisma.config.ts ./
COPY prisma prisma
COPY src src
RUN npm run build

# Applies database migrations, then exits.
FROM deps AS migrate
# Fetches the migration engine now, so a deployment does not depend on downloading it.
RUN node node_modules/@prisma/engines/scripts/postinstall.js
COPY prisma.config.ts ./
COPY prisma prisma
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

# The API by default. The worker is the same image with another command.
FROM node:24-alpine AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PICTURES_DIR=/pictures
# A new volume takes its owner from here.
RUN mkdir /pictures && chown node /pictures
WORKDIR /app
COPY package.json package-lock.json ./
# Without --legacy-peer-deps this would include the whole Prisma CLI, which only migrations need.
RUN npm ci --omit=dev --legacy-peer-deps --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
