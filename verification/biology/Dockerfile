FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY data/bio-verifiable-challenges.json ./data/bio-verifiable-challenges.json
COPY data/open-biological-problems.json ./data/open-biological-problems.json
COPY data/research-sources.json ./data/research-sources.json
COPY data/models/BIOMD0000000453.xml ./data/models/BIOMD0000000453.xml
COPY data/models/BIOMD0000000453-EGF-pERK-projection.json ./data/models/BIOMD0000000453-EGF-pERK-projection.json
COPY data/models/BIOMD0000000453-stoichiometry.json ./data/models/BIOMD0000000453-stoichiometry.json
COPY verification/biology ./verification/biology
COPY scripts/mcp-http-server.mjs ./scripts/mcp-http-server.mjs

EXPOSE 8080
CMD ["node", "scripts/mcp-http-server.mjs"]
