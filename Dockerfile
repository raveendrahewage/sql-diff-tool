#Base
FROM node:22-alpine AS base
WORKDIR /app

#Dependencies
FROM base AS deps
RUN apk add --no-cache libc6-compat

COPY package.json package-lock.json ./
RUN npm ci

#Build
FROM base AS build

COPY --from=deps /app/node_modules ./node_modules

COPY . .

RUN npm run build

#Runner
FROM base AS runner
ENV NODE_ENV=production

#Security
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# copy static files and standalone output
COPY --from=build /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static

#Runner
USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node","server.js"]