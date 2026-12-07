# FolderPls self-host image.
# NEXT_PUBLIC_* values are inlined into the browser bundle at BUILD time, so pass
# them as build args (they are public by design: client ID, Picker key, project number).
#   docker build \
#     --build-arg NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID=... \
#     --build-arg NEXT_PUBLIC_GOOGLE_API_KEY=... \
#     --build-arg NEXT_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER=... \
#     --build-arg NEXT_PUBLIC_APP_URL=https://folders.example.org \
#     -t folderpls .
#   docker run -p 3000:3000 -e HOSTING_PROVIDER="Your org" folderpls
FROM node:24-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .

ARG NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID
ARG NEXT_PUBLIC_GOOGLE_API_KEY
ARG NEXT_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_CONTACT_EMAIL
ARG NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID \
    NEXT_PUBLIC_GOOGLE_API_KEY=$NEXT_PUBLIC_GOOGLE_API_KEY \
    NEXT_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER=$NEXT_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_CONTACT_EMAIL=$NEXT_PUBLIC_CONTACT_EMAIL \
    NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN \
    NEXT_TELEMETRY_DISABLED=1

RUN npm run build
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["npm", "start"]
