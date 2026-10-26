# Stage 1: Build the Angular app
FROM node:22-alpine AS build
WORKDIR /app

# Copy package.json and yarn.lock for deterministic installs
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile

COPY . .
RUN yarn build --configuration=production

# Stage 2: Serve with Nginx
FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/ssd-frontend/browser /usr/share/nginx/html
EXPOSE 80
