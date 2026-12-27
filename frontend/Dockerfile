FROM node:22-slim
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
COPY --from=engine . /backend/app
ARG API_URL=http://api:8000
ENV API_URL=$API_URL
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
RUN npm run build
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["npx", "next", "start"]
