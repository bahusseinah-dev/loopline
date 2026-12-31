# One image for the server and the web app, to run Loopline on your own computer (decision 155).
# Started by: docker compose --profile app up. Not made for a real deployment.

# The same major version as .nvmrc.
FROM node:26.15.1-alpine

WORKDIR /app

# First only what npm needs, so a change in the code does not install every package again.
COPY package.json package-lock.json .npmrc ./
COPY server/package.json server/
COPY shared/package.json shared/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build -w web

# The secret is written here on the first run. A new volume takes over the owner of this folder.
RUN mkdir /data && chown node:node /data

USER node
