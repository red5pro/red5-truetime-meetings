# Multi-stage build for React app
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS builder

# Set working directory
WORKDIR /app

# git is needed to install truetime-ui from GitHub
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*

# Copy package files
COPY package*.json ./

# Install the locked versions of all dependencies (including dev dependencies for build)
RUN npm ci --silent

# Install env-cmd for environment variable handling
RUN npm install -g env-cmd

# Copy source code
COPY . .

# Generate build info and build the app using .env.docker
RUN npm run build:docker

# Production stage with nginx
FROM nginx:1.31.9-alpine

# Copy custom nginx configuration
COPY nginx.conf /etc/nginx/conf.d/default.conf
# The start-up script writes security-headers.conf from this, adding the config service to the CSP
COPY nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf.template

# Copy built app from builder stage
COPY --from=builder /app/dist /usr/share/nginx/html

# Copy startup script and make it executable
COPY ci/docker_startup_script.sh /docker_startup_script.sh
RUN chmod +x /docker_startup_script.sh

# Expose port 80
EXPOSE 80

# Start startup script
CMD ["/bin/sh", "-c", "/docker_startup_script.sh"]