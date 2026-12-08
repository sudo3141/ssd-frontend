# Stage 1: build the React + TanStack Start app in SPA mode (static files only)
FROM node:22-alpine AS build
WORKDIR /app

# Install from the lockfile first so this layer is cached between code changes
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# Stage 2: serve the static build with Nginx
FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/client /usr/share/nginx/html
EXPOSE 80
